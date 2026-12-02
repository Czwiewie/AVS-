import assert from 'node:assert/strict';
import test from 'node:test';
import {webcrypto} from 'node:crypto';
import {applyNaiVibes,assertNaiVibeCompatible,clearPendingNaiVibeEncodings,exportNaiVibes,importNaiVibes,naiVibeEncodingReady,naiVibeFromImage,prepareNaiVibeImage,prepareNaiVibes} from '../src/nai-vibe.js';
import {createVibeView} from '../src/vibe-view.js';

if(!globalThis.crypto)globalThis.crypto=webcrypto;
const model='nai-diffusion-4-5-full',connection={imageProtocol:'nai',imageModel:model,imageBase:'https://nai.test',imageKey:'fixture'};
const cached=btoa('model-bound-vibe-binary');
function png(width=64,height=64){
    const bytes=new Uint8Array(32);bytes.set([137,80,78,71,13,10,26,10]);
    const view=new DataView(bytes.buffer);view.setUint32(16,width);view.setUint32(20,height);
    return new Blob([bytes],{type:'image/png'});
}
async function item(){return {...await naiVibeFromImage(png(),'reference.png'),encodings:{'v4-5full':{'1.00':cached}}};}
const ready=()=>({images:[cached],strengths:[0.6],informationExtracted:[1],ids:['ref'],normalize:true});
const request=()=>({body:{model,input:'1.2::artist:locked::',parameters:{negative_prompt:'fixed negative'}}});

test('Precise/Vibe conflict rejects both wire formats and explicit preflight flags before encoding',async t=>{
    let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected paid request');});
    for(const key of ['director_reference_images','director_reference_images_cached']){
        const req=request();req.body.parameters[key]=['original-pixels'];
        assert.throws(()=>assertNaiVibeCompatible(connection,req),/精确参考与氛围参考不能同时启用/);
        assert.throws(()=>applyNaiVibes(req,ready()),/精确参考与氛围参考不能同时启用/);
        assert.equal(req.body.parameters.reference_image_multiple,undefined);
    }
    await assert.rejects(prepareNaiVibes({...connection,naiPreciseReferenceActive:true},{enabled:true,items:[{...await item(),encodings:{}}]},
        {put:async()=>{}},undefined,{encodeMissing:true}),/精确参考与氛围参考不能同时启用/);
    assert.equal(calls,0);
});

test('all pending inputs are validated before the first potentially paid encoding',async t=>{
    let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(Uint8Array.from([1,2,3]));});
    const first={...await item(),encodings:{}},second={...await item(),id:'missing-original',image:null,encodings:{}};
    await assert.rejects(prepareNaiVibes(connection,{enabled:true,items:[first,second]},{put:async()=>{}},undefined,{encodeMissing:true}),/没有原图/);
    assert.equal(calls,0);
    await assert.rejects(prepareNaiVibes(connection,{enabled:true,items:[first,{...second,image:png(),strength:''}]},{put:async()=>{}},undefined,{encodeMissing:true}),/参考强度/);
    assert.equal(calls,0);
});

test('corrupt cached data blocks drawing and can be explicitly repaired once without changing original bytes',async t=>{
    const original={...await item(),encodings:{'v4-5full':{'1.00':'@@corrupt@@'}}},writes=[],calls=[];
    assert.equal(naiVibeEncodingReady(original),false);
    t.mock.method(globalThis,'fetch',async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return new Response(Uint8Array.from([1,2,3,4]),{headers:{'content-type':'application/octet-stream'}});});
    await assert.rejects(prepareNaiVibes(connection,{enabled:true,items:[original]},{put:async x=>writes.push(x)}),/尚未准备/);
    assert.equal(calls.length,0);
    const prepared=await prepareNaiVibes(connection,{enabled:true,items:[original]},{put:async x=>writes.push(x)},undefined,{encodeMissing:true});
    assert.equal(calls.length,1);assert.equal(prepared.encoded,1);assert.equal(naiVibeEncodingReady(writes[0]),true);
    assert.deepEqual(await writes[0].image.arrayBuffer(),await original.image.arrayBuffer());
    assert.equal(original.encodings['v4-5full']['1.00'],'@@corrupt@@');
});

test('malformed historical Vibe snapshots cannot silently enter an image request',()=>{
    for(const change of [x=>x.images=['@@'],x=>x.strengths=[null],x=>x.strengths=Array(1),x=>x.informationExtracted=[2],x=>x.ids=[],x=>x.normalize='false']){
        const value=ready();change(value);assert.throws(()=>applyNaiVibes(request(),value));
    }
    const input=request(),snapshot=ready(),before=structuredClone(input),original=structuredClone(snapshot),applied=applyNaiVibes(input,snapshot);
    assert.deepEqual(input,before);assert.deepEqual(snapshot,original);
    assert.equal(applied.body.input,'1.2::artist:locked::');assert.equal(applied.body.parameters.negative_prompt,'fixed negative');
});

test('Vibe submission copies normalize to PNG and 1024px while the saved JPEG remains unchanged',async()=>{
    const source=new Blob([new Uint8Array([255,216,255,1,2,3])],{type:'image/jpeg'}),events=[],canvas={width:0,height:0,
        getContext:()=>({drawImage:(...args)=>events.push(['draw',...args.slice(1)] )}),
        toDataURL:type=>{events.push(['encode',type]);return 'data:image/png;base64,'+btoa(String.fromCharCode(137,80,78,71,13,10,26,10));}};
    const host={URL:{createObjectURL:()=>{events.push(['create']);return 'blob:fixture';},revokeObjectURL:url=>events.push(['revoke',url])},
        Image:class{naturalWidth=2048;naturalHeight=1024;async decode(){}},document:{createElement:()=>canvas}};
    const copy=await prepareNaiVibeImage(host,source);
    assert.equal(canvas.width,1024);assert.equal(canvas.height,512);assert.equal(copy.type,'image/png');
    assert.equal(source.type,'image/jpeg');assert.deepEqual([...new Uint8Array(await source.arrayBuffer())],[255,216,255,1,2,3]);
    assert.deepEqual(events.at(-1),['revoke','blob:fixture']);
    await assert.rejects(prepareNaiVibeImage({},source),/无法.*转换/);
});

test('ordinary image or untyped JSON responses are never accepted as paid Vibe encodings',async t=>{
    let response,writes=0;t.mock.method(globalThis,'fetch',async()=>response);
    const state={enabled:true,items:[{...await item(),encodings:{}}]},store={put:async()=>writes++};
    for(const value of [new Response(new Uint8Array([255,216,255,1]),{headers:{'content-type':'application/octet-stream'}}),
        new Response('{"base_resp":{"status_code":1004}}',{headers:{'content-type':'application/octet-stream'}})]){
        response=value;await assert.rejects(prepareNaiVibes(connection,state,store,undefined,{encodeMissing:true}),/错误信息或普通图片/);
    }
    assert.equal(writes,0);
});

test('a paid encoding survives cache-write failure, can be exported, and retry saves without another request',async t=>{
    clearPendingNaiVibeEncodings();t.after(clearPendingNaiVibeEncodings);
    const value={...await naiVibeFromImage(png(73,73),'quota.png'),encodings:{}},state={enabled:true,items:[value]};
    let calls=0,writes=0,saved;
    t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(Uint8Array.from([11,12,13,14]),{headers:{'content-type':'application/octet-stream'}});});
    const store={put:async next=>{writes++;if(writes===1)throw Error('quota');saved=next;}};
    await assert.rejects(prepareNaiVibes(connection,state,store,undefined,{encodeMissing:true}),/已收到编码.*本页暂存/);
    assert.equal(calls,1);assert.equal(naiVibeEncodingReady(value),true);
    const [backup]=await importNaiVibes(await (await exportNaiVibes([value],{bundle:false})).text());
    assert.equal(backup.encodings['v4-5full']['1.00'],btoa(String.fromCharCode(11,12,13,14)));
    const prepared=await prepareNaiVibes(connection,state,store,undefined,{encodeMissing:true});
    assert.equal(calls,1);assert.equal(writes,2);assert.equal(prepared.encoded,0);assert.equal(naiVibeEncodingReady(saved),true);
    assert.deepEqual(value.encodings,{},'failed/successful persistence does not mutate the UI input snapshot');
});

test('disposing the Vibe view releases temporary paid encodings after failed persistence',async t=>{
    clearPendingNaiVibeEncodings();t.after(clearPendingNaiVibeEncodings);
    const value={...await naiVibeFromImage(png(75,75),'dispose.png'),encodings:{}};
    t.mock.method(globalThis,'fetch',async()=>new Response(Uint8Array.from([21,22,23]),{headers:{'content-type':'application/octet-stream'}}));
    await assert.rejects(prepareNaiVibes(connection,{enabled:true,items:[value]},{put:async()=>{throw Error('quota');}},undefined,{encodeMissing:true}),/本页暂存/);
    assert.equal(naiVibeEncodingReady(value),true);
    const view=createVibeView({host:{URL:{}},field:()=>({}),store:{},connection:()=>connection,run(){},download(){}});
    view.dispose();assert.equal(naiVibeEncodingReady(value),false);
});

test('actual Vibe view invokes the reference conflict guard before confirmation and paid preparation',async()=>{
    const fields=new Map(),field=name=>{if(!fields.has(name))fields.set(name,{value:'',checked:false,textContent:'',replaceChildren(){}});return fields.get(name);};
    let confirmations=0,runs=0;
    const value={...await item(),image:null,encodings:{}},state={enabled:true,normalize:true,items:[value]};
    const element=()=>({className:'',style:{},dataset:{},append(){}}),host={document:{createElement:element,createTextNode:x=>x},URL:{}};
    const view=createVibeView({host,field,store:{load:async()=>state},connection:()=>connection,
        run:fn=>{runs++;return fn(new AbortController().signal);},confirm:async()=>{confirmations++;return true;},download(){},
        referenceGuard:()=>{throw Error('精确参考与氛围参考冲突');}});
    view.bind();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(field('vibePrepare').disabled,true);assert.match(field('vibeSupport').textContent,/冲突/);
    await assert.rejects(field('vibePrepare').onclick(),/冲突/);assert.equal(runs,1);assert.equal(confirmations,0);
    await assert.rejects(view.prepare(connection),/冲突/);
});
