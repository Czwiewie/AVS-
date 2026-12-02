import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {STYLE_FIELDS,MODELS,supportsStyleImage,identityImageLimit,makeImageRequest,endpoint,IMAGE_PATHS} from '../src/api.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';
import {workshopPanel} from '../src/panel.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a);return source.slice(a,b);};
const preferences=new Function('state','deps',`
    const {NAI_REFERENCE_DEFAULTS,endpoint,IMAGE_PATHS,supportsStyleImage}=deps;
    const field=key=>state.fields[key]??={value:'',checked:false},text=key=>String(field(key).value).trim(),checked=key=>field(key).checked;
    const settings=()=>state.saved,savedStyles=()=>state.saved.styles,activeStyle=()=>state.saved.styles.find(x=>x.id===state.selected);
    let draftStyle,draftReference;
    const save=()=>state.writes++,describeReferenceTransport=()=>{},chosenArtStyle=()=>activeStyle(),vibeView=null;
    ${section('    function naiRelayBase(','    function guardVibeReference(')}
    return {readNaiStyleOptions,setNaiStyleOptions,saveNaiStyleOptions,referenceSnapshot,naiRelayApproved,naiRelayBase,field};
`);
const deps={NAI_REFERENCE_DEFAULTS,endpoint,IMAGE_PATHS,supportsStyleImage};
function setup(){const state={saved:{styles:[{id:'a',imageId:'image-a'},{id:'b',imageId:'image-b'}]},selected:'a',fields:{},writes:0};return {state,ui:preferences(state,deps)};}
test('actual preference handlers keep separate original-image choices and strengths for each style',()=>{
    const {state,ui}=setup();
    ui.setNaiStyleOptions({strength45:0.7,fidelity45:0.8,strength5:2.3,fit:'contain'},true);ui.saveNaiStyleOptions();
    state.selected='b';ui.setNaiStyleOptions({strength45:0.3,fidelity45:0.2,strength5:1.4,fit:'cover'},false);ui.saveNaiStyleOptions();
    const a=state.saved.styles[0].naiStyleReference,b=state.saved.styles[1].naiStyleReference;
    assert.equal(a.enabled,true);assert.equal(a.strength5,'2.3');assert.equal(a.fit,'contain');
    assert.equal(b.enabled,false);assert.equal(b.strength5,'1.4');assert.equal(b.fit,'cover');
    state.selected='a';ui.setNaiStyleOptions(a,a.enabled);
    assert.equal(ui.field('sendNaiStyle').checked,true);assert.equal(ui.field('naiStyleStrength5').value,'2.3');
});
test('original-image intent remains explicit when a relay has not been enabled',()=>{
    const {ui}=setup();ui.setNaiStyleOptions({},true);
    const connection={imageProtocol:'nai',imageProvider:'other',imageModel:MODELS[1],naiModel:MODELS[1]};
    assert.equal(ui.referenceSnapshot({imageId:'selected'},connection).sendOriginal,true,'do not silently clear the requested image');
    assert.equal(supportsStyleImage(connection),false);
});
test('relay approval applies only to the same normalized endpoint',()=>{
    const {state,ui}=setup();state.saved.naiReferenceRelayBase=ui.naiRelayBase('https://relay.test/v1/ai/generate-image');
    assert.equal(ui.naiRelayApproved('https://relay.test/v1'),true);
    assert.equal(ui.naiRelayApproved('https://other.test/v1'),false);assert.equal(ui.naiRelayApproved('invalid'),false);
});
test('NAI-compatible pixel references require explicit capability and preserve style-only purpose',()=>{
    for(const imageModel of MODELS){
        const connection={imageProtocol:'nai',imageProvider:'other',imageModel,naiModel:imageModel,naiReferenceRelay:true,naiReference:{enabled:true,...NAI_REFERENCE_DEFAULTS}};
        // Explicitly enable the character option after defaults for the identity-limit check.
        connection.naiReference.enabled=true;
        assert.equal(supportsStyleImage(connection),true);assert.equal(identityImageLimit(connection,1,true),1);
        const request=makeImageRequest(connection,{base:'one woman at a window',characters:[{positive:'black hair'}]},
            {reference:true,line:'delicate local-color contours'},{seed:7},[],{naiData:'prepared-style',options:{...NAI_REFERENCE_DEFAULTS,fit:'contain'}});
        assert.equal(request.styleImage,true);assert.equal(request.referenceUsage.method,'nai-precise');
        assert.equal(request.body.parameters.director_reference_descriptions[0].caption.base_caption,'style');
    }
});

const uploadFactory=new Function('state','deps',`
    const {STYLE_FIELDS,supportsStyleImage}=deps,settings=()=>state.saved,readConnections=()=>state.connection;
    const archiveScope=()=> 'chat',context=()=>({}),referenceBlob=async file=>file,decodeReferencePixels=()=>{};
    const readImageMetadata=async()=>null,raster=async()=> 'data:image/png;base64,fixture';
    const extractStyle=async()=>{state.visionCalls++;throw Error('vision fixture unavailable');};
    const recoverPhase=()=>{throw Error('Unexpected retry when original pixels are available');};
    const readNaiStyleOptions=()=>({strength45:0.6,fidelity45:0.4,strength5:1.25,fit:'contain'});
    const stage=()=>{},uniqueId=()=> 'new-image',disposed=false,qualityTouched=true;
    const pictures={putStyleImage:async(id,blob)=>{state.images.set(id,blob);},removeStyleImage:async id=>state.images.delete(id)};
    const addStyle=value=>{state.style=value;},notify=message=>state.notice=message,field=()=>({}),saveDraw=()=>{};
    ${section('    async function analyze(file,','    async function referenceBlob(')}
    return analyze;
`);
test('actual upload saves the original for NAI precise style without requiring a vision API',async()=>{
    const state={saved:{},images:new Map(),visionCalls:0,connection:{imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[1],naiModel:MODELS[1]}};
    const blob=new Blob(['original fixture'],{type:'image/png'});
    await uploadFactory(state,{STYLE_FIELDS,supportsStyleImage})(blob,new AbortController().signal);
    assert.strictEqual(state.images.get('new-image'),blob);assert.equal(state.visionCalls,0);
    assert.equal(state.style.reference,true);assert.equal(state.style.naiStyleReference.enabled,true);
    assert.equal(state.style.naiStyleReference.fit,'contain');assert.match(state.notice,/先保存/);
});
test('vision extraction failure still saves original pixels with an explicit notice',async()=>{
    const state={saved:{},images:new Map(),visionCalls:0,connection:{imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[0],naiModel:MODELS[0],visionModel:'fixture',visionKey:'fixture'}};
    await uploadFactory(state,{STYLE_FIELDS,supportsStyleImage})(new Blob(['original'],{type:'image/png'}),new AbortController().signal);
    assert.equal(state.visionCalls,1);assert.equal(state.style.naiStyleReference.enabled,true);assert.match(state.notice,/文字提取未完成/);
});
test('explicitly disabled original reference does not pretend to extract a style without a vision API',async()=>{
    const state={saved:{sendNaiStyle:false},images:new Map(),visionCalls:0,connection:{imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[1]}};
    await assert.rejects(uploadFactory(state,{STYLE_FIELDS,supportsStyleImage})(new Blob(['original']),new AbortController().signal),/配置视觉提示词 API/);
    assert.equal(state.images.size,0);
});
test('the mobile reference editor exposes complete-image fitting and explicitly scoped relay capability',()=>{
    const html=workshopPanel({});for(const field of ['naiStyleFit','naiRelayReference','naiRelayReferenceRow'])assert.equal(html.split('data-field="'+field+'"').length,2);
    assert.match(html,/完整保留图片（默认）/);assert.match(html,/随所选画风保存/);
});
