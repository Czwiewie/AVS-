import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {MODELS,STYLE_FIELDS,knownNaiModel,supportsStyleImage,identityImageLimit,makeImageRequest} from '../src/api.js';
import {artistTemplateStatus,createArtistTemplate} from '../src/artist-template.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';
import {createNaiStyleCache} from '../src/nai-style-cache.js';

// Execute the production orchestration helpers, with storage/UI/API boundaries
// supplied in memory. No provider call or model inference is made by this file.
const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
function section(start,end) {
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert(a>=0 && b>a,start);return source.slice(a,b);
}
const signal=()=>new AbortController().signal;
const options={strength45:0.6,fidelity45:0.4,strength5:1.25,fit:'contain'};
const pending=()=>({name:'作者原文',mode:'adaptive',positive:'artist:old_example, silver hair, old red dress, old forest',negative:'old green cup'});
const connection=()=>({imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[0],naiModel:MODELS[0],
    naiReference:{enabled:true,...options},referenceSettings:{sendOriginal:true,naiStyleReference:{...options}}});
const newScene={base:'one adult woman in a new moonlit hall',negative:'new-scene wires',characters:[{
    positive:'adult woman, black hair, violet eyes, new ivory robe, holding a new blue teacup',negative:''
}]};
const deps={MODELS,STYLE_FIELDS,knownNaiModel,supportsStyleImage,identityImageLimit,artistTemplateStatus,NAI_REFERENCE_DEFAULTS,createNaiStyleCache};

const metadataBuild=new Function('state','deps',`
    const {supportsStyleImage,artistTemplateStatus}=deps;
    const checked=()=>state.sendOriginal!==false,stage=()=>{},go=()=>{};
    const savedStyles=()=>state.stored.styles,settings=()=>state.stored,save=()=>state.saves++,populateStyles=()=>state.populates++;
    const disposed=false,field=key=>state.fields[key]??=( {} );
    const analyzeArtistTemplate=async()=>{state.analysisCalls++;if(state.analysisError)throw Error(state.analysisError);return state.prepared;};
    ${section('    function saveEmbeddedStyle(','    async function reanalyzeEmbeddedReference(')}
    return {saveEmbeddedStyle,prepareEmbeddedReference};
`);
function metadataFixture(style) {
    return {stored:{styles:[style],selectedStyle:style.id},fields:{},saves:0,populates:0,analysisCalls:0,sendOriginal:true};
}

test('actual metadata guard uses pending original-image references without analyzing or copying old prompt bytes',async()=>{
    const style={id:'metadata-source',name:'原图',reference:true,imageId:'pixels',metadataImageOnly:true,embeddedPrompt:pending()};
    const original=JSON.stringify(style.embeddedPrompt),state=metadataFixture(style),api=metadataBuild(state,deps);
    await api.prepareEmbeddedReference(style,{...connection(),visionKey:'fixture-only',visionModel:'fixture'},signal());
    assert.equal(state.analysisCalls,0);assert.equal(JSON.stringify(style.embeddedPrompt),original);
    for(const imageProtocol of ['nai','openai']) {
        const config=imageProtocol==='nai'?connection():{imageProtocol:'openai',imageModel:'gpt-image-2'};
        const req=makeImageRequest(config,newScene,style,{seed:7},[],imageProtocol==='nai'?
            {naiData:btoa('saved-original-pixels'),options}:{image:{type:'image/png',data:btoa('original-pixels'),blob:new Blob(['pixels'],{type:'image/png'})}});
        assert.equal(req.styleImage,true);
        assert.match(req.prompt,/new moonlit hall/);assert.doesNotMatch(req.prompt,/old_example|silver hair|old red dress|old forest|old green cup/);
        assert.doesNotMatch(req.prompt,/azur lane/i,'image-only reference does not fall back to default art');
    }
});

test('actual pending metadata guard rejects disabling or losing the only image reference',async()=>{
    const base={id:'only',reference:true,imageId:'pixels',metadataImageOnly:true,embeddedPrompt:pending()};
    for(const [style,config]of [
        [base,{...connection(),referenceSettings:{sendOriginal:false}}],
        [{...base,imageId:''},connection()],
        [base,{...connection(),imageProvider:'other',naiReferenceRelay:false}]
    ]) {
        const state=metadataFixture(style),api=metadataBuild(state,deps);
        await assert.rejects(api.prepareEmbeddedReference(style,config,signal()),/目前只用原图/);
        assert.equal(state.analysisCalls,0);assert.equal(state.saves,0);
    }
});

test('actual metadata save clears image-only mode after a successful classification and preserves original source text',async()=>{
    const style={id:'only',reference:true,imageId:'pixels',metadataImageOnly:true,embeddedPrompt:pending()};
    const prepared=createArtistTemplate(style.embeddedPrompt,{positive:[{index:0,kind:'fixed'},{index:1,kind:'scene'},
        {index:2,kind:'scene'},{index:3,kind:'scene'}],negative:[{index:0,kind:'scene'}]});
    const state=metadataFixture(style),api=metadataBuild(state,deps),saved=api.saveEmbeddedStyle(style,prepared);
    assert.equal(saved.metadataImageOnly,false);assert.equal(state.stored.styles[0],saved);
    assert.equal(saved.imageId,'pixels');assert.equal(state.saves,1);assert.equal(state.populates,1);
    assert.equal(prepared.positive,style.embeddedPrompt.positive);
    const req=makeImageRequest({...connection(),referenceSettings:{sendOriginal:false}},newScene,saved,{seed:7});
    assert.match(req.prompt,/artist:old_example/);assert.doesNotMatch(req.prompt,/silver hair|old red dress|old forest|old green cup/);
});

const uploadBuild=new Function('state','deps',`
    const {supportsStyleImage,artistTemplateStatus}=deps;
    const readConnections=()=>state.connection,archiveScope=()=>state.scope,context=()=>({}),settings=()=>state.stored;
    const referenceBlob=async file=>file,readNaiStyleOptions=()=>({...state.options}),stage=()=>{},decodeReferencePixels=()=>{};
    const readImageMetadata=async()=>state.metadata;
    const analyzeArtistTemplate=async()=>{state.analysisCalls++;if(state.analysisError)throw Error(state.analysisError);return state.prepared;};
    const extractStyle=async()=>{state.visionCalls++;throw Error('fixture unavailable');},raster=async()=> 'fixture-image';
    const recoverPhase=(_signal,{attempt})=>attempt();
    const disposed=false,uniqueId=()=> 'new-pixels',qualityTouched=true,saveDraw=()=>{};
    const pictures={putStyleImage:async(id,blob)=>state.images.set(id,blob),removeStyleImage:async id=>state.images.delete(id)};
    const addStyle=(value,replace)=>{state.uploaded=value;state.replace=replace;},notify=message=>state.notices.push(message);
    const field=key=>state.fields[key]??=( {} );
    ${section('    async function analyze(file,','    async function referenceBlob(')}
    return analyze;
`);
function uploadFixture(overrides={}) {
    return {connection:connection(),scope:'one-chat',stored:{},options,metadata:{positive:pending().positive,negative:pending().negative,source:'PNG Comment'},
        analysisCalls:0,visionCalls:0,images:new Map(),notices:[],fields:{},...overrides};
}
const file=()=>Object.assign(new Blob(['fixture-original'],{type:'image/png'}),{name:'reference.png'});

test('actual upload saves pending metadata as pixels-only when NAI can receive originals without a vision API',async()=>{
    const state=uploadFixture();await uploadBuild(state,deps)(file(),signal());
    assert.equal(state.uploaded.metadataImageOnly,true);assert.equal(state.uploaded.imageId,'new-pixels');
    assert.equal(state.uploaded.naiStyleReference.enabled,true);assert.equal(state.images.size,1);
    assert.equal(state.uploaded.embeddedPrompt.positive,pending().positive);assert.equal(state.analysisCalls,0);
    assert(state.notices.some(text=>text.includes('未分析的原文不会混入新画面')));
});

test('actual upload retains original-image mode when metadata classification fails and leaves textual classification pending',async()=>{
    const state=uploadFixture({connection:{...connection(),visionKey:'fixture',visionModel:'fixture'},analysisError:'classification fixture failure'});
    await uploadBuild(state,deps)(file(),signal());
    assert.equal(state.analysisCalls,1);assert.equal(state.uploaded.metadataImageOnly,true);
    assert.equal(artistTemplateStatus(state.uploaded.embeddedPrompt),'pending');assert.equal(state.images.size,1);
});

test('actual upload does not label unavailable or explicitly disabled original references as usable image-only mode',async()=>{
    for(const config of [{connection:connection(),stored:{sendNaiStyle:false}},
        {connection:{...connection(),imageProvider:'other',naiReferenceRelay:false}}]) {
        const state=uploadFixture(config);await uploadBuild(state,deps)(file(),signal());
        assert.equal(state.uploaded.metadataImageOnly,false);assert.equal(state.images.size,1,'original bytes remain available for later classification');
        const guard=metadataBuild(metadataFixture(state.uploaded),deps);
        await assert.rejects(guard.prepareEmbeddedReference(state.uploaded,state.connection,signal()),/配置视觉提示词 API/);
    }
});

const pixelsBuild=new Function('state','deps',`
    const {STYLE_FIELDS,MODELS,knownNaiModel,supportsStyleImage,createNaiStyleCache,identityImageLimit}=deps;
    const describeReferenceTransport=()=>{},readNaiStyleOptions=()=>({...state.options}),checked=()=>state.sendOriginal!==false,stage=()=>{};
    const field=key=>state.fields[key]??=( {} );
    const pictures={getStyleImage:async()=>state.blob,getIdentityImage:async()=>state.identity};
    const referenceBlob=async blob=>blob;
    const naiStyleCache=createNaiStyleCache({readImage:()=>state.blob,prepare:async(_blob,v5,options)=>{
        state.styleModels.push({v5,options});return btoa('prepared-original');},crypto:state.crypto});
    const readBindings=()=>({'person':{type:'fan',imageToken:state.identity.token}}),imageKey=()=> 'person';
    const host={};let lastNaiPortrait;
    const prepareNaiPortrait=async(_host,_blob,v5)=>{state.identityModels.push(v5);return btoa('prepared-person');};
    ${section('    async function styleImage(','    async function listModels(')}
    ${section('    async function identityImages(','    function addShotControl(')}
    return {styleImage,identityImages};
`);
function pixelFixture(crypto=webcrypto) {
    const blob=new Blob(['same-original-pixels'],{type:'image/png'});
    return {blob,crypto,options,sendOriginal:true,fields:{},styleModels:[],identityModels:[],identity:{token:'token',blob}};
}
const originalStyle=()=>({id:'reference',name:'原图',reference:true,imageId:'pixels',metadataImageOnly:true,embeddedPrompt:pending()});

test('actual style and identity preparation prefer the known image model over stale format controls',async()=>{
    const state=pixelFixture(),api=pixelsBuild(state,deps),style=originalStyle();
    const person={characters:[{archiveId:'person',label:'角色',imageToken:'token'}]};
    for(const [imageModel,naiModel,v5]of [[MODELS[0],MODELS[1],false],[MODELS[1],MODELS[0],true]]) {
        const config={...connection(),imageModel,naiModel};
        await api.styleImage(style,config,signal());await api.identityImages(person,config,'scope',signal());
        assert.equal(state.styleModels.at(-1).v5,v5);assert.equal(state.identityModels.at(-1),v5);
    }
    const alias={...connection(),imageProvider:'other',naiReferenceRelay:true,imageModel:'my-custom-nai-alias',naiModel:MODELS[1]};
    const state2=pixelFixture(),api2=pixelsBuild(state2,deps);
    await api2.styleImage(style,alias,signal());await api2.identityImages(person,alias,'scope',signal());
    assert.equal(state2.styleModels[0].v5,true);assert.equal(state2.identityModels[0],true);
});

test('actual historical style guard stops if the browser cannot fingerprint a required original',async()=>{
    const state=pixelFixture({}),api=pixelsBuild(state,deps),config={...connection(),referenceImageHash:'expected-original-hash'};
    await assert.rejects(api.styleImage(originalStyle(),config,signal()),/无法核对历史原图/);
    assert.equal(config.preparedNaiStyleReference,undefined);assert.equal(config.preparedNaiStyleImageHash,undefined);
    assert.match(state.fields.referenceTransport.textContent,/原图未发送/);
});

test('actual historical style guard accepts the same fingerprint and rejects replaced image bytes',async()=>{
    const state=pixelFixture(),api=pixelsBuild(state,deps),first=connection();
    const initial=await api.styleImage(originalStyle(),first,signal());
    assert.match(initial.sourceHash,/^[a-f0-9]{64}$/);
    const history={...connection(),referenceImageHash:initial.sourceHash};
    const cached=await api.styleImage(originalStyle(),history,signal());
    assert.equal(cached.cached,true);assert.equal(history.preparedNaiStyleImageHash,initial.sourceHash);
    state.blob=new Blob(['replacement-pixels'],{type:'image/png'});
    await assert.rejects(api.styleImage(originalStyle(),{...connection(),referenceImageHash:initial.sourceHash},signal()),/已被替换/);
});

test('actual pixels-only style guard rejects turning off originals instead of sending an empty style',async()=>{
    const state=pixelFixture(),api=pixelsBuild(state,deps),config={...connection(),referenceSettings:{sendOriginal:false}};
    await assert.rejects(api.styleImage(originalStyle(),config,signal()),/这套画风只有原图/);
    assert.equal(state.styleModels.length,0);
});
