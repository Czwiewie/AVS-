import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import {applyComfyProfile,captureCurrentComfyProfile,clearCurrentComfyProfile,migrateComfyProfiles,removeComfyProfile,saveComfyProfile,validateComfyProfileList} from '../src/comfy-profiles.js';
import {buildComfySimpleWorkflow,comfySimpleCatalog,loadComfySimpleCatalog} from '../src/comfy-templates.js';
import {buildComfyRequest,checkComfyWorkflow,importComfyWorkflow} from '../src/comfyui.js';
import {comfyProfilesMarkup,createComfyProfilesView} from '../src/comfy-profiles-view.js';

function metadata() {
    const fields=required=>({input:{required},output_node:false});
    return {
        CheckpointLoaderSimple:fields({ckpt_name:[['sdxl.safetensors','sd15.safetensors']]}),
        CLIPTextEncode:fields({text:['STRING'],clip:['CLIP']}),
        EmptyLatentImage:fields({width:['INT'],height:['INT'],batch_size:['INT']}),
        KSampler:fields({model:['MODEL'],positive:['CONDITIONING'],negative:['CONDITIONING'],latent_image:['LATENT'],seed:['INT'],steps:['INT'],cfg:['FLOAT'],denoise:['FLOAT'],sampler_name:[['euler','dpmpp_2m']],scheduler:[['normal','karras']]}),
        VAEDecode:fields({samples:['LATENT'],vae:['VAE']}),
        SaveImage:{...fields({images:['IMAGE'],filename_prefix:['STRING']}),output_node:true},
        LoraLoader:fields({model:['MODEL'],clip:['CLIP'],lora_name:[['style.safetensors']],strength_model:['FLOAT'],strength_clip:['FLOAT']})
    };
}
const simple=()=>({model:'sdxl.safetensors',steps:27,cfg:5,sampler:'euler',scheduler:'normal',width:832,height:1216});
const workflow=()=>buildComfySimpleWorkflow(simple(),comfySimpleCatalog(metadata()),'portrait').workflow;
let serial=0;const id=()=> 'profile-'+(++serial);

test('old single-workflow migration is idempotent and keeps independent source/history snapshots',()=>{
    const old=workflow();delete old.seed;
    const before=structuredClone(old),settings={comfyWorkflow:old,comfyPromptMode:'prose'};
    assert.equal(migrateComfyProfiles(settings,id),true);
    assert.equal(migrateComfyProfiles(settings,id),false);
    assert.equal(settings.comfyProfiles.length,1);
    assert.equal(settings.comfyProfiles[0].promptMode,'prose');
    assert.equal(settings.comfyProfiles[0].workflow.seed,'markers');
    settings.comfyProfiles[0].workflow.graph['4'].inputs.width=1024;
    assert.deepEqual(old,before);
    assert.equal(settings.comfyWorkflow.graph['4'].inputs.width,832);
});

test('named workflows save, copy, rename, switch and delete without changing old generation records',()=>{
    const settings={},first=saveComfyProfile(settings,{name:'first',workflow:workflow(),promptMode:'tags'},id);
    const historical=structuredClone(settings.comfyWorkflow);
    const second=saveComfyProfile(settings,{name:'second',workflow:workflow(),promptMode:'prose'},id);
    settings.comfyWorkflow.graph['4'].inputs.width=1216;
    captureCurrentComfyProfile(settings,id);
    assert.equal(settings.comfyProfiles.length,2);
    assert.equal(settings.comfyProfiles.find(row=>row.id===second.id).workflow.graph['4'].inputs.width,1216);
    assert.equal(historical.graph['4'].inputs.width,832);
    applyComfyProfile(settings,first.id);
    assert.equal(settings.comfyPromptMode,'tags');
    assert.equal(settings.comfyWorkflow.graph['4'].inputs.width,832);
    saveComfyProfile(settings,{id:first.id,name:'renamed',workflow:settings.comfyWorkflow,promptMode:'tags'},id);
    assert.equal(settings.comfyProfiles.length,2);
    assert.equal(settings.comfyWorkflow.name,'renamed');
    removeComfyProfile(settings,first.id);
    assert.equal(settings.activeComfyProfile,second.id);
    assert.equal(settings.comfyPromptMode,'prose');
    const cleared=clearCurrentComfyProfile(settings);
    assert.equal(settings.comfyProfiles.length,0);
    assert.equal(cleared.workflow,undefined);
    migrateComfyProfiles(settings,id);
    assert.equal(settings.comfyWorkflow,undefined);
    assert.throws(()=>applyComfyProfile(settings,first.id),/不存在/);
});

test('import validation rejects duplicate IDs and bad bindings without rewriting the profile library',()=>{
    const settings={},entry=saveComfyProfile(settings,{name:'fixture',workflow:workflow()},id),before=JSON.stringify(settings);
    assert.equal(validateComfyProfileList(settings.comfyProfiles),true);
    assert.throws(()=>validateComfyProfileList([entry,entry]),/ID/);
    const invalid=structuredClone(entry);invalid.workflow.positive='["missing","text"]';
    assert.throws(()=>validateComfyProfileList([invalid]),/绑定无效/);
    assert.equal(JSON.stringify(settings),before);
});

test('replacing a simple workflow with expert JSON clears stale simple settings while retaining the profile identity',()=>{
    const settings={},value=buildComfySimpleWorkflow(simple(),comfySimpleCatalog(metadata()));
    const entry=saveComfyProfile(settings,{name:'simple',...value,kind:'simple'},id);
    settings.comfyWorkflow=importComfyWorkflow(JSON.stringify({
        a:{class_type:'CLIPTextEncode',inputs:{text:'{{positive}}'}},
        z:{class_type:'SaveImage',inputs:{images:['a',0]}}
    }),'custom import');
    captureCurrentComfyProfile(settings,id);
    assert.equal(settings.comfyProfiles.length,1);
    assert.equal(settings.comfyProfiles[0].id,entry.id);
    assert.equal(settings.comfyProfiles[0].kind,'custom');
    assert.equal(settings.comfyProfiles[0].simple,undefined);
});

test('simple standard and LoRA graphs bind dynamic scene/seed and keep model, dimensions and parameters',()=>{
    for (const lora of ['', 'style.safetensors']) {
        const {workflow:work,simple:prepared}=buildComfySimpleWorkflow({...simple(),lora,loraStrength:0.65},comfySimpleCatalog(metadata()),'fixture');
        const sent=buildComfyRequest(work,'tags',{positive:'new woman',negative:'new exclusions'},{seed:42});
        assert.equal(sent.body.prompt['2'].inputs.text,'new woman');
        assert.equal(sent.body.prompt['3'].inputs.text,'new exclusions');
        assert.equal(sent.body.prompt['5'].inputs.seed,42);
        assert.equal(sent.body.prompt['5'].inputs.steps,27);
        assert.equal(sent.body.prompt['4'].inputs.height,1216);
        assert.equal(sent.body.prompt['1'].inputs.ckpt_name,'sdxl.safetensors');
        if (lora) {
            assert.deepEqual(sent.body.prompt['2'].inputs.clip,['8',1]);
            assert.deepEqual(sent.body.prompt['5'].inputs.model,['8',0]);
            assert.equal(sent.body.prompt['8'].inputs.strength_model,0.65);
        } else assert.equal(sent.body.prompt['8'],undefined);
        assert.equal(prepared.lora,lora);
        assert.equal(work.graph['2'].inputs.text,'{{positive}}');
    }
});

test('simple mode refuses unknown models, node dependencies, invalid dimensions and architecture assumptions',()=>{
    const data=metadata(),catalog=comfySimpleCatalog(data);
    for (const changes of [{model:'flux-unet.gguf'},{width:1000},{steps:0},{cfg:Infinity},{lora:'unknown.safetensors'}]) {
        assert.throws(()=>buildComfySimpleWorkflow({...simple(),...changes},catalog));
    }
    delete data.VAEDecode;
    assert.throws(()=>comfySimpleCatalog(data),/VAEDecode/);
    const empty=metadata();empty.CheckpointLoaderSimple.input.required.ckpt_name=[[]];
    assert.throws(()=>comfySimpleCatalog(empty),/没有公布可用/);
    const v3=metadata();v3.CheckpointLoaderSimple.input.required.ckpt_name=['COMBO',{options:['sdxl.safetensors']}];
    assert.deepEqual(comfySimpleCatalog(v3).checkpoints,['sdxl.safetensors']);
    const changed=metadata();changed.VAEDecode.input.required.custom_mode=['STRING'];
    assert.throws(()=>buildComfySimpleWorkflow(simple(),comfySimpleCatalog(changed)),/VAEDecode.*custom_mode.*专家工作流/);
});

test('catalog reads real local HTTP endpoints only, then the generated graph passes existing preflight',async()=>{
    const paths=[];
    const server=http.createServer((req,res)=>{
        paths.push([req.method,req.url,req.headers.authorization]);
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify(req.url==='/prefix/system_stats'?{system:{comfyui_version:'fixture'},devices:[]}:metadata()));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
        const base='http://127.0.0.1:'+server.address().port+'/prefix/prompt';
        const catalog=await loadComfySimpleCatalog(base,'private-test');
        const {workflow:work}=buildComfySimpleWorkflow({...simple(),lora:'style.safetensors'},catalog);
        const report=await checkComfyWorkflow(base,'private-test',work);
        assert.deepEqual(report.issues,[]);
        assert.equal(paths.length,4);
        assert(paths.every(([method,path,authorization])=>method==='GET' && ['system_stats','object_info'].some(name=>path==='/prefix/'+name) && authorization==='Bearer private-test'));
    } finally {await new Promise(resolve=>server.close(resolve));}
});

test('failed catalogue responses and cancelled reads cannot be mistaken for an installed model',async()=>{
    await assert.rejects(loadComfySimpleCatalog('https://fixture.test','',undefined,async()=>new Response('No',{status:401})),/HTTP 401/);
    await assert.rejects(loadComfySimpleCatalog('https://fixture.test','',undefined,async()=>new Response('<html>',{headers:{'content-type':'text/html'}})),/网页/);
    await assert.rejects(loadComfySimpleCatalog('https://fixture.test','',undefined,async()=>Response.json({system:'no',devices:[]})),/系统信息/);
    const controller=new AbortController();controller.abort();
    await assert.rejects(loadComfySimpleCatalog('https://fixture.test','',controller.signal,async()=>{throw controller.signal.reason;}),{name:'AbortError'});
});

class Element {
    value='';children=[];textContent='';disabled=false;
    replaceChildren(...children){this.children=children;this.value=children[0]?.value ?? '';}
}
function viewFixture() {
    const fields=new Map(),field=name=>{if(!fields.has(name))fields.set(name,new Element());return fields.get(name);};
    const stored={comfyWorkflow:workflow(),comfyPromptMode:'tags'},saved=[],applied=[],statuses=[];
    const host={Option:class{constructor(text,value){this.text=text;this.value=value;}},fetch:async url=>Response.json(String(url).includes('system_stats')?{system:{},devices:[]}:metadata())};
    let accept=true,base='https://fixture.test';
    const view=createComfyProfilesView({host,field,settings:()=>stored,save:()=>saved.push(structuredClone(stored)),onApply:value=>applied.push(value),
        connection:()=>({base,key:''}),run:callback=>callback(new AbortController().signal),status:(...value)=>statuses.push(value),uniqueId:id,confirm:async()=>accept});
    view.bind();
    return {field,stored,saved,applied,statuses,view,reject(){accept=false;},changeConnection(){base='https://other.test';}};
}

test('actual view saves/copies/deletes and legacy delete never resurrects the old workflow',async()=>{
    const f=viewFixture();
    f.field('comfyProfileName').value='portrait copy';
    await f.field('comfyProfileCopy').onclick();
    assert.equal(f.stored.comfyProfiles.length,2);
    assert.equal(f.applied.at(-1).workflow.name,'portrait copy');
    f.reject();await f.field('comfyProfileDelete').onclick();
    assert.equal(f.stored.comfyProfiles.length,2);
    f.view.clearCurrent();
    f.view.refresh();
    assert.equal(f.stored.comfyProfiles.length,1);
    assert.equal(f.stored.comfyWorkflow,undefined);
    assert.equal(f.field('comfyProfileChoice').value,'');
});

test('actual view creates only after catalog read, preserves expert entries and refuses a stale connection',async()=>{
    const f=viewFixture();
    assert.equal(f.field('comfySimpleCreate').disabled,true);
    await f.field('comfySimpleLoad').onclick();
    for (const [key,value] of Object.entries({Model:'sdxl.safetensors',Lora:'style.safetensors',LoraStrength:'0.6',Steps:'20',Cfg:'5',Width:'832',Height:'1216'})) f.field('comfySimple'+key).value=value;
    f.field('comfyProfileName').value='new simple';
    await f.field('comfySimpleCreate').onclick();
    assert.equal(f.stored.comfyProfiles.length,2);
    assert.equal(f.stored.comfyProfiles.at(-1).kind,'simple');
    assert.equal(f.stored.comfyProfiles.at(-1).workflow.graph['8'].inputs.strength_clip,0.6);
    const before=JSON.stringify(f.stored);
    f.changeConnection();await f.field('comfySimpleCreate').onclick();
    assert.equal(JSON.stringify(f.stored),before);
    assert.match(f.statuses.at(-1)[0],/当前服务器/);
    assert.match(comfyProfilesMarkup(),/ComfyUI.*SD1\.5 \/ SDXL/s);
});

test('reading models and refreshing the current profile preserve an unsaved workflow name',async()=>{
    const f=viewFixture();
    f.field('comfyProfileName').value='new silk poster workflow';
    f.field('comfyProfileName').oninput();
    await f.field('comfySimpleLoad').onclick();
    f.view.refresh();
    assert.equal(f.field('comfyProfileName').value,'new silk poster workflow');
    f.field('comfyProfileName').value='';f.field('comfyProfileName').oninput();
    f.view.refresh();
    assert.equal(f.field('comfyProfileName').value,'');
});

test('switching saved profiles replaces the prior name draft instead of applying it to the newly selected profile',async()=>{
    const f=viewFixture(),first=f.stored.activeComfyProfile;
    f.field('comfyProfileName').value='second named workflow';
    f.field('comfyProfileName').oninput();
    await f.field('comfyProfileCopy').onclick();
    const second=f.stored.activeComfyProfile;
    f.field('comfyProfileName').value='unsaved changes for second';
    f.field('comfyProfileName').oninput();
    f.field('comfyProfileChoice').value=first;
    await f.field('comfyProfileChoice').onchange();
    assert.equal(f.field('comfyProfileName').value,'portrait');
    assert.equal(f.stored.comfyProfiles.find(row=>row.id===second).name,'second named workflow');
});
