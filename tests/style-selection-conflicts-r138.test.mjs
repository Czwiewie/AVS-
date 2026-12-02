import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {makeImageRequest,supportsStyleImage,STYLE_FIELDS,MODELS,endpoint,IMAGE_PATHS} from '../src/api.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';
import {fingerprintReference} from '../src/reference-image.js';
import {DEFAULT_ART_LABEL} from '../src/anime-art.js';
import {REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS} from '../src/style-analysis.js';
import {artistTemplateStatus} from '../src/artist-template.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a,start);return source.slice(a,b);};
const helpers=[
    section('    const savedArtists =','    function syncArtistChoice('),
    section('    function setArtistChoice(','    function showArtistEditor('),
    section('    function drawingStyle(','    function populateStyles('),
    section('    function populateStyles(','    function describeReferenceTransport('),
    section('    function addStyle(','    function saveStyle('),
    section('    const chosenArtStyle =','    async function copyPrompt('),
    section('    function readNaiStyleOptions(','    function setNaiStyleOptions('),
    section('    function setNaiStyleOptions(','    function saveNaiStyleOptions('),
    section('    function referenceSnapshot(','    function guardVibeReference('),
    section('    function applyDraftReference(','    async function illustrate('),
    section('    function readConnections(','    async function chooseVisionPreset('),
    section('    async function prepareArtist(','    async function analyzeArtistEditor('),
    section('    async function styleImage(','    async function listModels('),
    section('    function applyStyleProfile(','    function galleryFilter(')
].join('\n');
const create=new Function('state','deps',`
    const {makeImageRequest,supportsStyleImage,STYLE_FIELDS,MODELS,NAI_REFERENCE_DEFAULTS,fingerprintReference,artistTemplateStatus,endpoint,IMAGE_PATHS,webcrypto,DEFAULT_ART_LABEL,REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS}=deps;
    const settings=()=>state.settings,savedStyles=()=>settings().styles,currentProtocol=()=>state.protocol;
    const activeStyle=()=>savedStyles().find(x=>x.id===settings().selectedStyle),activeRecipeRoute=()=>state.protocol;
    const field=name=>state.fields[name]??={value:'',checked:false,hidden:false,textContent:'',replaceChildren(...items){this.children=items;}},text=name=>String(field(name).value).trim(),checked=name=>field(name).checked;
    const save=()=>state.writes++,uniqueId=()=> 'new-style',styleProfiles=null;
    let applyingProfile=false;
    const syncArtistChoice=()=>{state.displayed=chosenArtStyle();};
    const job=false,embeddedView={render(){}},Option=class {constructor(text,value){this.text=text;this.value=value;}};
    let draftStyle=state.draftStyle,draftReference=state.draftReference;
    const nativeProtocols=['grok','gemini'],defaults={imageProvider:'other',otherBase:'https://images.example/v1',otherModel:'gpt-image-2.6',otherSize:'auto',
        grokBase:'https://grok.example/v1',grokModel:'grok-imagine-image-2.0',grokAspect:'2:3',grokResolution:'1K'};
    for(const [key,value]of Object.entries(defaults))if(!state.fields[key])field(key).value=value;
    const keyKinds=[],archiveScope=()=> 'scope',context=()=>({}),selectedNaiModel=()=>MODELS[0],readNaiReference=()=>({enabled:false}),naiRelayApproved=()=>false,readOpenAIReferenceMode=()=> 'auto';
    const stage=()=>{},disposed=false,dialog={open:true},prepareEmbeddedReference=async()=>{},persistArtistTemplate=()=>{},showArtistEditor=()=>{},go=()=>{};
    const host={crypto:webcrypto},pictures={getStyleImage:async()=>state.original},referenceBlob=async x=>x,describeReferenceTransport=()=>{};
    const naiStyleCache={prepare(){throw Error('NAI processing is not part of this fixture');}};
    const feedback={confirm:async()=>true},setStatus=message=>state.status=message;
    const setDraw=()=>{},saveDraw=()=>{},syncImageFields=()=>{},comfyProfiles=null;
    const action=(name,callback)=>state.actions[name]=callback;
    ${helpers}
    ${section("        action('styleDefault',", "        action('reuse',")}
    return {selectStyle,addStyle,setArtistChoice,readConnections,applyDraftReference,prepareArtist,applyStyleProfile,
        get active(){return selectedDrawingStyle();},get chosen(){return chosenArtStyle();},get artist(){return currentArtist();},
        get copied(){return draftStyle;},remove:()=>state.actions.styleRemove(),restore:()=>state.actions.styleDefault(),
        async requestDraft(){const style=chosenArtStyle(),connection=readConnections();applyDraftReference(connection,style);await prepareArtist(connection,new AbortController().signal,style);
            const image=await styleImage(style,connection,new AbortController().signal);return {connection,style,request:makeImageRequest(connection,state.plan,style,{seed:8},[],image)};}};
`);
const deps={makeImageRequest,supportsStyleImage,STYLE_FIELDS,MODELS,NAI_REFERENCE_DEFAULTS,fingerprintReference,artistTemplateStatus,endpoint,IMAGE_PATHS,webcrypto,DEFAULT_ART_LABEL,REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
function setup(extra={}){
    const reference={id:'ref-a',name:'Uploaded ink',reference:true,imageId:'original-a',line:'cobalt hatching'};
    const artist={id:'artist-a',name:'Saved artist',mode:'raw',positive:'1.25::artist:fixed_sample::, etched violet ink',negative:'blur'};
    const state={protocol:'openai',settings:{styles:[reference],selectedStyle:'ref-a',artistStrings:[artist],artistByProtocol:{openai:'artist-a',grok:'artist-a'},recipeAccents:{}},
        fields:{applyStyle:{checked:true},sendStyleOriginal:{checked:true},sendNaiStyle:{checked:true}},writes:0,renders:0,actions:{},original:new Blob([png],{type:'image/png'}),
        plan:{base:'adult woman at a window',characters:[{positive:'adult woman, black hair, white silk dress'}]},...extra};
    return {state,reference,artist,ui:create(state,deps)};
}

test('explicitly selecting a reference exits the current artist mode but keeps the library and other routes',async()=>{
    const {state,ui}=setup();ui.selectStyle('ref-a');
    assert.equal(ui.artist,undefined);assert.equal(ui.active.reference,true);assert.equal(ui.chosen.id,'ref-a');
    assert.equal(state.settings.artistStrings.length,1);assert.equal(state.settings.artistByProtocol.grok,'artist-a');
    const {request}=await ui.requestDraft();assert.equal(request.styleImage,true);assert.equal(request.body.get('image[]').type,'image/png');
    assert.match(request.prompt,/cobalt hatching/);assert.doesNotMatch(request.prompt,/artist:fixed_sample/);
});

test('uploading or saving a new reference makes that latest explicit selection effective',()=>{
    const {state,ui}=setup();ui.addStyle({name:'new watercolor',reference:true,imageId:'original-new',line:'dry watercolor edge'},false);
    assert.equal(ui.artist,undefined);assert.equal(ui.active.id,'new-style');assert.equal(ui.chosen.imageId,'original-new');
    assert.equal(state.settings.artistByProtocol.grok,'artist-a');
});

test('editing a library reference does not disable a separately active artist',()=>{
    const {state,ui}=setup();ui.addStyle({name:'renamed library reference',reference:true,imageId:'original-a',line:'updated cobalt hatching'},true);
    assert.equal(ui.artist.id,'artist-a');assert.equal(ui.chosen.artist.id,'artist-a');
    assert.equal(state.settings.styles[0].line,'updated cobalt hatching');
});

test('explicit default selection clears only the current route artist and active recipe accent',()=>{
    const {state,ui}=setup();state.settings.recipeAccents.openai={name:'old accent',color:'cobalt'};ui.selectStyle('');
    assert.equal(ui.artist,undefined);assert.equal(ui.chosen??null,null);assert.equal(state.settings.recipeAccents.openai,undefined);
    assert.equal(state.settings.artistByProtocol.grok,'artist-a');assert.equal(state.settings.styles.length,1);
});

test('deleting an inactive reference from the library keeps the effective artist mode',async()=>{
    const {state,ui}=setup();await ui.remove();
    assert.equal(state.settings.styles.length,0);assert.equal(ui.artist.id,'artist-a');assert.equal(ui.chosen.artist.id,'artist-a');
});

test('the explicit restore-default button also exits artist mode without deleting saved sources',async()=>{
    const {state,ui}=setup();await ui.restore();assert.equal(ui.artist,undefined);assert.equal(ui.chosen??null,null);
    assert.equal(state.settings.artistStrings.length,1);assert.equal(state.settings.styles.length,1);
});

test('a saved reference draft does not lose original pixels to another API route recipe accent',async()=>{
    const reference={id:'ref-a',name:'draft reference',reference:true,imageId:'original-a',line:'cobalt hatching'};
    const {state,ui}=setup({protocol:'grok',draftStyle:reference});
    state.settings.artistByProtocol={};state.settings.recipeAccents.grok={name:'old route accent',color:'warm amber'};
    const {style,request}=await ui.requestDraft();assert.equal(style.id,'ref-a');assert.equal(request.styleImage,true);
    assert.equal(request.body.image.url,'data:image/png;base64,'+png.toString('base64'));assert.match(request.prompt,/cobalt hatching/);
    assert.doesNotMatch(request.prompt,/warm amber|artist:fixed_sample/);
});


test('a parameter accent cannot replace the selected reference with the default art source',()=>{
    const {state,ui}=setup();state.settings.artistByProtocol={};
    state.settings.recipeAccents.openai={name:'warm default accent',color:'warm amber',light:'warm edge light'};
    assert.equal(ui.active.id,'ref-a');assert.equal(ui.active.reference,true);assert.equal(ui.chosen.id,'ref-a');
});

test('applying a reference profile with optional color accents cannot silently turn it into default art',()=>{
    const {ui}=setup();
    ui.applyStyleProfile({style:{kind:'reference',id:'ref-a'},connection:{imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2.6'},
        draw:{width:832,height:1216,seed:8},accent:{name:'warm optional light',color:'amber'}});
    assert.equal(ui.active.id,'ref-a');assert.equal(ui.active.reference,true);assert.equal(ui.chosen.id,'ref-a');
});

test('editing an inactive library reference preserves a loaded historical artist snapshot',()=>{
    const historical={name:'history artist',artist:{id:'historic-only',name:'history artist',mode:'raw',positive:'artist:historical_fixed, blue etched strokes'}};
    const {state,ui}=setup({draftStyle:historical,draftReference:{history:true}});
    assert.equal(ui.chosen.artist.id,'historic-only');
    ui.addStyle({name:'renamed inactive reference',reference:true,imageId:'original-a',line:'updated cobalt hatching'},true);
    assert.equal(state.settings.styles[0].name,'renamed inactive reference');
    assert.equal(ui.chosen.artist.id,'historic-only');assert.equal(ui.artist.id,'artist-a');
});


test('inactive reference edits keep historical reference switches and strengths while showing the edited library text',()=>{
    const historical={id:'historic-reference',name:'saved historical reference',reference:true,imageId:'historic-pixels',line:'historical hatch strokes',sendOriginal:true};
    const referenceSettings={sendOriginal:false,naiStyleReference:{strength45:0.85,fidelity45:0.8,strength5:2.9,fit:'cover'}};
    const {state,ui}=setup({draftStyle:historical,draftReference:{history:true,referenceSettings}});
    ui.addStyle({name:'new library reference name',reference:true,imageId:'original-a',line:'updated library strokes',sendOriginal:true},true);
    assert.equal(ui.chosen.id,'historic-reference');assert.equal(ui.chosen.line,'historical hatch strokes');
    assert.equal(state.fields.sendStyleOriginal.checked,false);assert.equal(state.fields.sendNaiStyle.checked,false);
    assert.equal(Number(state.fields.naiStyleStrength5.value),2.9);assert.equal(state.fields.naiStyleFit.value,'cover');
    assert.equal(state.fields.styleName.value,'new library reference name');assert.equal(state.fields['style-line'].value,'updated library strokes');
});
