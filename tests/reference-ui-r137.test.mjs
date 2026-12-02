import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {fingerprintReference} from '../src/reference-image.js';
import {endpoint,IMAGE_PATHS,STYLE_FIELDS,supportsStyleImage,makeImageRequest} from '../src/api.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';
import {artistTemplateStatus} from '../src/artist-template.js';
import {validateStyleProfileSnapshot} from '../src/style-profiles.js';
import {snapshotRecipe,encodeRecipeFile,decodeRecipeFile} from '../src/recipes.js';
import {exportWorkshopArchive,parseWorkshopArchive} from '../src/workshop-transfer.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a,start);return source.slice(a,b);};
const signal=()=>new AbortController().signal;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const original=new Blob([png],{type:'image/png'});
const picture={blob:original,type:'image/png',data:png.toString('base64')};
const plan={base:'one adult woman at a moonlit window',characters:[{positive:'adult woman, black hair, ivory silk robe'}]};
const protocols={openai:'gpt-image-2.6-sunburst',gemini:'gemini-nano-banana-2.1',grok:'grok-imagine-image-2.0',
    qwen:'qwen-image-3.0-pro',seedream:'doubao-seedream-5-5-261028',minimax:'MiniMax-H3-Image'};
const connect=(imageProtocol,extra={})=>({imageProtocol,imageProvider:'other',imageModel:protocols[imageProtocol],...extra});
const metadata={source:'PNG text',positive:'artist:old_example, silver hair, old red dress, old forest',negative:'old green cup'};

const preferences=new Function('state','deps',`
    const {endpoint,IMAGE_PATHS,NAI_REFERENCE_DEFAULTS}=deps;
    const field=key=>state.fields[key]??={value:'',checked:false},text=key=>String(field(key).value).trim(),checked=key=>field(key).checked;
    const settings=()=>state.saved,savedStyles=()=>state.saved.styles,activeStyle=()=>state.saved.styles.find(x=>x.id===state.selected);
    let draftStyle=state.draftStyle,draftReference=state.draftReference;
    const chosenArtStyle=()=>state.useDraft?draftStyle:activeStyle(),save=()=>state.writes++,describeReferenceTransport=()=>{},vibeView=null;
    ${section('    function openAIReferenceBindingKey(','    function guardVibeReference(')}
    return {openAIReferenceBindingKey,readOpenAIReferenceMode,referenceSnapshot,saveOriginalStyleOption,field,
        get draftStyle(){return draftStyle;},get draftReference(){return draftReference;}};
`);
function preferenceSetup(extra={}){
    const state={saved:{styles:[{id:'a',imageId:'img-a',reference:true,sendOriginal:true},{id:'b',imageId:'img-b',reference:true,sendOriginal:true}]},
        selected:'a',fields:{},writes:0,...extra};
    return {state,ui:preferences(state,{endpoint,IMAGE_PATHS,NAI_REFERENCE_DEFAULTS})};
}

test('actual OpenAI capability binding follows the same normalized address and exact model, never a different connection',()=>{
    const {state,ui}=preferenceSetup(),model='user deployment alias';
    const key=ui.openAIReferenceBindingKey('https://relay.test/v1/images/edits/',model);
    state.saved.otherReferenceBinding={key,mode:'edits'};
    for(const base of ['https://relay.test/v1','https://relay.test/v1/','https://relay.test/v1/images/generations','https://relay.test/v1/images/edits'])
        assert.equal(ui.readOpenAIReferenceMode(base,model),'edits',base);
    for(const [base,name]of [['https://other.test/v1',model],['https://relay.test/other',model],['https://relay.test/v1','another alias']])
        assert.equal(ui.readOpenAIReferenceMode(base,name),'auto');
    assert.equal(ui.openAIReferenceBindingKey('invalid',model),'');assert.equal(ui.openAIReferenceBindingKey('https://relay.test/v1',''),'');
    state.saved.otherReferenceBinding={key,mode:'unrecognized'};assert.equal(ui.readOpenAIReferenceMode('https://relay.test/v1',model),'auto');
});

test('actual approved alias modes reach makeImageRequest as real file uploads or ordered Qwen JSON pixels',async()=>{
    const {state,ui}=preferenceSetup(),model='user deployment alias',base='https://relay.test/v1';
    const config={imageProtocol:'openai',imageProvider:'other',imageModel:model,imageBase:base};
    config.openaiReferenceMode=ui.readOpenAIReferenceMode(base,model);assert.equal(supportsStyleImage(config),false);
    for(const mode of ['edits','qwen-json']){
        state.saved.otherReferenceBinding={key:ui.openAIReferenceBindingKey(base,model),mode};
        config.openaiReferenceMode=ui.readOpenAIReferenceMode(base,model);assert.equal(supportsStyleImage(config),true);
        const request=makeImageRequest(config,plan,{reference:true,imageId:'saved-image',line:'tapered contours'},{seed:8},[],{image:picture});
        assert.equal(request.styleImage,true);
        if(mode==='edits'){
            assert.equal(request.path,'/images/edits');assert(request.body instanceof FormData);
            assert.deepEqual(Buffer.from(await request.body.getAll('image[]')[0].arrayBuffer()),png);
        } else {assert.equal(request.path,'/images/generations');assert.equal(request.body.image,'data:image/png;base64,'+picture.data);}
        const changed={...config,imageBase:'https://other.test/v1',openaiReferenceMode:ui.readOpenAIReferenceMode('https://other.test/v1',model)};
        assert.equal(supportsStyleImage(changed),false);
    }
});

test('actual non-NAI original-image snapshot preserves user intent even when the current route is unsupported',()=>{
    const {ui}=preferenceSetup();ui.field('sendStyleOriginal').checked=true;
    const connection=connect('openai',{imageModel:'unknown deployment'});assert.equal(supportsStyleImage(connection),false);
    assert.equal(ui.referenceSnapshot({reference:true,imageId:'saved-image'},connection).sendOriginal,true);
    ui.field('sendStyleOriginal').checked=false;assert.equal(ui.referenceSnapshot({imageId:'saved-image'},connection).sendOriginal,false);
    ui.field('sendStyleOriginal').checked=true;
    assert.equal(ui.referenceSnapshot(null,connection).sendOriginal,false);
    assert.equal(ui.referenceSnapshot({imageId:'saved-image'},connect('comfy')).sendOriginal,false);
});

test('actual original-image save changes only the selected saved style, or only the active historical draft',()=>{
    const normal=preferenceSetup();normal.ui.field('sendStyleOriginal').checked=false;normal.ui.saveOriginalStyleOption();
    assert.equal(normal.state.saved.styles[0].sendOriginal,false);assert.equal(normal.state.saved.styles[1].sendOriginal,true);
    const savedDraft={reference:true,imageId:'history-image',sendOriginal:true};
    const savedReference={referenceImageHash:'historical-fingerprint',referenceSettings:{sendOriginal:true,naiStyleReference:{fit:'contain'}}};
    const history=preferenceSetup({draftStyle:structuredClone(savedDraft),draftReference:structuredClone(savedReference),useDraft:true});
    history.ui.field('sendStyleOriginal').checked=false;history.ui.saveOriginalStyleOption();
    assert.equal(history.ui.draftStyle.sendOriginal,false);assert.equal(history.ui.draftReference.referenceSettings.sendOriginal,false);
    assert.equal(history.ui.draftReference.referenceImageHash,'historical-fingerprint');
    assert.equal(history.ui.draftReference.referenceSettings.naiStyleReference.fit,'contain');
    assert.equal(history.state.saved.styles[0].sendOriginal,true);assert.equal(history.state.saved.styles[1].sendOriginal,true);
    assert.equal(savedDraft.sendOriginal,true);assert.equal(savedReference.referenceSettings.sendOriginal,true);
});

const uploadBuild=new Function('state','deps',`
    const {STYLE_FIELDS,supportsStyleImage,artistTemplateStatus}=deps,settings=()=>state.saved,readConnections=()=>state.connection;
    const archiveScope=()=> 'chat',context=()=>({}),referenceBlob=async file=>file,decodeReferencePixels=()=>{};
    const readImageMetadata=async()=>state.metadata??null,raster=async()=> 'data:image/png;base64,fixture';
    const extractStyle=async()=>{state.visualCalls++;throw Error('visual fixture failed');};
    const analyzeArtistTemplate=async()=>{state.metadataCalls++;throw Error('metadata fixture failed');};
    const recoverPhase=()=>{throw Error('Unexpected retry with a supported original-image route');};
    const readNaiStyleOptions=()=>({strength45:0.6,fidelity45:0.4,strength5:1.25,fit:'contain'});
    const stage=()=>{},uniqueId=()=> 'new-image',disposed=false,qualityTouched=true;
    const pictures={putStyleImage:async(id,blob)=>{state.images.set(id,blob);},removeStyleImage:async id=>state.images.delete(id)};
    const addStyle=value=>{state.style=value;},notify=message=>state.notice=message,field=()=>({}),saveDraw=()=>{};
    ${section('    async function analyze(file,','    async function referenceBlob(')}
    return analyze;
`);
const uploadDeps={STYLE_FIELDS,supportsStyleImage,artistTemplateStatus};
const uploadState=(imageProtocol,extra={})=>({saved:{},images:new Map(),visualCalls:0,metadataCalls:0,connection:connect(imageProtocol),...extra});

for(const [name,settings]of [['no visual API',{}],['failed visual extraction',{withVision:true}],['pending embedded metadata',{metadata}],['failed metadata extraction',{metadata,withVision:true}]]){
    test('actual upload supports six original-image routes with '+name,async()=>{
        for(const protocol of Object.keys(protocols)){
            const state=uploadState(protocol,{metadata:settings.metadata});
            if(settings.withVision)Object.assign(state.connection,{visionModel:'fixture',visionKey:'LOCAL-ONLY'});
            await uploadBuild(state,uploadDeps)(original,signal());
            assert.strictEqual(state.images.get('new-image'),original,protocol);
            assert.equal(state.style.reference,true,protocol);assert.equal(state.style.sendOriginal,true,protocol);
            assert.equal(state.style.naiStyleReference,undefined,protocol);
            assert.equal(state.style.metadataImageOnly,settings.metadata?true:undefined,protocol);
            assert.equal(state.visualCalls,settings.withVision&&!settings.metadata?1:0,protocol);
            assert.equal(state.metadataCalls,settings.withVision&&settings.metadata?1:0,protocol);
            assert.match(state.notice,/原图/,protocol);
        }
    });
}

const imageGuardBuild=new Function('state','deps',`
    const {STYLE_FIELDS,supportsStyleImage,fingerprintReference,webcrypto}=deps,host={crypto:webcrypto};
    const describeReferenceTransport=()=>{},readNaiStyleOptions=()=>({}),checked=()=>false,stage=()=>{};
    const pictures={getStyleImage:async()=>state.original},referenceBlob=async value=>value,field=()=>({});
    ${section('    async function styleImage(','    async function listModels(')}
    return styleImage;
`);
test('actual original-only guard refuses text fallback when the image switch is off, the route is unknown, or the image is missing',async()=>{
    for(const protocol of Object.keys(protocols)){
        const style={reference:true,imageId:'original-only',sendOriginal:false};
        const config=connect(protocol,{referenceSettings:{sendOriginal:false}}),guard=imageGuardBuild({original},{...uploadDeps,fingerprintReference,webcrypto});
        await assert.rejects(guard(style,config,signal()),/只有原图/,protocol);
        const enabled=connect(protocol,{referenceSettings:{sendOriginal:true}});
        const attached=await guard({...style,sendOriginal:true},enabled,signal());assert.equal(attached.image.data,picture.data,protocol);
        await assert.rejects(imageGuardBuild({original:null},{...uploadDeps,fingerprintReference,webcrypto})({...style,sendOriginal:true},enabled,signal()),/本轮未发送生图请求/,protocol);
        await assert.rejects(guard({reference:true},enabled,signal()),/原图记录已丢失/,protocol);
        assert.equal(await guard({...style,line:'valid extracted tapered contours'},config,signal()),undefined,protocol);
    }
    const unknown=connect('openai',{imageModel:'unknown',referenceSettings:{sendOriginal:true}});
    await assert.rejects(imageGuardBuild({original},{...uploadDeps,fingerprintReference,webcrypto})({reference:true,imageId:'img',line:'ink contours'},unknown,signal()),/未确认能发送/);
});

test('profiles, expert recipes and configuration backups preserve Gemini transport while excluding connection capability approval',async()=>{
    const referenceSettings={sendOriginal:true};
    const connection=connect('gemini',{geminiTransport:'generateContent',geminiAspect:'2:3',geminiResolution:'1K',
        referenceSettings,otherReferenceBinding:{key:'address-and-model',mode:'edits'},openaiReferenceMode:'edits'});
    const profile=validateStyleProfileSnapshot({style:{kind:'default'},connection,draw:{width:832,height:1216}});
    assert.equal(profile.connection.geminiTransport,'generateContent');assert.deepEqual(profile.connection.referenceSettings,referenceSettings);
    assert.equal(profile.connection.otherReferenceBinding,undefined);assert.equal(profile.connection.openaiReferenceMode,undefined);
    const recipe=decodeRecipeFile(encodeRecipeFile(snapshotRecipe('Gemini reference',connection,{width:832,height:1216},null)));
    assert.equal(recipe.config.transport,'generateContent');assert.equal(recipe.config.otherReferenceBinding,undefined);
    assert.equal(recipe.config.openaiReferenceMode,undefined);assert.deepEqual(recipe.config.referenceSettings,referenceSettings);
    const settings={geminiTransport:'generateContent',otherReferenceBinding:connection.otherReferenceBinding,
        styles:[{id:'reference',name:'original only',reference:true,imageId:'image',sendOriginal:false,metadataImageOnly:true}]};
    const backup=parseWorkshopArchive(await (await exportWorkshopArchive(settings,{getStyleImage:async()=>original})).text());
    assert.equal(backup.settings.geminiTransport,'generateContent');assert.equal(backup.settings.otherReferenceBinding,undefined);
    assert.equal(backup.settings.styles[0].sendOriginal,false);assert.equal(backup.settings.styles[0].metadataImageOnly,true);
    assert.deepEqual(Buffer.from(await backup.images[0].blob.arrayBuffer()),png);
    for(const transport of ['chat','unsupported']){
        assert.throws(()=>validateStyleProfileSnapshot({style:{kind:'default'},connection:{...connection,geminiTransport:transport},draw:{width:832,height:1216}}),/Gemini/);
        assert.throws(()=>snapshotRecipe('invalid', {...connection,geminiTransport:transport},{width:832,height:1216},null),/Gemini/);
    }
});

const historyBuild=new Function('state','deps',`
    const {MODELS,knownNaiModel,isGptImageModel,NAI_REFERENCE_DEFAULTS}=deps;
    const detail=state.detail,field=key=>state.fields[key]??={checked:false,value:''};
    const openHistorySource=()=>({index:4,text:'saved reply'}),nativeProtocols=['gemini','grok','qwen','seedream','minimax'],defaults={};
    const naiRefInputs={},syncImageFields=()=>{},setDraw=()=>{},saveDraw=()=>{},go=()=>{},setStatus=()=>{};
    const historyDraftReference=value=>({referenceSettings:structuredClone(value.referenceSettings)});
    const setNaiStyleOptions=()=>{},setDraft=(...args)=>state.loaded=args;
    ${section('    function loadHistory(','    async function removeHistory(')}
    return loadHistory;
`);
test('actual history load restores the generic original-image checkbox for every non-NAI protocol',async()=>{
    const {MODELS,knownNaiModel,isGptImageModel}=await import('../src/api.js');
    for(const protocol of Object.keys(protocols))for(const sendOriginal of [true,false]){
        const state={fields:{sendStyleOriginal:{checked:!sendOriginal}},detail:{imageProtocol:protocol,imageProvider:'other',
            model:protocols[protocol],draw:{},seed:8,plan,requestStyle:{reference:true,imageId:'historical-image'},
            referenceSettings:{sendOriginal},nativeOptions:{transport:'generateContent'}}};
        historyBuild(state,{MODELS,knownNaiModel,isGptImageModel,NAI_REFERENCE_DEFAULTS})();
        assert.equal(state.fields.sendStyleOriginal.checked,sendOriginal,protocol+' checkbox must describe the saved request');
        assert.equal(state.loaded[4].referenceSettings.sendOriginal,sendOriginal,protocol);
        if(protocol==='gemini')assert.equal(state.fields.geminiTransport.value,'generateContent');
    }
});


test('legacy Gemini schemes keep the original Interactions transport rather than inheriting another UI selection',()=>{
    const old={style:{kind:'default'},connection:{imageProtocol:'gemini',imageProvider:'other',imageModel:'gemini-nano-banana-2.1'},draw:{width:832,height:1216,seed:7}};
    assert.equal(validateStyleProfileSnapshot(old).connection.geminiTransport,'interactions');
    assert.equal(validateStyleProfileSnapshot({...old,connection:{...old.connection,geminiTransport:'generateContent'}}).connection.geminiTransport,'generateContent');
});
