import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {importComfyWorkflow} from '../src/comfyui.js';
import {applyComfyProfile,captureCurrentComfyProfile} from '../src/comfy-profiles.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const start=source.indexOf('    function captureStyleProfile()'),end=source.indexOf('    function galleryFilter(',start);
assert(start>=0 && end>start);
const actual=new Function('state','field','applyComfyProfile','captureCurrentComfyProfile',`
    const settings=()=>state.stored,text=key=>String(field(key).value ?? '').trim();
    const readConnections=()=>({imageProtocol:'comfy',imageProvider:'comfy',imageModel:state.stored.comfyWorkflow?.name,
        naiModel:'nai-diffusion-4-5-full',comfyPromptMode:field('comfyPromptMode').value,comfyWorkflow:state.stored.comfyWorkflow});
    const selectedDrawingStyle=()=>null,readDraw=()=>state.draw,uniqueId=()=> 'created-'+(++state.serial);
    const defaults={imageProvider:'comfy',comfyPromptMode:'tags'},nativeProtocols=[],naiRefInputs={},NAI_REFERENCE_DEFAULTS={};
    const showComfyWorkflow=workflow=>state.shown.push(workflow),syncImageFields=()=>{},populateStyles=()=>{},clearRecipeStyle=()=>{};
    const setDraw=value=>state.draw=structuredClone(value),saveDraw=()=>{},save=()=>{};
    const comfyProfiles={captureCurrent:()=>captureCurrentComfyProfile(state.stored,uniqueId),refresh:()=>{}};
    let applyingProfile=false,draftStyle;
    ${source.slice(start,end)}
    return {captureStyleProfile,applyStyleProfile};
`);

function workflow(name,width) {
    return importComfyWorkflow(JSON.stringify({
        p:{class_type:'CLIPTextEncode',inputs:{text:'{{positive}}'}},
        n:{class_type:'CLIPTextEncode',inputs:{text:'{{negative}}'}},
        latent:{class_type:'EmptyLatentImage',inputs:{width,height:1216,batch_size:1}},
        k:{class_type:'KSampler',inputs:{seed:7,positive:['p',0],negative:['n',0],latent_image:['latent',0]}},
        out:{class_type:'SaveImage',inputs:{images:['k',0]}}
    }),name);
}
function fixture() {
    const fields=new Map(),field=key=>{if(!fields.has(key))fields.set(key,{value:'',checked:false});return fields.get(key);};
    field('imageProvider').value='comfy';field('comfyPromptMode').value='tags';
    const a={id:'library-a',name:'Workflow A',workflow:workflow('Workflow A',832),promptMode:'tags',kind:'custom'};
    const b={id:'library-b',name:'Workflow B',workflow:workflow('Workflow B',1216),promptMode:'prose',kind:'custom'};
    const state={serial:0,shown:[],draw:{width:832,height:1216,count:1,seed:42},stored:{
        comfyProfiles:[a,b],activeComfyProfile:a.id,comfyWorkflow:structuredClone(a.workflow),comfyPromptMode:'tags'
    }};
    const ui=actual(state,field,applyComfyProfile,captureCurrentComfyProfile);
    const snapshot={style:{kind:'default'},draw:state.draw,connection:{imageProtocol:'comfy',imageProvider:'comfy',
        imageModel:b.name,comfyProfileId:b.id,comfyWorkflow:structuredClone(b.workflow),comfyPromptMode:b.promptMode}};
    return {state,field,ui,a,b,snapshot};
}

test('capturing a Comfy style scheme includes the library profile identity and immutable workflow graph',()=>{
    const {state,ui,a}=fixture();
    const value=ui.captureStyleProfile();
    assert.equal(value.connection.comfyProfileId,a.id);
    const serialized=JSON.stringify(value.connection.comfyWorkflow);
    state.stored.comfyWorkflow.graph.latent.inputs.width=1536;
    assert.equal(JSON.stringify(value.connection.comfyWorkflow),serialized);
});

test('applying a saved Comfy style scheme selects its library entry without overwriting a different active workflow',()=>{
    const {state,field,ui,a,b,snapshot}=fixture(),beforeA=JSON.stringify(a),beforeB=JSON.stringify(b),history=structuredClone(a.workflow);
    ui.applyStyleProfile(snapshot);
    assert.equal(state.stored.activeComfyProfile,b.id);
    assert.equal(state.stored.comfyProfiles.length,2);
    assert.equal(JSON.stringify(state.stored.comfyProfiles.find(row=>row.id===a.id)),beforeA);
    assert.equal(JSON.stringify(state.stored.comfyProfiles.find(row=>row.id===b.id)),beforeB);
    assert.equal(field('comfyPromptMode').value,'prose');
    assert.equal(state.stored.comfyWorkflow.graph.latent.inputs.width,1216);
    assert.deepEqual(history,a.workflow);
    assert.deepEqual(snapshot.connection.comfyWorkflow,b.workflow);
});

test('a deleted or changed library entry is restored as a separate workflow instead of replacing unrelated saved graphs',()=>{
    for (const deleted of [false,true]) {
        const {state,ui,a,b,snapshot}=fixture(),beforeA=JSON.stringify(a);
        if (deleted)state.stored.comfyProfiles=[a];
        else state.stored.comfyProfiles[1]={...b,workflow:workflow('Workflow B',1024)};
        const existing=state.stored.comfyProfiles.map(row=>JSON.stringify(row));
        ui.applyStyleProfile(snapshot);
        assert.notEqual(state.stored.activeComfyProfile,a.id);
        if (!deleted)assert.notEqual(state.stored.activeComfyProfile,b.id);
        for (const entry of existing) assert(state.stored.comfyProfiles.some(row=>JSON.stringify(row)===entry));
        assert.equal(JSON.stringify(state.stored.comfyProfiles.find(row=>row.id===a.id)),beforeA);
        assert.equal(state.stored.comfyWorkflow.graph.latent.inputs.width,1216);
        assert.equal(state.stored.comfyProfiles.length,deleted?2:3);
    }
});
