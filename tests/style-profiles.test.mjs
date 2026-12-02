import assert from 'node:assert/strict';
import test from 'node:test';
import {MODELS} from '../src/api.js';
import {importComfyWorkflow} from '../src/comfyui.js';
import {validateStyleProfileSnapshot,readStyleProfile,styleParameterKey,assertStyleProfileAvailable,
    applyBoundStyleParameters,serializeStyleProfiles} from '../src/style-profiles.js';
import {createStyleProfilesView,styleProfilesMarkup} from '../src/style-profiles-view.js';

const artist={id:'locked-artist',name:'locked',positive:'1.35::artist:fixture, polished shading::, {{scene}}',negative:'0.8::banding::'};
const reference={id:'reference-1',name:'reference',positive:'fine blue hatching'};
const snapshot=(style={kind:'artist',id:artist.id},connection={})=>({style,
    connection:{imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[0],naiModel:MODELS[0],...connection},
    draw:{width:832,height:1216,steps:28,scale:5,rescale:0,sampler:'k_euler_ancestral',count:1,seed:9,quality:true}});
const profile=(id='profile-a',value=snapshot())=>readStyleProfile({id,name:id,snapshot:value});

function fixture() {
    const fields=new Map(),field=name=>{
        if(!fields.has(name))fields.set(name,{value:'',textContent:'',checked:false,disabled:false,
            replaceChildren(...children){this.children=children;this.value=children[0]?.value??'';}});
        return fields.get(name);
    };
    const state={stored:{artistStrings:[structuredClone(artist)],styles:[structuredClone(reference)]},key:'card:a',
        snapshot:snapshot(),applied:[],saved:0,statuses:[],confirm:true,busy:false,serial:0};
    const view=createStyleProfilesView({host:{Option:class{constructor(text,value){this.text=text;this.value=value;}}},field,
        settings:()=>state.stored,save:()=>state.saved++,capture:()=>state.snapshot,
        onApply:(value,meta)=>{state.applied.push({value,meta});state.snapshot=value;},cardKey:()=>state.key,
        uniqueId:()=> 'profile-'+(++state.serial),confirm:async()=>state.confirm,status:(...args)=>state.statuses.push(args),busy:()=>state.busy});
    view.bind();return {state,view,field};
}

test('profiles whitelist connection settings and keep exact artist text outside parameter snapshots',()=>{
    const raw=snapshot();
    Object.assign(raw.connection,{imageKey:'private-key',visionKey:'planner-key',imageBase:'https://private.example',artistString:artist});
    const value=validateStyleProfileSnapshot(raw);
    assert.equal(value.connection.imageKey,undefined);assert.equal(value.connection.visionKey,undefined);
    assert.equal(value.connection.imageBase,undefined);assert.equal(value.connection.artistString,undefined);
    assert.equal(raw.connection.artistString.positive,artist.positive);
    assert.equal(value.draw.seed,9);assert.equal(value.draw.quality,true);
    for (const imageProtocol of ['openai','gemini','grok']) {
        assert.equal(validateStyleProfileSnapshot(snapshot({kind:'default'}, {imageProtocol,imageProvider:'other',imageModel:'custom-model'})).connection.imageModel,'custom-model');
    }
    assert.throws(()=>validateStyleProfileSnapshot(snapshot({kind:'reference'})),/没有指定画风/);
    assert.throws(()=>validateStyleProfileSnapshot(snapshot({kind:'default'},{imageProtocol:'openai'})),/不匹配/);
    assert.throws(()=>validateStyleProfileSnapshot(snapshot({kind:'default'},{naiReference:{strength45:20}})),/参考强度/);
});

test('Comfy profiles snapshot a validated graph without mutating or saving embedded credentials',()=>{
    const workflow=importComfyWorkflow(JSON.stringify({'1':{class_type:'CLIPTextEncode',inputs:{text:'{{positive}}'}},
        '2':{class_type:'SaveImage',inputs:{images:['1',0]}}}),'graph');
    const raw=snapshot({kind:'default'},{imageProtocol:'comfy',imageProvider:'comfy',imageModel:'graph',comfyWorkflow:workflow});
    const value=validateStyleProfileSnapshot(raw);
    value.connection.comfyWorkflow.graph['1'].inputs.text='edited snapshot';
    assert.equal(workflow.graph['1'].inputs.text,'{{positive}}');
    raw.connection.comfyWorkflow.graph['1'].inputs.api_key='private';
    assert.throws(()=>validateStyleProfileSnapshot(raw),/不能保存工作流中的密钥/);
    delete raw.connection.comfyWorkflow.graph['1'].inputs.api_key;
    Object.defineProperty(raw.connection.comfyWorkflow.graph['1'].inputs,'__proto__',{enumerable:true,value:{polluted:true}});
    assert.throws(()=>validateStyleProfileSnapshot(raw),/无效字段/);
    assert.equal({}.polluted,undefined);
});

test('optional workflow ids are preserved exactly and invalid identifiers are rejected',()=>{
    const workflow=importComfyWorkflow(JSON.stringify({'1':{class_type:'CLIPTextEncode',inputs:{text:'{{positive}}'}},
        '2':{class_type:'SaveImage',inputs:{images:['1',0]}}}),'graph');
    const raw=snapshot({kind:'default'},{imageProtocol:'comfy',imageProvider:'comfy',imageModel:'graph',
        comfyWorkflow:workflow,comfyProfileId:'work:SDXL-1'});
    assert.equal(validateStyleProfileSnapshot(raw).connection.comfyProfileId,'work:SDXL-1');
    assert.equal(serializeStyleProfiles({styleProfiles:[profile('comfy-profile',raw)]}).styleProfiles[0].snapshot.connection.comfyProfileId,'work:SDXL-1');
    for(const bad of [12,'',' ','a'.repeat(151),'bad\nkey','__proto__']) {
        raw.connection.comfyProfileId=bad;
        assert.throws(()=>validateStyleProfileSnapshot(raw),/工作流编号无效/);
    }
});

test('default-art color and lighting accents survive profiles, backups and bound parameter application',()=>{
    const raw=snapshot({kind:'default'});raw.accent={name:'Moonlight',color:'pale ivory and cobalt',light:'cool moonlight with warm reflected skin light'};
    const value=validateStyleProfileSnapshot(raw);
    assert.deepEqual(value.accent,raw.accent);
    value.accent.color='changed copy';assert.notEqual(value.accent.color,raw.accent.color);
    const stored={styleProfiles:[profile('accent-profile',raw)],styleBindings:{[styleParameterKey(raw)]:raw}};
    const portable=serializeStyleProfiles(stored);
    assert.deepEqual(portable.styleProfiles[0].snapshot.accent,raw.accent);
    const current=snapshot({kind:'default'});current.draw.seed=71;current.draw.count=3;
    const bound=applyBoundStyleParameters(current,raw);
    assert.deepEqual(bound.accent,raw.accent);assert.equal(bound.draw.seed,71);assert.equal(bound.draw.count,3);
    const fallback=applyBoundStyleParameters(raw,snapshot({kind:'default'}));
    assert.deepEqual(fallback.accent,raw.accent,'parameter-only bindings must not discard current color and lighting');
    for(const accent of [{color:'x'.repeat(181)},{name:'x'.repeat(61),light:'rim light'},{name:'empty'},
        {color:'blue',apiKey:'secret'},JSON.parse('{"color":"blue","__proto__":{"polluted":true}}')]) {
        assert.throws(()=>validateStyleProfileSnapshot({...raw,accent}),/光色补充/);
    }
});

test('automatic parameter bindings preserve current seed and count and cannot cross styles or protocols',()=>{
    const current=snapshot();current.draw.seed=42;current.draw.count=4;
    const bound=snapshot();bound.draw.steps=36;bound.draw.scale=6;
    const value=applyBoundStyleParameters(current,bound);
    assert.equal(value.draw.steps,36);assert.equal(value.draw.scale,6);
    assert.equal(value.draw.seed,42);assert.equal(value.draw.count,4);
    assert.equal(bound.draw.seed,9);
    assert.throws(()=>applyBoundStyleParameters(snapshot({kind:'reference',id:'reference-1'}),bound),/不属于/);
    assert.notEqual(styleParameterKey(current),styleParameterKey(snapshot(current.style,{imageProtocol:'openai',imageProvider:'other',imageModel:'image-fixture'})));
});

test('save, copy, update and confirmed delete preserve source styles and card bindings',async()=>{
    const {state,field}=fixture(),original=structuredClone(state.stored.artistStrings);
    field('styleProfileName').value='silk profile';await field('styleProfileSave').onclick();
    assert.equal(state.stored.styleProfiles.length,1);
    const first=state.stored.styleProfiles[0];
    assert.equal(field('styleProfileChoice').value,first.id);
    field('styleProfileRemember').checked=true;await field('styleProfileRemember').onchange();
    assert.equal(state.stored.styleProfileByCard['card:a'],first.id);
    await field('styleProfileCopy').onclick();
    const copy=state.stored.styleProfiles[1];assert.notEqual(copy.id,first.id);
    assert.deepEqual(copy.snapshot,first.snapshot);
    field('styleProfileName').value='new name';state.snapshot.draw.steps=31;
    await field('styleProfileUpdate').onclick();assert.equal(state.stored.styleProfiles[1].snapshot.draw.steps,31);
    state.confirm=false;await field('styleProfileDelete').onclick();assert.equal(state.stored.styleProfiles.length,2);
    state.confirm=true;await field('styleProfileDelete').onclick();assert.equal(state.stored.styleProfiles.length,1);
    assert.equal(field('styleProfileChoice').value,'','deleting must not silently choose the first profile');
    assert.deepEqual(state.stored.artistStrings,original);
    assert.equal(state.applied.length,0,'saving a profile does not submit or apply a different style');
});

test('explicit parameter binding follows a selected style without rewriting its prompt or the current quantity',async()=>{
    const {state,view,field}=fixture();
    await field('styleBindParameters').onclick();
    state.snapshot.draw.steps=12;state.snapshot.draw.seed=100;state.snapshot.draw.count=3;
    await view.selectionChanged();
    assert.equal(state.applied.at(-1).meta.reason,'bound');
    assert.equal(state.snapshot.draw.steps,28);assert.equal(state.snapshot.draw.seed,100);assert.equal(state.snapshot.draw.count,3);
    state.snapshot=snapshot({kind:'reference',id:reference.id});await view.selectionChanged();assert.equal(state.applied.length,1);
    state.snapshot=snapshot();await field('styleUnbindParameters').onclick();await view.selectionChanged();assert.equal(state.applied.length,1);
    assert.equal(state.stored.artistStrings[0].positive,artist.positive);
});

test('card-bound profiles switch automatically and restore the original settings after leaving bound cards',async()=>{
    const {state,view}=fixture(),original=validateStyleProfileSnapshot(state.snapshot);
    const a=profile(),b=profile('profile-b',snapshot({kind:'reference',id:reference.id}));
    a.snapshot.draw.steps=33;
    state.stored.styleProfiles=[a,b];state.stored.styleProfileByCard={'card:a':a.id,'card:b':b.id};
    await view.syncCard();assert.equal(state.snapshot.draw.steps,33);assert.equal(state.applied.length,1);
    await view.syncCard();assert.equal(state.applied.length,1);
    state.key='card:b';await view.syncCard();assert.equal(state.snapshot.style.kind,'reference');
    state.key='card:unbound';await view.syncCard();assert.deepEqual(state.snapshot,original);
    assert.deepEqual(state.applied.map(row=>row.meta.reason),['card','card','restore']);
});

test('leaving bound cards restores the prior selected profile, or clears it when that profile was deleted',async()=>{
    for(const removePrior of [false,true]) {
        const {state,view,field}=fixture();
        const baseline=profile('original-selected',snapshot({kind:'default'})),a=profile(),b=profile('profile-b',snapshot({kind:'reference',id:reference.id}));
        state.snapshot=structuredClone(baseline.snapshot);state.stored.styleProfiles=[baseline,a,b];
        state.stored.activeStyleProfile=baseline.id;state.stored.styleProfileByCard={'card:a':a.id,'card:b':b.id};
        view.refresh();await view.syncCard();
        state.key='card:b';await view.syncCard();
        assert.equal(state.stored.activeStyleProfile,b.id);
        if(removePrior)state.stored.styleProfiles=state.stored.styleProfiles.filter(row=>row.id!==baseline.id);
        state.key='card:unbound';await view.syncCard();
        assert.deepEqual(state.snapshot,baseline.snapshot);
        assert.equal(state.stored.activeStyleProfile,removePrior?'':baseline.id);
        assert.equal(field('styleProfileChoice').value,removePrior?'':baseline.id);
    }
});

test('a deleted style is reported without applying a fallback and busy operations do not change settings',async()=>{
    const {state,view,field}=fixture();
    state.stored.styleProfiles=[profile()];state.stored.styleProfileByCard={'card:a':'profile-a'};
    state.stored.artistStrings=[];await view.syncCard();
    assert.equal(state.applied.length,0);assert.match(state.statuses.at(-1)[0],/画师串已删除/);
    assert.throws(()=>assertStyleProfileAvailable(snapshot(),state.stored),/画师串已删除/);
    state.busy=true;field('styleProfileName').value='blocked';await field('styleProfileSave').onclick();
    assert.equal(state.stored.styleProfiles.length,1);
});

test('serialization validates ids and bindings and keeps secrets out of portable profile settings',()=>{
    const stored={styleProfiles:[profile()],styleBindings:{},styleProfileByCard:{'card:a':'profile-a'},activeStyleProfile:'profile-a',apiKey:'secret'};
    stored.styleBindings[styleParameterKey(snapshot())]=snapshot();
    const out=serializeStyleProfiles(stored);
    assert.equal(out.apiKey,undefined);assert.equal(out.styleProfiles[0].snapshot.style.id,artist.id);
    assert.equal(serializeStyleProfiles(out).styleBindings[styleParameterKey(snapshot())].draw.steps,28);
    assert.throws(()=>serializeStyleProfiles({...stored,styleProfiles:[profile(),profile()]}),/重复/);
    assert.throws(()=>serializeStyleProfiles({...stored,styleBindings:{wrong:snapshot()}}),/编号无效/);
    assert.throws(()=>serializeStyleProfiles({...stored,styleProfileByCard:JSON.parse('{"__proto__":"profile-a"}')}),/无效/);
    assert.match(styleProfilesMarkup(),/styleProfileCopy/);
});

test('an asynchronous card application cannot commit a stale card selection or lose the pending switch',async()=>{
    const {state,field}=fixture();
    let release;
    const wait=new Promise(resolve=>release=resolve),applied=[];
    const a=profile(),b=profile('profile-b',snapshot({kind:'reference',id:reference.id}));
    state.stored.styleProfiles=[a,b];state.stored.styleProfileByCard={'card:a':a.id,'card:b':b.id};
    const view=createStyleProfilesView({host:{Option:class{constructor(text,value){this.text=text;this.value=value;}}},field,
        settings:()=>state.stored,save:()=>{},capture:()=>state.snapshot,
        onApply:async(value)=>{if(applied.length===0){applied.push('pending');await wait;}applied.push(value.style.kind);state.snapshot=value;},
        cardKey:()=>state.key,uniqueId:()=>'',confirm:async()=>true,status:()=>{}});
    view.bind();const first=view.syncCard();
    await new Promise(resolve=>setImmediate(resolve));
    state.key='card:b';await view.syncCard();release();await first;
    assert.equal(state.stored.activeStyleProfile,b.id);
    assert.equal(state.snapshot.style.kind,'reference');
    assert.deepEqual(applied,['pending','artist','reference']);
});
