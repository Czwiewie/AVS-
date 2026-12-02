import assert from 'node:assert/strict';
import test from 'node:test';
import {webcrypto} from 'node:crypto';
import {appendEditInstruction,editMaskPixels,inpaintSupport,makeInpaintRequest,originalEditPrompt,prepareEditInstruction} from '../src/inpaint.js';
import {applyNaiVibes,createNaiVibeStore,exportNaiVibes,importNaiVibes,naiVibeEncodingEndpoint,naiVibeFromImage,naiVibeSupport,prepareNaiVibes} from '../src/nai-vibe.js';
import {createImageEditor} from '../src/image-editor.js';
import {createVibeView} from '../src/vibe-view.js';

if(!globalThis.crypto)globalThis.crypto=webcrypto;
function png(width=64,height=64) {
    const bytes=new Uint8Array(32);bytes.set([137,80,78,71,13,10,26,10]);
    const view=new DataView(bytes.buffer);view.setUint32(16,width);view.setUint32(20,height);
    return new Blob([bytes],{type:'image/png'});
}
const row={id:'original',source:'story',blob:png(),plan:{base:'1.2::artist:locked::, intricate linework',negative:'flat metal',characters:[{positive:'silver moon earrings',negative:'extra clasp'}]},draw:{steps:28,scale:5,sampler:'k_euler'}};
const nai={imageProtocol:'nai',imageModel:'nai-diffusion-4-5-full',imageBase:'https://nai.test'};
const gpt={imageProtocol:'openai',imageModel:'gpt-image-2',imageBase:'https://gpt.test/v1'};

test('infill preserves original compiled style verbatim and uses real image+mask NAI fields',async()=>{
    const old=structuredClone(row.plan),prompt=originalEditPrompt(row),instruction='translucent moon jade earring';
    const result=await makeInpaintRequest(nai,{row,image:png(),mask:png(),width:64,height:64,instruction,strength:0.45});
    assert.equal(result.model,'nai-diffusion-4-5-full-inpainting');assert.equal(result.path,'/ai/generate-image');
    assert.equal(result.body.action,'infill');assert.equal(result.body.parameters.strength,0.45);
    assert.equal(result.body.parameters.qualityToggle,false);
    assert.equal(result.body.parameters.v4_prompt.caption.base_caption,prompt.positive+'\n'+instruction);
    assert.equal(result.body.parameters.negative_prompt,'flat metal, extra clasp');
    assert.equal(result.body.parameters.v4_negative_prompt.caption.base_caption,prompt.negative);
    assert.match(result.body.parameters.image,/^[A-Za-z0-9+/]+=*$/);assert.deepEqual(row.plan,old);
});
test('GPT regional edit uses the edits endpoint and multipart original plus transparent mask',async()=>{
    const result=await makeInpaintRequest(gpt,{row,image:png(),mask:png(),width:64,height:64,instruction:'only replace the earring'});
    assert.equal(result.path,'/images/edits');assert(result.body instanceof FormData);
    assert.equal(result.body.get('image').type,'image/png');assert.equal(result.body.get('mask').type,'image/png');
    assert.equal(result.body.get('model'),'gpt-image-2');assert.equal(result.body.get('size'),'auto');
    assert.equal(result.body.get('strength'),null);assert.match(result.body.get('prompt'),/1\.2::artist:locked::/);
});
test('infill rejects unsupported models, invalid masks and incompatible dimensions before submission',async()=>{
    assert.equal(inpaintSupport({...nai,imageModel:'nai-diffusion-5-full'}).supported,false);
    assert.equal(inpaintSupport({imageProtocol:'gemini',imageModel:'gemini-3-pro-image'}).supported,false);
    for(const values of [{mask:png(128,64)},{image:new Blob(['bad'],{type:'image/png'})},{width:65,image:png(65),mask:png(65)},{strength:2}]) {
        await assert.rejects(makeInpaintRequest(nai,{row,image:png(),mask:png(),width:64,height:64,instruction:'change',...values}));
    }
    await assert.rejects(makeInpaintRequest(nai,{row:{},image:png(),mask:png(),width:64,height:64,instruction:'change'}),/没有保存实际提示词/);
    assert.throws(()=>appendEditInstruction('locked','','nai'),/说明/);
});
test('mask conversion correctly distinguishes NAI white regions from GPT transparent regions',()=>{
    const selection={width:2,height:1,data:Uint8ClampedArray.from([255,0,0,128,0,0,0,0])};
    assert.deepEqual([...editMaskPixels(selection,'nai').data],[255,255,255,255,0,0,0,255]);
    assert.deepEqual([...editMaskPixels(selection,'openai').data],[255,255,255,0,255,255,255,255]);
    assert.throws(()=>editMaskPixels({...selection,data:new Uint8ClampedArray(8)},'nai'),/涂选/);
});
test('NAI Chinese edit requests translate only the regional change and never rewrite the locked original style',async t=>{
    const calls=[];
    t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return Response.json({choices:[{message:{content:'{"edit":"translucent moon jade earring"}'}}]});});
    const config={...nai,visionBase:'https://planner.test/v1',visionModel:'fixture',visionKey:'test-token'};
    const result=await prepareEditInstruction(config,'耳饰改成通透月白玉',new AbortController().signal);
    assert.equal(result,'translucent moon jade earring');assert.equal(calls.length,1);
    assert.deepEqual(JSON.parse(calls[0].body.messages[1].content),{change:'耳饰改成通透月白玉'});
    assert.doesNotMatch(JSON.stringify(calls),/artist:locked/);
    assert.equal(await prepareEditInstruction(config,'silver clasp'),'silver clasp');assert.equal(calls.length,1);
    await assert.rejects(prepareEditInstruction(nai,'改成银扣'),/需要视觉提示词 API/);
});

const encoding=btoa('encoded-model-data');
async function item() {return {...await naiVibeFromImage(png(),'moon.png'),encodings:{'v4-5full':{'1.00':encoding}}};}
test('official single and bundled Vibe files round-trip original bytes and per-model encodings',async()=>{
    const value=await item();value.strength=0.35;
    for(const bundle of [false,true]) {
        const file=await exportNaiVibes([value],{bundle}),[imported]=await importNaiVibes(await file.text());
        assert.equal(imported.name,'moon');assert.equal(imported.strength,0.35);
        assert.equal(imported.encodings['v4-5full']['1.00'],encoding);
        assert.deepEqual(await imported.image.arrayBuffer(),await value.image.arrayBuffer());
    }
});
test('corrupt Vibe bundles and prototype-bearing input are rejected without partial imports',async()=>{
    for(const text of ['bad','{"identifier":"novelai-vibe-transfer-bundle","vibes":[]}',
        '{"identifier":"novelai-vibe-transfer","__proto__":{"x":1}}',
        '{"identifier":"novelai-vibe-transfer","image":"@@@@"}',
        '{"identifier":"novelai-vibe-transfer","encodings":{}}']) await assert.rejects(importNaiVibes(text));
    assert.equal({}.x,undefined);
});
test('prepared Vibe cache is model/extraction-specific and applying it never modifies locked prompts',async()=>{
    const value=await item(),state={enabled:true,normalize:true,items:[value]},writes=[];
    const ready=await prepareNaiVibes(nai,state,{put:async x=>writes.push(x)},new AbortController().signal);
    assert.equal(ready.encoded,0);assert.equal(writes.length,0);
    const request={body:{model:nai.imageModel,input:'1.2::artist:unchanged::',parameters:{negative_prompt:'fixed'}},prompt:'locked'};
    const applied=applyNaiVibes(request,ready);
    assert.equal(applied.body.input,request.body.input);assert.equal(applied.body.parameters.negative_prompt,'fixed');
    assert.deepEqual(applied.body.parameters.reference_image_multiple,[encoding]);
    assert.equal(request.body.parameters.reference_image_multiple,undefined);
    await assert.rejects(prepareNaiVibes({...nai,imageModel:'nai-diffusion-5-full'},state,{},new AbortController().signal),/仅支持 NAI 4.5/);
    await assert.rejects(prepareNaiVibes({...nai,artistString:{positive:'locked'}},state,{},new AbortController().signal),/画师串/);
    await assert.rejects(prepareNaiVibes(nai,{...state,items:[{...value,informationExtracted:0.5}]},{},new AbortController().signal),/尚未准备/);
});
test('explicit encoding is single-submit, cached by image hash and never re-encodes only for strength',async t=>{
    const first={...await item(),encodings:{}},second={...first,id:'second',name:'copy'},written=[],calls=[];
    t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({url,options});return new Response(Uint8Array.from([1,2,3,4]),{headers:{'content-type':'application/octet-stream'}});});
    const state={enabled:true,normalize:true,items:[first,second]},store={put:async next=>written.push(next)};
    const result=await prepareNaiVibes({...nai,imageKey:'test-token'},state,store,new AbortController().signal,{encodeMissing:true});
    assert.equal(calls.length,1);assert.equal(result.encoded,1);assert.equal(written.length,1);
    assert.equal(calls[0].url,'https://nai.test/ai/encode-vibe');
    assert.equal(JSON.parse(calls[0].options.body).information_extracted,1);
    const next={...written[0],strength:0.9};
    const cached=await prepareNaiVibes(nai,{...state,items:[next]},store,new AbortController().signal);
    assert.equal(cached.encoded,0);assert.deepEqual(cached.strengths,[0.9]);assert.equal(calls.length,1);
    assert.equal(naiVibeEncodingEndpoint({...nai,imageBase:'https://nai.test/proxy/ai/generate-image-stream'}),'https://nai.test/proxy/ai/encode-vibe');
});
test('encoding errors do not retry paid submissions or save an error response as an encoding',async t=>{
    let calls=0,writes=0;
    t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('{"error":"denied"}',{status:429,headers:{'content-type':'application/json'}});});
    await assert.rejects(prepareNaiVibes({...nai,imageKey:'secret'},{enabled:true,items:[{...await item(),encodings:{}}]},
        {put:async()=>writes++},new AbortController().signal,{encodeMissing:true}),/HTTP 429/);
    assert.equal(calls,1);assert.equal(writes,0);assert.equal(naiVibeSupport(gpt),false);
});

function editorFixture({failure=false,wait=false,saveFailure=false}={}) {
    const fields=new Map(),events=new Map(),calls=[];
    const pixels=new Uint8ClampedArray(64*64*4);pixels[3]=128;
    function element(name='') {return {value:'',style:{},dataset:{},width:64,height:64,open:false,children:[],
        getContext:()=>({drawImage(){},clearRect(){},getImageData:()=>({width:64,height:64,data:pixels}),createImageData:(width,height)=>({data:new Uint8ClampedArray(width*height*4)}),putImageData(){},
            save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){},fill(){}}),
        getBoundingClientRect:()=>({left:0,top:0,width:64,height:64}),toBlob:cb=>cb(png()),
        addEventListener:(event,fn)=>events.set(name+':'+event,fn),showModal(){this.open=true;},close(){this.open=false;}};}
    const field=name=>{if(!fields.has(name))fields.set(name,element(name));return fields.get(name);};
    const host={document:{createElement:()=>element()},Image:class{naturalWidth=64;naturalHeight=64;async decode(){}},URL:{createObjectURL:()=> 'blob:image',revokeObjectURL(){}}};
    const ui=createImageEditor({host,field,connection:()=>gpt,run:fn=>fn(new AbortController().signal),
        generateEdit:async(args,signal)=>{calls.push(['generate',args]);if(wait)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));if(failure)throw Error('service failed');return {blob:png()};},onResult:async(result,args)=>{calls.push(['save',result,args]);if(saveFailure)throw Error('storage failed');}});
    ui.bind();return {ui,field,calls,events};
}
test('actual editor waits for the explicit mask confirmation and saves a separate result',async()=>{
    const {ui,field,calls}=editorFixture();await ui.open(row);
    assert.equal(calls.length,0);assert.equal(field('editImageDialog').open,true);
    field('editImageInstruction').value='only make the clasp silver';field('editImageStrength').value='0.6';
    await ui.submit();assert.equal(calls.length,2);assert.equal(calls[0][0],'generate');assert.equal(calls[1][0],'save');
    assert.strictEqual(calls[0][1].row,row);assert.equal(calls[0][1].mask.type,'image/png');assert.strictEqual(row.blob,row.blob);
    assert.match(field('editImageStatus').textContent,/原图保留/);
});
test('editor return and failed generation never replace the source image',async()=>{
    const first=editorFixture();await first.ui.open(row);first.field('editImageBack').onclick();assert.equal(first.calls.length,0);
    const second=editorFixture({failure:true});await second.ui.open(row);second.field('editImageInstruction').value='repair clasp';second.field('editImageStrength').value='0.6';
    await second.ui.submit();assert.equal(second.calls.length,1);assert.match(second.field('editImageStatus').textContent,/service failed/);
    assert.equal(second.field('editImageDialog').open,true);
});
test('editor closes only after successful result storage, leaving the new preview to the root view',async()=>{
    const good=editorFixture();await good.ui.open(row);good.field('editImageInstruction').value='silver clasp';good.field('editImageStrength').value='0.6';
    await good.ui.submit();assert.equal(good.calls.at(-1)[0],'save');assert.equal(good.field('editImageDialog').open,false);
    const bad=editorFixture({saveFailure:true});await bad.ui.open(row);bad.field('editImageInstruction').value='silver clasp';bad.field('editImageStrength').value='0.6';
    await bad.ui.submit();assert.equal(bad.field('editImageDialog').open,true);assert.match(bad.field('editImageStatus').textContent,/storage failed/);
    assert.doesNotMatch(bad.field('editImageStatus').textContent,/新版本已保存/);
});
test('editor exposes cancellation while its modal is busy and never saves a cancelled result',async()=>{
    const {ui,field,calls}=editorFixture({wait:true});await ui.open(row);
    field('editImageInstruction').value='silver clasp';field('editImageStrength').value='0.6';
    const task=ui.submit();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(field('editImageCancel').hidden,false);field('editImageCancel').onclick();await task;
    assert.equal(calls.length,1);assert.match(field('editImageStatus').textContent,/已取消局部修图/);
    assert.equal(field('editImageCancel').hidden,true);
});
test('actual Vibe controller explains unsupported routes and skips reference injection for artist strings',async()=>{
    const fields=new Map(),field=name=>{if(!fields.has(name))fields.set(name,{value:'',checked:false,textContent:'',replaceChildren(){}});return fields.get(name);};
    const state={enabled:true,normalize:true,items:[await item()]};
    const view=createVibeView({host:{document:{},URL:{}},field,store:{load:async()=>state},connection:()=>gpt,run:()=>{},download:()=>{}});
    assert.equal(await view.prepare(gpt,new AbortController().signal),null);
    assert.match(field('vibeSupport').textContent,/本轮不会发送/);
    assert.equal(await view.prepare({...nai,artistString:{positive:'locked'}},new AbortController().signal),null);
    assert.match(field('vibeSupport').textContent,/画师串/);
    assert.equal((await view.prepare(nai,new AbortController().signal)).images[0],encoding);
});

function indexedDbFixture() {
    const maps=new Map();let created=false;
    const db={close(){},createObjectStore(name){maps.set(name,new Map());},transaction(names){
        let pending=1,active=true;const before=new Map([...maps].map(([key,map])=>[key,new Map(map)]));
        const tx={objectStore(name){const map=maps.get(name);return {
            get(key){return request(()=>structuredClone(map.get(key)));},getAll(){return request(()=>[...map.values()].map(value=>structuredClone(value)));},
            put(value,key){if(value?.id==='bomb')throw Error('quota');map.set(key??value.id,structuredClone(value));},delete:key=>map.delete(key),clear:()=>map.clear()
        };},abort(){active=false;for(const [name,map]of before)maps.set(name,map);queueMicrotask(()=>tx.onabort?.());}};
        function finish(){if(--pending===0&&active)queueMicrotask(()=>{if(active&&!pending)tx.oncomplete?.();});}
        function request(read){const result={};pending++;queueMicrotask(()=>{if(!active)return;result.result=read();result.onsuccess?.();finish();});return result;}
        queueMicrotask(finish);return tx;
    }};
    return {indexedDB:{open(){const request={};queueMicrotask(()=>{request.result=db;if(!created){created=true;request.onupgradeneeded?.();}request.onsuccess?.();});return request;}}};
}
test('independent Vibe IndexedDB persists enabled state, records and atomic replacement rollback',async()=>{
    const store=createNaiVibeStore(indexedDbFixture(),'test-vibes'),value=await item();
    assert.deepEqual(await store.load(),{items:[],enabled:false,normalize:true});
    await store.put(value);await store.setEnabled(true);await store.setNormalize(false);
    const saved=await store.load();assert.equal(saved.items.length,1);assert.equal(saved.enabled,true);assert.equal(saved.normalize,false);
    await assert.rejects(store.replace({items:[{...value,id:'new'},{...value,id:'bomb'}],enabled:false,normalize:true}),/quota/);
    const after=await store.load();assert.equal(after.items[0].id,value.id);assert.equal(after.enabled,true);
    await store.remove(value.id);assert.equal((await store.load()).items.length,0);store.close();
});
