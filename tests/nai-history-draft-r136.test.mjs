import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {MODELS,knownNaiModel} from '../src/api.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
function section(start,end) {
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert(a>=0 && b>a,start);return source.slice(a,b);
}
const functions=[
    section('    function setDraft(','    function getDraft('),
    section('    function loadHistory(','    async function removeHistory('),
    section('    function readNaiStyleOptions(','    function referenceSnapshot('),
    section('    function historyDraftReference(','    async function illustrate('),
    section('    function selectStyle(','    function populateStyles('),
    section('    const chosenArtStyle =','    const selectedDrawingStyle ='),
    section('    function activeArtistStyle(','    function showArtistEditor('),
    section('    function describeReferenceTransport(','    function naiRelayBase('),
    section('    function guardVibeReference(','    function styleSourceLabel(')
].join('\n');
const create=new Function('state','deps',`
    const {MODELS,knownNaiModel,NAI_REFERENCE_DEFAULTS}=deps;
    let draftStyle,draftReference,draftAnchor,draftUserDirected=false;
    const field=key=>state.fields[key]??={value:'',checked:false,textContent:'',hidden:false,replaceChildren(...options){this.options=options;},setAttribute(){}};
    const text=key=>String(field(key).value??''),checked=key=>field(key).checked===true;
    const settings=()=>state.settings,savedStyles=()=>state.settings.styles,activeStyle=()=>state.activeStyle;
    const savedArtists=()=>settings().artistStrings,findArtist=id=>savedArtists().find(row=>row.id===id),currentProtocol=()=>'nai';
    const currentArtist=()=>findArtist(settings().artistByProtocol?.nai),drawingStyle=()=>state.activeStyle,selectedNaiModel=()=>MODELS[0];
    const DEFAULT_ART_LABEL='默认画风',artistSourceFor=()=>({href:'https://example.org',name:'artist library'}),artistTemplateStatus=()=>'ready';
    class Option{constructor(text,value){this.text=text;this.value=value;}}
    const save=()=>{},vibeView=null;
    const showShot=()=>{},addRole=()=>{},floorLabel=index=>'第'+index+'楼';
    const readConnections=()=>structuredClone(state.connection??{imageProtocol:'nai',artistString:currentArtist(),referenceSettings:{sendOriginal:false}});
    const supportsStyleImage=()=>true,styleSourceLabel=()=>'看图提取的画风描述',getDraft=()=>state.record.plan;
    const assertNaiVibeCompatible=connection=>{state.vibeCheck=connection;if(connection.naiPreciseReferenceActive)throw Error('Vibe/reference conflict');};
    const detail=state.record,openHistorySource=()=>state.source,nativeProtocols=[],defaults={},isGptImageModel=()=>false;
    const naiRefInputs={strength45:'naiStrength45',fidelity45:'naiFidelity45',strength5:'naiStrength5'};
    const setDraw=()=>{},saveDraw=()=>{},syncImageFields=()=>{},go=()=>{},setStatus=value=>state.status=value;
    const clearRecipeStyle=()=>{},populateStyles=()=>{},applyingProfile=false,styleProfiles=null;
    ${functions}
    return {loadHistory,setDraft,saveNaiStyleOptions,selectStyle,setArtistChoice,historyDraftReference,syncArtistChoice,
        apply:connection=>applyDraftReference(connection,chosenArtStyle()),
        applyFor:(connection,style)=>applyDraftReference(connection,style),
        describe:()=>describeReferenceTransport(chosenArtStyle()),guard:guardVibeReference,
        get chosen(){return chosenArtStyle();},
        get style(){return draftStyle;},get reference(){return draftReference;}};
`);
const deps={MODELS,knownNaiModel,NAI_REFERENCE_DEFAULTS};
const originalSettings={sendOriginal:true,naiStyleReference:{strength45:0.8,fidelity45:0.75,strength5:2.1,fit:'cover'}};
function setup({referenceSettings=originalSettings,styleReferenceMode,hash='original-sha',style={id:'history-style',name:'History style',reference:true,imageId:'history-image',line:'fine contours'}}={}) {
    const menuStyle={id:'menu-style',name:'Unrelated menu style',reference:true,imageId:'menu-image',naiStyleReference:{enabled:false,strength45:0.2}};
    const record={imageProtocol:'nai',imageProvider:'official',model:MODELS[0],naiModel:MODELS[0],draw:{seed:11},seed:11,
        plan:{base:'one woman with a cup',characters:[],negative:''},requestStyle:structuredClone(style),
        ...(referenceSettings?{referenceSettings:structuredClone(referenceSettings)}:{}),
        ...(styleReferenceMode?{styleReferenceMode}:{}),...(hash?{referenceImageHash:hash}:{})};
    const state={record,activeStyle:menuStyle,source:{index:4,text:'source'},fields:{},settings:{styles:[structuredClone(menuStyle)],artistStrings:[],sendNaiStyle:false}};
    return {state,ui:create(state,deps)};
}
function unrelatedConnection(){return {referenceSettings:{sendOriginal:false,naiStyleReference:{strength45:0.2,fit:'contain'}},referenceImageHash:'wrong-menu-hash'};}
function menuArtist(state,id='menu-artist'){
    const artist={id,name:'Current artist',positive:'artist:current',mode:'raw'};
    state.settings.artistStrings.push(artist);state.settings.artistByProtocol={nai:id};return artist;
}

test('loading history then editing preserves original image choice, fit, strength and hash despite a different menu selection',()=>{
    const {state,ui}=setup();ui.loadHistory();const connection=unrelatedConnection();ui.apply(connection);
    assert.deepEqual(connection.referenceSettings,originalSettings);assert.equal(connection.referenceImageHash,'original-sha');
    assert.equal(state.fields.sendNaiStyle.checked,true);assert.equal(state.fields.naiStyleFit.value,'cover');
    assert.equal(state.fields.naiStyleStrength45.value,0.8);assert.equal(state.fields.naiStyleFidelity45.value,0.75);
    assert.notEqual(ui.style,state.record.requestStyle,'editable draft owns a copy of the old style');
    assert.notEqual(ui.reference.referenceSettings,state.record.referenceSettings);
});

test('a historical text-only reference remains text-only even if current controls were enabled',()=>{
    const {state,ui}=setup({referenceSettings:{sendOriginal:false,naiStyleReference:{strength45:0.7,fit:'contain'}}});
    state.fields.sendNaiStyle={checked:true};ui.loadHistory();const connection=unrelatedConnection();connection.referenceSettings.sendOriginal=true;
    ui.apply(connection);assert.equal(connection.referenceSettings.sendOriginal,false);assert.equal(state.fields.sendNaiStyle.checked,false);
});

test('explicit reference-control edits update only the loaded draft and keep original-image integrity checks',()=>{
    const {state,ui}=setup();ui.loadHistory();const before=structuredClone(state.record),menuBefore=structuredClone(state.settings.styles);
    state.fields.sendNaiStyle.checked=false;state.fields.naiStyleStrength45.value='0.65';state.fields.naiStyleFit.value='contain';ui.saveNaiStyleOptions();
    const off=unrelatedConnection();ui.apply(off);
    assert.equal(off.referenceSettings.sendOriginal,false);assert.equal(off.referenceSettings.naiStyleReference.strength45,'0.65');
    assert.equal(off.referenceSettings.naiStyleReference.fit,'contain');assert.equal(off.referenceImageHash,'original-sha');
    state.fields.sendNaiStyle.checked=true;ui.saveNaiStyleOptions();const on=unrelatedConnection();ui.apply(on);
    assert.equal(on.referenceSettings.sendOriginal,true);assert.equal(on.referenceImageHash,'original-sha');
    assert.deepEqual(state.record,before,'controls do not rewrite the previous generation record');
    assert.deepEqual(state.settings.styles,menuBefore,'a different style in the menu must not receive the draft edits');
});

test('freshly extracted or cleared drafts discard the old reference snapshot and image hash',()=>{
    const {ui}=setup();ui.loadHistory();ui.setDraft({base:'new reply',characters:[]},{index:5},true);
    assert.equal(ui.reference,undefined);assert.equal(ui.style,undefined);
    const connection=unrelatedConnection(),before=structuredClone(connection);ui.apply(connection);assert.deepEqual(connection,before);
});

test('selecting another style discards historical draft settings before subsequent drawing',()=>{
    const {state,ui}=setup();ui.loadHistory();ui.selectStyle('menu-style');
    assert.equal(ui.reference,undefined);assert.equal(ui.style,undefined);assert.equal(state.settings.selectedStyle,'menu-style');
    const connection=unrelatedConnection(),before=structuredClone(connection);ui.apply(connection);assert.deepEqual(connection,before);
});

test('legacy history mode restores an explicit image/text choice without borrowing new hashes',()=>{
    for(const [mode,enabled]of [['原图＋看图提取的画风描述',true],['看图提取的画风描述',false]]){
        const {ui}=setup({referenceSettings:null,styleReferenceMode:mode,hash:null});ui.loadHistory();
        const connection=unrelatedConnection();ui.apply(connection);
        assert.equal(connection.referenceSettings.sendOriginal,enabled);assert.equal(connection.referenceImageHash,undefined);
    }
    const {ui}=setup({referenceSettings:null,hash:null});assert.equal(ui.historyDraftReference({}),undefined);
});

test('history state cannot override an explicitly chosen different or artist style',()=>{
    const {ui}=setup();ui.loadHistory();
    for(const style of [{reference:true,imageId:'different'},{artist:{positive:'artist:fixed'}}]){
        const connection=unrelatedConnection(),before=structuredClone(connection);ui.applyFor(connection,style);assert.deepEqual(connection,before);
    }
});

test('manual reference edits on a nonhistorical copied draft create an independent request snapshot',()=>{
    const {state,ui}=setup();const style=state.record.requestStyle;
    ui.setDraft(state.record.plan,state.source,true,style);state.fields.sendNaiStyle={checked:true};
    state.fields.naiStyleFit={value:'balanced'};state.fields.naiStyleStrength5={value:'1.8'};ui.saveNaiStyleOptions();
    const connection=unrelatedConnection();ui.apply(connection);
    assert.equal(connection.referenceSettings.sendOriginal,true);assert.equal(connection.referenceSettings.naiStyleReference.fit,'balanced');
    assert.equal(connection.referenceSettings.naiStyleReference.strength5,'1.8');assert.equal(connection.referenceImageHash,undefined);
    assert.equal(style.naiStyleReference,undefined,'the source style snapshot stays unchanged');
});

test('legacy records without reference settings use their saved style choice or visibly disclose current-control inference',()=>{
    const style={reference:true,imageId:'legacy-image',naiStyleReference:{enabled:true,strength45:0.85,fit:'cover'}};
    const saved=setup({referenceSettings:null,hash:null,style});saved.ui.loadHistory();
    const connection=unrelatedConnection();saved.ui.apply(connection);
    assert.equal(connection.referenceSettings.sendOriginal,true);assert.equal(connection.referenceSettings.naiStyleReference.strength45,0.85);
    assert.equal(connection.referenceSettings.naiStyleReference.fit,'cover');assert.match(saved.state.status,/未完整记录原图设置/);
    const missing=setup({referenceSettings:null,hash:null});missing.state.fields.sendNaiStyle={checked:true};missing.ui.loadHistory();
    const current=unrelatedConnection();missing.ui.apply(current);assert.equal(current.referenceSettings.sendOriginal,true);
    assert.match(missing.state.status,/沿用当前画风控件/);
    const hashed=setup({referenceSettings:null,hash:'known-history-hash'});hashed.ui.loadHistory();
    const hashConnection=unrelatedConnection();hashed.ui.apply(hashConnection);
    assert.equal(hashConnection.referenceSettings.sendOriginal,true,'a recorded sent-image fingerprint proves original-image mode');
    assert.equal(hashConnection.referenceImageHash,'known-history-hash');
});

test('edited generation applies draft reference state before preparing the art direction',()=>{
    const illustration=section('    async function illustrate(','    async function prepareImageRequest(');
    const override=illustration.indexOf('applyDraftReference(connection,selectedStyle)');
    assert(override>=0);assert(override<illustration.indexOf('await prepareArtist('));
    assert.match(illustration,/if \(useDraft && !previous && !recipeComparison\) applyDraftReference/);
});

test('historical reference style wins over a different active artist, including visible reference controls',()=>{
    const {state,ui}=setup(),artist=menuArtist(state);ui.loadHistory();
    assert.equal(ui.chosen.imageId,'history-image');assert.equal(ui.chosen.artist,undefined);
    const connection={...unrelatedConnection(),artistString:artist};ui.apply(connection);
    assert.equal(connection.artistString,undefined);assert.deepEqual(connection.referenceSettings,originalSettings);
    assert.equal(state.fields.sendNaiStyleRow.hidden,false);assert.equal(state.fields.naiStyleOptions.hidden,false);
    assert.equal(state.fields.applyStyleGroup.hidden,false);assert.equal(state.fields.artistModeNote.hidden,true);
    assert.match(state.fields.styleStatus.textContent,/History style/);assert.equal(state.fields.artistChoice.value,'');
});

test('historical default style stays default instead of adopting a currently active artist or reference',()=>{
    const {state,ui}=setup({style:null,referenceSettings:null,hash:null}),artist=menuArtist(state);ui.loadHistory();
    assert.equal(ui.reference.history,true);assert.equal(ui.chosen,null);
    const connection={...unrelatedConnection(),artistString:artist};ui.apply(connection);
    assert.equal(connection.artistString,undefined);assert.equal(connection.referenceSettings,undefined);
    assert.equal(connection.referenceImageHash,undefined);assert.match(state.fields.styleStatus.textContent,/默认画风/);
});

test('historical artist uses its saved snapshot even if another artist is active or the old artist was deleted',()=>{
    const savedArtist={id:'old-artist',name:'Saved artist',positive:'artist:old',mode:'raw'};
    const {state,ui}=setup({style:{name:'Saved artist',artist:savedArtist},referenceSettings:null,hash:null});
    const current=menuArtist(state);ui.loadHistory();const connection={...unrelatedConnection(),artistString:current};ui.apply(connection);
    assert.deepEqual(ui.chosen.artist,savedArtist);assert.deepEqual(connection.artistString,savedArtist);
    assert.notEqual(connection.artistString,savedArtist);assert.equal(connection.referenceSettings,undefined);
    assert.equal(state.fields.artistChoice.value,'old-artist');
    assert(state.fields.artistChoice.options.some(option=>option.value==='old-artist'));
    assert.equal(state.fields.sendNaiStyleRow.hidden,true);assert.equal(state.fields.artistModeNote.hidden,false);
});

test('explicit artist selection or a fresh draft exits the historical style context',()=>{
    const {state,ui}=setup();const artist=menuArtist(state);ui.loadHistory();ui.setArtistChoice(artist.id);
    assert.equal(ui.reference,undefined);assert.equal(ui.style,undefined);assert.equal(ui.chosen.artist.id,artist.id);
    ui.loadHistory();ui.setArtistChoice('');assert.equal(ui.reference,undefined);assert.equal(ui.chosen.imageId,'menu-image');
    ui.loadHistory();ui.setArtistChoice(artist.id);ui.loadHistory();ui.setDraft({base:'fresh extraction',characters:[]},null,true);
    assert.equal(ui.reference,undefined);assert.equal(ui.chosen.artist.id,artist.id);
});

test('turning off a loaded historical style clears artist and reference settings for the edited request',()=>{
    const {state,ui}=setup();const artist=menuArtist(state);ui.loadHistory();state.fields.applyStyle.checked=false;ui.syncArtistChoice();
    const connection={...unrelatedConnection(),artistString:artist};ui.apply(connection);
    assert.equal(ui.chosen,null);assert.equal(connection.artistString,undefined);assert.equal(connection.referenceSettings,undefined);
    assert.equal(connection.referenceImageHash,undefined);assert.equal(state.fields.naiStyleOptions.hidden,true);
});

test('reference transport describes the historical request and follows explicit draft reference edits',()=>{
    const {state,ui}=setup();const artist=menuArtist(state);
    state.connection={imageProtocol:'nai',artistString:artist,referenceSettings:{sendOriginal:false}};ui.loadHistory();ui.describe();
    assert.match(state.fields.referenceTransport.textContent,/将发送画风原图/);
    state.fields.sendNaiStyle.checked=false;ui.saveNaiStyleOptions();ui.describe();
    assert.match(state.fields.referenceTransport.textContent,/按本轮设置.*不发送原图/);
});

test('Vibe UI preflight uses historical image settings despite an unrelated currently active artist',()=>{
    const {state,ui}=setup();const artist=menuArtist(state);ui.loadHistory();
    assert.throws(()=>ui.guard({imageProtocol:'nai',artistString:artist,referenceSettings:{sendOriginal:false}}),/Vibe\/reference conflict/);
    assert.equal(state.vibeCheck.naiPreciseReferenceActive,true);assert.equal(state.vibeCheck.artistString,undefined);
    state.fields.sendNaiStyle.checked=false;ui.saveNaiStyleOptions();
    assert.doesNotThrow(()=>ui.guard({imageProtocol:'nai',artistString:artist,referenceSettings:{sendOriginal:true}}));
    assert.equal(state.vibeCheck.naiPreciseReferenceActive,false);
});

test('Vibe guard never replaces an already prepared request with a historical artist draft',()=>{
    const artist={id:'old-artist',name:'Saved artist',positive:'artist:old',mode:'raw'};
    const {state,ui}=setup({style:{name:'Saved artist',artist},referenceSettings:null,hash:null});ui.loadHistory();
    const connection={imageProtocol:'nai',naiPreciseReferenceActive:true,referenceSettings:structuredClone(originalSettings)};
    const before=structuredClone(connection);assert.throws(()=>ui.guard(connection),/Vibe\/reference conflict/);assert.deepEqual(connection,before);
    connection.naiPreciseReferenceActive=false;const off=structuredClone(connection);ui.guard(connection);assert.deepEqual(connection,off);
    assert.equal(state.vibeCheck.naiPreciseReferenceActive,false);
});
