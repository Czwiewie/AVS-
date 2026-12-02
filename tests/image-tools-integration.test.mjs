import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {makeImageRequest,generate,MODELS,IMAGE_PATHS,endpoint,knownNaiModel} from '../src/api.js';
import {prepareNaiVibes,applyNaiVibes,naiVibeSupport,assertNaiVibeCompatible} from '../src/nai-vibe.js';
import {makeInpaintRequest,prepareEditInstruction} from '../src/inpaint.js';
import {NATIVE_IMAGE_PROVIDERS} from '../src/image-providers.js';
import {archiveScope} from '../src/identity.js';
import {fandomCardKey} from '../src/fandom.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
function section(start,end) {const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a);return source.slice(a,b);}
const prepareFactory=new Function('deps','state',`
    const {makeImageRequest,MODELS,prepareNaiVibes,applyNaiVibes,assertNaiVibeCompatible}=deps;
    const vibeStore={load:async()=>state.vibes,put:async()=>{throw Error('No encoding while drawing');}};
    const vibeView={prepare:async(connection,signal)=>{state.prepareCalls++;return deps.naiVibeSupport(connection)?prepareNaiVibes(connection,state.vibes,vibeStore,signal):null;}};
    ${section('    async function prepareImageRequest(','    function sameJobSource(')}
    return prepareImageRequest;
`);
const model=MODELS[0],baseConnection={imageProtocol:'nai',imageProvider:'official',imageModel:model,naiModel:model};
const style={name:'original locked style',artist:{name:'original locked style',mode:'raw',positive:'1.2::artist:fixed_original::',negative:'style flaws'}};
const scene={base:'a woman near a window',negative:'extra cup',characters:[{positive:'long black hair',negative:''}]};
const snapshot={images:[btoa('cached-vibe-original')],strengths:[0.6],informationExtracted:[1],normalize:true,ids:['vibe-original']};
function prepareFixture(items=[]) {const state={prepareCalls:0,vibes:{enabled:true,normalize:true,items}};return {state,prepare:prepareFactory({makeImageRequest,MODELS,prepareNaiVibes,applyNaiVibes,naiVibeSupport,assertNaiVibeCompatible},state)};}

test('actual studio blocks precise-style and enabled Vibe together before encoding or image submission',async t=>{
    let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('Unexpected provider call');});
    const referenceStyle={reference:true,line:'fine colored linework'};
    const precise={naiData:'original-style-pixels',options:{strength45:0.6,fidelity45:0.4,strength5:1.25,fit:'contain'}};
    const {prepare}=prepareFixture([{id:'cached',hash:'hash',enabled:true,strength:0.6,informationExtracted:1,
        encodings:{'v4-5full':{'1.00':btoa('cached-vibe')}}}]);
    await assert.rejects(prepare({...baseConnection},scene,referenceStyle,{seed:7},[],precise,new AbortController().signal),/精确参考|精准参考/);
    await assert.rejects(prepare({...baseConnection,preparedVibes:snapshot},scene,referenceStyle,{seed:7},[],precise,new AbortController().signal),/精确参考|精准参考/);
    assert.equal(calls,0);
});

test('actual studio prepared requests preserve historical Vibe bytes even after the library has changed',async()=>{
    const {state,prepare}=prepareFixture([]),connection={...baseConnection,preparedVibes:snapshot};
    const result=await prepare(connection,scene,null,{seed:9},[],undefined,new AbortController().signal);
    assert.deepEqual(result.body.parameters.reference_image_multiple,snapshot.images);assert.equal(state.prepareCalls,0);
    assert.deepEqual(result.vibeSnapshot,snapshot);
});
test('actual studio never applies Vibe to raw artist strings and NAI5 still generates normally',async()=>{
    const {state,prepare}=prepareFixture([{id:'missing',enabled:true}]);
    const artistRequest=await prepare({...baseConnection,artistString:style.artist,preparedVibes:snapshot},scene,style,{seed:9},[],undefined,new AbortController().signal);
    assert.equal(artistRequest.body.parameters.reference_image_multiple,undefined);assert.equal(state.prepareCalls,0);
    assert.match(artistRequest.body.input,/1\.2::artist:fixed_original::/);
    const v5=await prepare({...baseConnection,imageModel:MODELS[1],naiModel:MODELS[1],vibeConfig:{enabled:true,items:[{id:'missing',hash:'old',enabled:true}]}},scene,null,{seed:9},[],undefined,new AbortController().signal);
    assert.equal(v5.body.model,MODELS[1]);assert.equal(v5.body.parameters.reference_image_multiple,undefined);
});
test('a queued task with Vibe globally disabled is unaffected by deleting unused references',async()=>{
    const {prepare}=prepareFixture([]);
    const request=await prepare({...baseConnection,vibeConfig:{enabled:false,normalize:true,items:[{id:'deleted',hash:'unused',enabled:true}]}},
        scene,null,{seed:9},[],undefined,new AbortController().signal);
    assert.equal(request.body.parameters.reference_image_multiple,undefined);
});
test('queued enabled Vibe freezes metadata and rejects replaced pixels before any image submission',async()=>{
    const encoding=btoa('existing-encoded-style');
    const {prepare}=prepareFixture([{id:'a',hash:'hash-a',enabled:true,strength:0.95,informationExtracted:0.5,encodings:{'v4-5full':{'1.00':encoding}}}]);
    const connection={...baseConnection,vibeConfig:{enabled:true,normalize:false,items:[{id:'a',hash:'hash-a',enabled:true,strength:0.25,informationExtracted:1}]}};
    const request=await prepare(connection,scene,null,{seed:9},[],undefined,new AbortController().signal);
    assert.deepEqual(request.body.parameters.reference_strength_multiple,[0.25]);assert.deepEqual(request.body.parameters.reference_information_extracted_multiple,[1]);
    await assert.rejects(prepare({...baseConnection,vibeConfig:{...connection.vibeConfig,items:[{...connection.vibeConfig.items[0],hash:'changed'}]}},scene,null,{seed:9},[],undefined,new AbortController().signal),/删除或替换/);
});

const regionFactory=new Function('deps','state',`
    const {endpoint,IMAGE_PATHS,knownNaiModel,archiveScope,fandomCardKey,NATIVE_IMAGE_PROVIDERS,generate,makeInpaintRequest,prepareEditInstruction}=deps;
    const nativeProtocols=Object.keys(NATIVE_IMAGE_PROVIDERS),context=()=>state.context,readOpenAIReferenceMode=()=> 'auto';
    const readConnections=()=>({...state.connection}),readDraw=()=>({seed:9,count:1,width:64,height:64});
    const stage=()=>{},uniqueId=()=> 'edited-version',notify=()=>{},paintPoster=()=>{},paintPreview=()=>{};
    const pictures={add:async row=>state.saved.push(row)},comicView={saveImageEdit:async(target,row)=>state.saved.push({target,row})};
    const Image=class{naturalWidth=64;naturalHeight=64;async decode(){}},URL=globalThis.URL;
    const styleSourceLabel=()=> 'reference';let rows=[],posterPreview;
    ${section('    function redrawConnection(','    function validateImageConnection(')}
    ${section('    async function generationDetails(','    async function drawComicPanel(')}
    ${section('    async function generateRegionEdit(','    function captureStyleProfile(')}
    return {generateRegionEdit,storeRegionEdit,redrawConnection};
`);
const png64=()=>{const bytes=new Uint8Array(32);bytes.set([137,80,78,71,13,10,26,10]);new DataView(bytes.buffer).setUint32(16,64);new DataView(bytes.buffer).setUint32(20,64);return new Blob([bytes],{type:'image/png'});};
const final64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
for(const protocol of ['nai','openai'])test(`actual regional edit generation and saving preserves source ${protocol} model, style, history and actual edit parameters`,async t=>{
    const context={chatId:'same-chat',characterId:1,chat:[]};
    const connection={...baseConnection,imageProtocol:protocol,imageProvider:protocol==='nai'?'official':'other',imageModel:protocol==='nai'?model:'gpt-image-2',
        naiBase:'https://provider.test/ai/generate-image-stream',naiKey:'fixture',otherBase:'https://provider.test/v1',otherKey:'fixture',otherSize:'auto'};
    const previous={id:'source-picture',model:connection.imageModel,naiModel:model,imageProtocol:protocol,imageProvider:connection.imageProvider,
        plan:{base:'1.2::artist:fixed_original::, original hair and costume',negative:'style flaws',characters:[]},requestPlan:{...scene,shot:{framing:'full body'}},requestStyle:style,
        draw:{width:64,height:64,steps:28,scale:5,sampler:'k_euler'},source:'source-reply',scope:archiveScope(context),cardKey:fandomCardKey(context),blob:png64()};
    const state={context,connection,saved:[]},api=regionFactory({endpoint,IMAGE_PATHS,knownNaiModel,archiveScope,fandomCardKey,NATIVE_IMAGE_PROVIDERS,generate,makeInpaintRequest,prepareEditInstruction},state),urls=[];
    t.mock.method(globalThis,'fetch',async(url,options)=>{urls.push(String(url));return protocol==='nai'?new Response(Buffer.from(final64,'base64'),{headers:{'content-type':'image/png'}}):Response.json({data:[{b64_json:final64}]});});
    const args={row:previous,image:png64(),mask:png64(),width:64,height:64,strength:0.65,instruction:'translucent moon jade earrings'};
    const result=await api.generateRegionEdit(args,new AbortController().signal);await api.storeRegionEdit(result,args);
    assert.equal(urls[0],protocol==='nai'?'https://provider.test/ai/generate-image':'https://provider.test/v1/images/edits');
    assert.equal(state.saved.length,1);const saved=state.saved[0];
    assert.equal(saved.model,previous.model);assert.equal(saved.editModel,protocol==='nai'?model+'-inpainting':'gpt-image-2');
    assert.equal(saved.id,'edited-version');assert.equal(saved.seriesId,previous.id);assert.strictEqual(saved.requestStyle,style);assert.equal(previous.id,'source-picture');
    assert.match(saved.plan.base,/1\.2::artist:fixed_original::/);assert.match(saved.plan.base,/moon jade earrings/);
    assert.equal(saved.regionEdit.originalId,previous.id);assert.equal(saved.scope,previous.scope);
});
test('legacy shot-only request metadata can be saved after a regional edit',async()=>{
    const state={context:{chatId:'chat',characterId:1,chat:[]},connection:{},saved:[]};
    const api=regionFactory({endpoint,IMAGE_PATHS,knownNaiModel,archiveScope,fandomCardKey,NATIVE_IMAGE_PROVIDERS,generate,makeInpaintRequest,prepareEditInstruction},state);
    const row={id:'legacy',model:'gpt-image-2',plan:{base:'original style',characters:[]},requestPlan:{shot:{framing:'full body'}},imageProtocol:'openai',requestStyle:null};
    await api.storeRegionEdit({blob:png64(),connection:{imageProtocol:'openai'},request:{body:new FormData(),model:'gpt-image-2',prompt:'original style, edited clasp'}},{row,instruction:'edited clasp',strength:0.5});
    assert.equal(state.saved.length,1);
});
