import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {makeImageRequest,generate,generatedImageInfo,planScene,planPoster,supportsStyleImage,STYLE_FIELDS,MODELS,knownNaiModel} from '../src/api.js';
import {posterCharacter,posterOptions} from '../src/poster.js';
import {archiveScope} from '../src/identity.js';
import {fingerprintReference} from '../src/reference-image.js';
import {NATIVE_IMAGE_PROVIDERS,geminiImageTransport} from '../src/image-providers.js';
import {workshopPanel} from '../src/panel.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';
import {assertNaiVibeCompatible} from '../src/nai-vibe.js';
import {createNaiStyleCache} from '../src/nai-style-cache.js';
import {comicPanelOptions} from '../src/comics.js';

// Execute the actual orchestration functions with in-memory UI/storage and simulated APIs.
const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>{
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert(a>=0 && b>=0);return source.slice(a,b);
};
const functions=[
    section('    function floorLabel(','    const pictureSourceLabel'),
    section('    function styleSourceLabel(','    function saveEmbeddedStyle('),
    section('    function readNaiStyleOptions(','    function setNaiStyleOptions('),
    section('    async function compile(source,','    async function drawingLooks('),
    section('    async function createDraft(','    function redrawConnection('),
    section('    async function styleImage(','    async function listModels('),
    section('    async function comicGenerationOptions(','    async function scanComicPageArt('),
    section('    async function generationDetails(','    function action(key, fn)'),
    section('    function openImageInsertion(','    function openHistorySource(')
].join('\n');
const build=new Function('state','deps',`
    const {makeImageRequest,generate,generatedImageInfo,planScene,planPoster,supportsStyleImage,posterCharacter,posterOptions,
        archiveScope,NATIVE_IMAGE_PROVIDERS,geminiImageTransport,fingerprintReference,STYLE_FIELDS,MODELS,knownNaiModel,NAI_REFERENCE_DEFAULTS,assertNaiVibeCompatible,createNaiStyleCache,comicPanelOptions}=deps;
    const fandomCardKey=()=> 'test-card',vibeView=null,vibeStore=null,applyNaiVibes=request=>request;
    const context=()=>state.ctx, selectedDrawingStyle=()=>state.applyStyle===false?null:state.style, chosenArtStyle=()=>state.oldDraftStyle??state.style;
    const selectedFloor=()=>state.source, sceneSelection=()=>state.source;
    const isSelectedFloor=()=>state.current, isSelected=()=>state.current, matches=()=>state.current;
    const readConnections=()=>({...state.connection,artistString:state.style?.artist});
    const redrawConnection=readConnections, readDraw=()=>({count:1,seed:7,width:832,height:1216});
    const validateImageConnection=()=>{}, saveDraw=()=>{}, stage=()=>{}, go=()=>{}, modelLabel=x=>x;
    const checked=k=>k==='applyStyle'?state.applyStyle!==false:true, text=k=>k==='posterPerson'?'woman-1':'';
    const prepareArtist=async(connection,signal,style)=>{state.prepared.push(style);signal.throwIfAborted();};
    const drawingLooks=async()=>[], recoverPhase=(_signal,{attempt})=>attempt();
    const setDraft=(plan,_source,apply)=>{state.draft=plan;state.draftAppliesStyle=apply;state.oldDraftStyle=undefined;},getDraft=()=>state.draft;
    const fandomSetup=()=>({}), configuredFandomWorks=()=>({works:[]}), scopeFandom=plan=>plan;
    const adaptedDrawingCard=()=>false, readDrawingCanon=async()=>({}), identityImages=async()=>[];
    const readPosterArchive=async()=>state.archive;
    const describeReferenceTransport=()=>{},referenceBlob=async x=>x,host={crypto:globalThis.crypto};
    const pictures={getStyleImage:async()=>state.png,add:async row=>{state.saved.push(row);}};
    const naiStyleCache=createNaiStyleCache({readImage:()=>state.png,prepare:async()=>{state.processed=(state.processed||0)+1;return btoa('prepared-Nai-style-pixels');},crypto:globalThis.crypto});
    const URL=globalThis.URL, Image=class{naturalWidth=832;naturalHeight=1216;async decode(){}};
    const temporaryPictures=new Map(), uniqueId=()=> 'test-'+(++state.serial);
    const field=()=>({hidden:false,scrollIntoView(){}}), dialog={open:true};
    const notify=message=>state.notices.push(message),setStatus=notify,paintPreview=row=>state.preview=row,paintPoster=()=>{};
    const originalHistorySource=row=>row.source===state.source.key?state.source:undefined;
    const chatArt={open:image=>state.insertions.push(image)};
    const disposed=false,activePage='draw';let refreshVersion=0,rows=[],posterPreview,draftAnchor,draftStyle,draftReference;
    ${functions}
    return {illustrate,drawPoster,drawComicPanel,openImageInsertion,createDraft,comicGenerationOptions};
`);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const deps={makeImageRequest,generate,generatedImageInfo,planScene,planPoster,supportsStyleImage,posterCharacter,posterOptions,archiveScope,NATIVE_IMAGE_PROVIDERS,geminiImageTransport,fingerprintReference,STYLE_FIELDS,MODELS,knownNaiModel,NAI_REFERENCE_DEFAULTS,assertNaiVibeCompatible,createNaiStyleCache,comicPanelOptions};
const styles={default:null,reference:{name:'uploaded watercolor',reference:true,imageId:'ref-1',line:'fine tinted lines',rendering:'soft watercolor shading'},
    artist:{name:'locked style',artist:{name:'locked style',mode:'raw',positive:'artist:fixture_master, blue ink wash',negative:'rough shading'}}};
function fixture(style) {
    const message={mes:'月婵站在窗边，银色耳饰轻轻晃动。',name:'AI'};
    const state={style,oldDraftStyle:{name:'stale reference',reference:true,imageId:'deleted-old-image'},serial:0,current:true,
        prepared:[],saved:[],notices:[],insertions:[],ctx:{chatId:'test-chat',characterId:1,chat:[{mes:'其它楼层'},message]},
        source:{key:'reply-1',index:1,text:message.mes,visualText:message.mes,latest:true},
        connection:{imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2',imageBase:'https://images.test/v1',imageKey:'image-test',
            visionBase:'https://planner.test/v1',visionModel:'fixture',visionKey:'planner-test'},
        png:new Blob([png],{type:'image/png'}),archive:{characters:[{character_id:'woman-1',name:'月婵'}],
            selected:{character_id:'woman-1',name:'月婵',identity:{sex:'female'},visual59:{groups:{beauty:{'发色':{fact:'乌黑长发'}}}}}}};
    return {state,ui:build(state,deps)};
}
function apiFixture(state,calls) {
    return async (url,options)=>{
        const body=options.body instanceof FormData?options.body:JSON.parse(options.body);
        calls.push({url,body});
        if (url.includes('planner.test')) {
            const poster=body.messages[0].content.includes('standalone full-body character poster');
            const result=poster?{appearance:'long black hair, silver eyes',outfit:'white silk robe, silver earrings'}:
                {sourceQuote:state.source.visualText,base:'quiet room by an open window',characters:[{id:'p1',positive:'woman with black hair',outfit:'white silk robe, silver earrings'}]};
            return Response.json({choices:[{message:{content:JSON.stringify(result)}}]});
        }
        return Response.json({data:[{b64_json:png.toString('base64'),
            ...(state.connection.imageProtocol==='minimax'?{revised_prompt:'MiniMax service result for this scene',size:'1664x2496'}:{})}]});
    };
}

for(const imageModel of MODELS)for(const mode of ['illustration','poster','comic']){
    test(`NAI original-style ${imageModel} / ${mode}: actual orchestration attaches pixels and saves actual reference settings`,async t=>{
        const {state,ui}=fixture(styles.reference),calls=[];
        state.connection={...state.connection,imageProtocol:'nai',imageProvider:'official',imageModel,naiModel:imageModel,
            referenceSettings:{sendOriginal:true,naiStyleReference:{strength45:0.7,fidelity45:0.8,strength5:2.4,fit:'contain'}}};
        const ordinary=apiFixture(state,calls);
        t.mock.method(globalThis,'fetch',async(url,options)=>{
            if(String(url).includes('planner.test'))return ordinary(url,options);
            const body=JSON.parse(options.body);calls.push({url,body});
            assert.match(String(url),/generate-image-stream$/);
            assert.equal(body.parameters.director_reference_descriptions.at(-1).caption.base_caption,'style');
            assert.equal(body.parameters.director_reference_images.at(-1),btoa('prepared-Nai-style-pixels'));
            assert.equal(body.parameters.director_reference_strength_values.at(-1),imageModel===MODELS[0]?0.7:2.4);
            assert.doesNotMatch(body.input,/azur lane/i);
            return new Response('event: final\ndata: '+JSON.stringify({image:'data:image/png;base64,'+png.toString('base64')})+'\n\n',
                {headers:{'Content-Type':'text/event-stream'}});
        });
        const signal=new AbortController().signal;
        if(mode==='illustration')await ui.illustrate(signal,false,state.source);
        else if(mode==='poster')await ui.drawPoster(signal);
        else {
            const result=await ui.drawComicPanel({letters:[],scene:{base:'one woman at window',characters:[{positive:'adult woman with black hair'}]}},
                [0,0,1,1],0,await ui.comicGenerationOptions(null,signal,state.source),signal,{});
            state.saved.push(result.generation);
        }
        assert.equal(state.saved.length,1);
        const row=state.saved[0];assert.equal(row.referenceSettings.sendOriginal,true);
        assert.equal(row.referenceSettings.naiStyleReference.fit,'contain');
        assert.equal(row.referenceUsage.method,'nai-precise');assert.equal(row.referenceUsage.style,true);
        assert.equal(row.referenceUsage.sourceHash,row.referenceImageHash);assert.equal(row.referenceImageHash.length,64);
        assert.equal(state.processed,1);assert.equal(state.insertions.length,0);
    });
}
for (const [name,style] of Object.entries(styles)) for (const mode of ['illustration','poster','comic']) {
    test(`actual ${mode} orchestration saves ${name} style and waits for an explicit insertion action`,async()=>{
        const {state,ui}=fixture(style),calls=[],old=globalThis.fetch;
        globalThis.fetch=apiFixture(state,calls);
        try {
            const signal=new AbortController().signal;
            if (mode==='illustration') await ui.illustrate(signal,{source:state.source});
            else if (mode==='poster') await ui.drawPoster(signal);
            else {
                const result=await ui.drawComicPanel({letters:[],scene:{base:'quiet room',characters:[],negative:''}}, {},0,
                    {connection:state.connection,draw:{count:1,seed:7},style,scope:archiveScope(state.ctx),fandomWorks:[],source:state.source},signal,{prepared:null,original:{},task:undefined});
                state.saved.push({...result.generation,blob:result.blob});
            }
            assert.equal(state.saved.length,1);
            const row=state.saved[0];
            assert.equal(row.requestStyle?.name,style?.name);
            assert.equal(row.blob.type,'image/png');
            assert.deepEqual(Buffer.from(await row.blob.arrayBuffer()),png);
            assert.equal(state.insertions.length,0,'generating must not write to the chat');
            const image=calls.at(-1),prompt=image.body instanceof FormData?image.body.get('prompt'):image.body.prompt;
            if (name==='default') assert.match(prompt,/Azur Lane/i);
            else if (name==='artist') {assert.match(prompt,/artist:fixture_master/);assert.doesNotMatch(prompt,/Azur Lane/i);}
            else {assert.match(prompt,/fine tinted lines/);assert.doesNotMatch(prompt,/Azur Lane/i);assert(image.body instanceof FormData);}
            if (mode!=='comic') {
                assert(state.prepared.every(value=>value===style),'new jobs must ignore an old loaded draft style');
                ui.openImageInsertion(row);
                assert.equal(state.insertions.length,1);
                assert.strictEqual(await state.insertions[0].load(),row.blob);
                assert.equal(state.insertions[0].floor,mode==='poster'?undefined:1);
            }
        } finally {globalThis.fetch=old;}
    });
}
for (const [name,style] of Object.entries(styles)) for (const mode of ['illustration','poster','comic']) {
    test(`actual MiniMax ${mode} orchestration preserves ${name} style, service metadata and explicit insertion`,async t=>{
        const {state,ui}=fixture(style),calls=[];
        Object.assign(state.connection,{imageProtocol:'minimax',imageModel:'MiniMax-H3-Image',imageBase:'https://images.test/v1',
            minimaxAspect:'2:3',minimaxResolution:'2K',minimaxWatermark:'default'});
        t.mock.method(globalThis,'fetch',apiFixture(state,calls));
        const signal=new AbortController().signal;
        if (mode==='illustration') await ui.illustrate(signal,{source:state.source});
        else if (mode==='poster') await ui.drawPoster(signal);
        else {
            const result=await ui.drawComicPanel({letters:[],scene:{base:'quiet room',characters:[],negative:''}}, {},0,
                {connection:state.connection,draw:{count:1,seed:7},style,scope:archiveScope(state.ctx),fandomWorks:[],source:state.source},signal,
                {prepared:null,original:{},task:undefined});
            state.saved.push({...result.generation,blob:result.blob});
        }
        assert.equal(state.saved.length,1);
        const row=state.saved[0],image=calls.at(-1),withImage=name==='reference';
        assert.equal(row.imageProtocol,'minimax');assert.equal(row.model,'MiniMax-H3-Image');
        assert.equal(row.requestStyle?.name,style?.name);assert.equal(row.artistString?.name,style?.artist?.name);
        assert.equal(row.servicePrompt,'MiniMax service result for this scene');assert.equal(row.serviceSize,'1664x2496');
        assert.equal(row.nativeOptions.promptEnhancement,withImage?'required':'disabled');
        assert.equal(row.nativeOptions.resolution,'2K');assert.equal(row.nativeOptions.watermark,'default');
        assert.equal(row.blob.type,'image/png');assert.deepEqual(Buffer.from(await row.blob.arrayBuffer()),png);
        assert.equal(new URL(image.url).pathname,withImage?'/v1/images/edits':'/v1/images/generations');
        assert.equal(!!image.body.images?.length,withImage);
        if (withImage) {
            assert.equal(row.referenceSettings.sendOriginal,true);assert.match(image.body.prompt,/fine tinted lines/);
            assert.equal(image.body.disable_prompt_enhanced,undefined);
        } else {
            assert.equal(image.body.disable_prompt_enhanced,true);
            assert.match(image.body.prompt,name==='artist'?/artist:fixture_master/:/Azur Lane/);
        }
        if (name!=='default') assert.doesNotMatch(image.body.prompt,/Azur Lane/i);
        assert.equal(row.plan.base,image.body.prompt,'history retains the original request separately from the service revision');
        assert.equal(state.insertions.length,0,'generating must not open insertion or alter the story');
        ui.openImageInsertion(row);
        assert.equal(state.insertions.length,1,'only an explicit action opens the insertion confirmation flow');
        assert.strictEqual(await state.insertions[0].load(),row.blob);
    });
}
test('all new result views expose explicit insertion and comics expose their own AI-floor selector',()=>{
    const html=workshopPanel({});
    for (const field of ['insertPreviewArt','insertPosterArt','comicInsert','comicFloor']) assert.match(html,new RegExp('data-field="'+field+'"'));
});
test('extracting a new draft respects the disabled reference-style checkbox',async()=>{
    const {state,ui}=fixture(styles.reference),calls=[],old=globalThis.fetch;
    state.applyStyle=false;
    globalThis.fetch=apiFixture(state,calls);
    try {
        await ui.createDraft(new AbortController().signal,state.source);
        assert.equal(state.draftAppliesStyle,false);
        assert.deepEqual(state.prepared,[null]);
        assert.equal(calls.length,1);
        assert.match(calls[0].body.messages[0].content,/contemporary Azur Lane/);
    } finally {globalThis.fetch=old;}
});

// Fixed service replies exercise the real studio compilation/storage path.
// They do not measure an external model's image understanding or art fidelity.
const r137OriginalRoutes=[
    {name:'GPT',imageProtocol:'openai',imageModel:'gpt-image-2',path:'/v1/images/edits',method:'openai-multipart'},
    {name:'Gemini Interactions',imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1',geminiTransport:'interactions',base:'https://images.test/v1beta',path:'/v1beta/interactions',method:'gemini-image-input'},
    {name:'Gemini generateContent',imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1',geminiTransport:'generateContent',base:'https://images.test/v1beta',path:'/v1beta/models/gemini-nano-banana-2.1:generateContent',method:'gemini-image-input'},
    {name:'Grok',imageProtocol:'grok',imageModel:'grok-imagine-image-2.0',path:'/v1/images/edits',method:'grok-image-input'},
    {name:'Qwen native',imageProtocol:'qwen',imageModel:'qwen-image-3.0-pro',base:'https://images.test',path:'/api/v1/services/aigc/multimodal-generation/generation',method:'qwen-image-input'},
    {name:'Seedream',imageProtocol:'seedream',imageModel:'dola-seedream-5-5-261028',base:'https://images.test/api/v3',path:'/api/v3/images/generations',method:'seedream-image-input'},
    {name:'MiniMax H3',imageProtocol:'minimax',imageModel:'MiniMax-H3-Image',path:'/v1/images/edits',method:'minimax-image-input'}
];
for(const route of r137OriginalRoutes)for(const mode of ['illustration','poster','comic']){
    test(`R1.3.7 original pixels / ${route.name} / ${mode}: studio sends the saved original and records its use`,async t=>{
        const {state,ui}=fixture(styles.reference),calls=[],imageCalls=[];
        Object.assign(state.connection,route,{imageProvider:'other',imageBase:route.base ?? 'https://images.test/v1',referenceSettings:{sendOriginal:true},
            geminiAspect:'2:3',geminiResolution:'2K',grokAspect:'2:3',grokResolution:'2K',grokQuality:'auto',
            qwenAspect:'2:3',qwenResolution:'2K',seedreamAspect:'2:3',seedreamResolution:'2K',seedreamWatermark:'default',
            minimaxAspect:'2:3',minimaxResolution:'2K',minimaxWatermark:'default'});
        const planner=apiFixture(state,calls);
        t.mock.method(globalThis,'fetch',async(url,options)=>{
            if(String(url).includes('planner.test'))return planner(url,options);
            const body=options.body instanceof FormData?options.body:JSON.parse(options.body);
            imageCalls.push({url,body});
            assert.equal(new URL(url).pathname,route.path);
            let sent;
            if(route.imageProtocol==='openai'){
                assert(body instanceof FormData);const files=body.getAll('image[]');
                assert.equal(files.length,1);assert.equal(files[0].name,'style.png');assert.equal(files[0].type,'image/png');
                assert.deepEqual(Buffer.from(await files[0].arrayBuffer()),png);
                sent=body.get('prompt');
            }else{
                let images;
                if(route.imageProtocol==='gemini' && route.geminiTransport==='generateContent'){
                    const parts=body.contents[0].parts;images=parts.filter(part=>part.inlineData).map(part=>({type:part.inlineData.mimeType,data:part.inlineData.data}));
                    sent=parts[0].text;assert.equal(body.input,undefined);assert.equal(body.response_format,undefined);
                }else if(route.imageProtocol==='gemini'){
                    images=body.input.filter(part=>part.type==='image').map(part=>({type:part.mime_type,data:part.data}));sent=body.input[0].text;
                    assert.equal(body.contents,undefined);
                }else{
                    const uris=route.imageProtocol==='qwen'?body.input.messages[0].content.filter(part=>part.image).map(part=>part.image):
                        route.imageProtocol==='seedream'?(Array.isArray(body.image)?body.image:[body.image]):
                        route.imageProtocol==='minimax'?body.images.map(part=>part.image_url):
                        (body.images ?? [body.image]).map(part=>part.url);
                    images=uris.map(uri=>{const match=/^data:(image\/[^;]+);base64,(.+)$/.exec(uri);assert(match);return {type:match[1],data:match[2]};});
                    sent=route.imageProtocol==='qwen'?body.input.messages[0].content.find(part=>part.text).text:body.prompt;
                }
                assert.equal(images.length,1);assert.equal(images[0].type,'image/png');assert.equal(images[0].data,png.toString('base64'));
                assert.deepEqual(Buffer.from(images[0].data,'base64'),png);
            }
            assert.match(sent,/fine tinted lines/);assert.doesNotMatch(sent,/azur lane/i);
            assert.match(sent,/style image is the visual authority/);
            if(route.imageProtocol==='gemini'){
                return Response.json(route.geminiTransport==='generateContent'?{candidates:[{finishReason:'STOP',content:{parts:[
                    {thought:true,inlineData:{mimeType:'image/png',data:Buffer.from('nonfinal thought fixture').toString('base64')}},
                    {inlineData:{mimeType:'image/png',data:png.toString('base64')}}
                ]}}]}:{status:'completed',steps:[{type:'model_output',content:[{type:'image',data:png.toString('base64')}]}]});
            }
            if(route.imageProtocol==='qwen')return Response.json({output:{choices:[{message:{content:[{image:'data:image/png;base64,'+png.toString('base64')}]}}]}});
            return Response.json({data:[{b64_json:png.toString('base64'),...(route.imageProtocol==='minimax'?{revised_prompt:'fixed H3 response fixture',size:'1664x2496'}:{})}]});
        });
        const signal=new AbortController().signal;
        if(mode==='illustration')await ui.illustrate(signal,{source:state.source});
        else if(mode==='poster')await ui.drawPoster(signal);
        else{
            const options=await ui.comicGenerationOptions(null,signal,state.source);
            const result=await ui.drawComicPanel({letters:[],scene:{base:'adult woman at a quiet window',characters:[{positive:'long black hair',outfit:'white silk robe'}]}},
                [0,0,1,1],0,options,signal,{});
            state.saved.push({...result.generation,blob:result.blob});
        }
        assert.equal(imageCalls.length,1,'one intentional generation must submit once');assert.equal(state.saved.length,1);
        const row=state.saved[0];
        assert.equal(row.imageProtocol,route.imageProtocol);assert.equal(row.model,route.imageModel);
        assert.equal(row.requestStyle.imageId,styles.reference.imageId);assert.equal(row.referenceSettings.sendOriginal,true);
        assert.equal(row.referenceUsage.style,true);assert.equal(row.referenceUsage.characters,0);assert.equal(row.referenceUsage.method,route.method);
        const digest=await globalThis.crypto.subtle.digest('SHA-256',png);
        const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
        assert.equal(row.referenceImageHash,hash,'history must identify the original bytes actually sent');
        if(route.imageProtocol==='gemini'){
            assert.equal(row.nativeOptions.transport,route.geminiTransport);
            assert.equal(row.referenceUsage.transport,route.geminiTransport);
        }
        assert.deepEqual(Buffer.from(await row.blob.arrayBuffer()),png);
        assert.equal(state.insertions.length,0,'saved output waits for the user to choose insertion');
    });
}
