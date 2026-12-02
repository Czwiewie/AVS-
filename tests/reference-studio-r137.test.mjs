import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {fingerprintReference} from '../src/reference-image.js';
import {STYLE_FIELDS,supportsStyleImage,makeImageRequest} from '../src/api.js';

// Execute production storage-to-attachment helpers. The PNG is a fixed fixture,
// not a provider-generated output; no paid service is contacted by this file.
const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>{
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert(a>=0&&b>a,start);return source.slice(a,b);
};
const create=new Function('state','deps',`
    const {STYLE_FIELDS,supportsStyleImage,fingerprintReference,webcrypto}=deps;
    const host={get crypto(){return state.crypto??webcrypto;}};
    const describeReferenceTransport=()=>{},readNaiStyleOptions=()=>({}),checked=()=>false,stage=()=>{};
    const pictures={getStyleImage:async id=>{state.reads.push(id);return state.original;}};
    const field=key=>state.fields[key]??={};
    ${section('    async function referenceBlob(','    async function decodeReferencePixels(')}
    ${section('    async function styleImage(','    async function listModels(')}
    return {styleImage,referenceBlob};
`);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const style={id:'selected-style',name:'saved reference',reference:true,imageId:'actual-original-id',line:'fine blue contours'};
const plan={base:'one adult woman holding a blue cup in a new room',characters:[{positive:'adult woman, black hair, ivory silk robe'}]};
const models={openai:'gpt-image-2',grok:'grok-imagine-image-2.0',gemini:'gemini-nano-banana-2.1',
    qwen:'qwen-image-3.0-pro',seedream:'doubao-seedream-5-5-261028',minimax:'MiniMax-H3-Image'};
function fixture(original=new Blob([png],{type:'image/png'})){
    const state={original,reads:[],fields:{}};
    return {state,api:create(state,{STYLE_FIELDS,supportsStyleImage,fingerprintReference,webcrypto})};
}
async function serializedStyleBytes(protocol,request){
    const body=request.body;
    if(protocol==='openai')return Buffer.from(await body.getAll('image[]').at(-1).arrayBuffer());
    let data;
    if(protocol==='gemini')data=body.input.filter(part=>part.type==='image').at(-1).data;
    else if(protocol==='grok')data=(body.images?.at(-1)??body.image).url;
    else if(protocol==='qwen')data=body.input.messages[0].content.filter(part=>part.image).at(-1).image;
    else if(protocol==='seedream')data=Array.isArray(body.image)?body.image.at(-1):body.image;
    else if(protocol==='minimax')data=body.images.at(-1).image_url;
    assert.equal(typeof data,'string',protocol+' sends image bytes');
    return Buffer.from(data.includes('base64,')?data.split('base64,')[1]:data,'base64');
}
for(const [imageProtocol,imageModel]of Object.entries(models)){
    test(`stored original -> ${imageProtocol} wire retains the exact image bytes instead of a thumbnail or metadata prompt`,async()=>{
        const {state,api}=fixture(new Blob([png],{type:'application/octet-stream'}));
        const config={imageProtocol,imageModel,referenceSettings:{sendOriginal:true}};
        const attachment=await api.styleImage(style,config,new AbortController().signal);
        assert.deepEqual(state.reads,['actual-original-id']);
        assert.equal(attachment.image.type,'image/png','magic bytes repair an incorrect uploaded MIME type');
        assert.deepEqual(Buffer.from(await attachment.image.blob.arrayBuffer()),png);
        assert.equal(attachment.sourceHash,createHash('sha256').update(png).digest('hex'));
        assert.equal(config.preparedStyleImageHash,attachment.sourceHash);
        const request=makeImageRequest(config,plan,style,{seed:9},[],attachment);
        assert.equal(request.styleImage,true);
        assert.deepEqual(await serializedStyleBytes(imageProtocol,request),png);
        assert.match(request.prompt,/supplies illustration technique only/);
        assert.doesNotMatch(request.prompt,/Azur Lane/i);
    });
}
test('a missing saved original stops the production storage helper before image submission',async()=>{
    const {state,api}=fixture(null);
    await assert.rejects(api.styleImage(style,{imageProtocol:'openai',imageModel:models.openai,
        referenceSettings:{sendOriginal:true}},new AbortController().signal),/原图未能读取或处理/);
    assert.deepEqual(state.reads,['actual-original-id']);
    assert.match(state.fields.referenceTransport.textContent,/原图未发送/);
});
test('explicit text-only selection and artist strings never read the unrelated style image',async()=>{
    const {state,api}=fixture(),connection={imageProtocol:'openai',imageModel:models.openai,referenceSettings:{sendOriginal:false}};
    assert.equal(await api.styleImage(style,connection,new AbortController().signal),undefined);
    assert.equal(await api.styleImage({...style,artist:{positive:'artist:original'}},{...connection,referenceSettings:{sendOriginal:true}},new AbortController().signal),undefined);
    assert.deepEqual(state.reads,[]);
});

test('non-NAI historical references retain the same original and reject replacement image bytes',async()=>{
    const expected=createHash('sha256').update(png).digest('hex');
    for(const [imageProtocol,imageModel]of Object.entries(models)){
        const {state,api}=fixture();
        const config=()=>({imageProtocol,imageModel,referenceSettings:{sendOriginal:true},referenceImageHash:expected});
        const first=config(),again=config();
        assert.equal((await api.styleImage(style,first,new AbortController().signal)).sourceHash,expected,imageProtocol);
        assert.equal((await api.styleImage(style,again,new AbortController().signal)).sourceHash,expected,imageProtocol);
        assert.equal(again.preparedStyleImageHash,expected);
        state.original=new Blob([png,'replacement bytes'],{type:'image/png'});
        const changed=config();
        await assert.rejects(api.styleImage(style,changed,new AbortController().signal),/已被替换/,imageProtocol);
        assert.equal(changed.preparedStyleImageHash,undefined);
        assert.match(state.fields.referenceTransport.textContent,/原图未发送/);
    }
});
test('non-NAI historical references cannot skip verification when browser hashing is unavailable',async()=>{
    for(const [imageProtocol,imageModel]of Object.entries(models)){
        const {state,api}=fixture();state.crypto={};
        const config={imageProtocol,imageModel,referenceSettings:{sendOriginal:true},
            referenceImageHash:createHash('sha256').update(png).digest('hex')};
        await assert.rejects(api.styleImage(style,config,new AbortController().signal),/无法核对历史原图/,imageProtocol);
        assert.equal(config.preparedStyleImageHash,undefined);
    }
});
test('an explicit original request with no saved image ID stops rather than quietly sending text',async()=>{
    const {state,api}=fixture();
    for(const [imageProtocol,imageModel]of Object.entries(models))
        await assert.rejects(api.styleImage({...style,imageId:undefined},{imageProtocol,imageModel,
            referenceSettings:{sendOriginal:true}},new AbortController().signal),/原图记录已丢失/,imageProtocol);
    assert.deepEqual(state.reads,[]);
});
test('per-style opt-out without a connection snapshot cannot turn a pixels-only style into an empty text style',async()=>{
    const {state,api}=fixture();
    const originalOnly={reference:true,imageId:'only-original',sendOriginal:false};
    for(const [imageProtocol,imageModel]of Object.entries(models))
        await assert.rejects(api.styleImage(originalOnly,{imageProtocol,imageModel},new AbortController().signal),/这套画风只有原图/,imageProtocol);
    assert.deepEqual(state.reads,[]);
    assert.equal(await api.styleImage({...style,sendOriginal:false},{imageProtocol:'openai',imageModel:models.openai},
        new AbortController().signal),undefined,'an actual text style may explicitly opt out of originals');
});
