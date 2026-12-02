import assert from 'node:assert/strict';
import test from 'node:test';
import {MODELS} from '../src/api.js';
import {validateReferenceSettings,validateStyleProfileSnapshot,readStyleProfile,serializeStyleProfiles,
    applyBoundStyleParameters,styleParameterKey} from '../src/style-profiles.js';
import {snapshotRecipe,readRecipe,encodeRecipeFile,decodeRecipeFile} from '../src/recipes.js';

const draw={width:832,height:1216,steps:28,scale:5,rescale:0,sampler:'k_euler_ancestral',seed:47,count:2,quality:true};
const settings={sendOriginal:true,naiStyleReference:{strength45:'0.65',fidelity45:'0',strength5:'2.75',fit:'contain'}};
const normalized={sendOriginal:true,naiStyleReference:{strength45:0.65,fidelity45:0,strength5:2.75,fit:'contain'}};
const connection=()=>({imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[0],naiModel:MODELS[0],
    naiReference:{enabled:false,strength45:0.6,fidelity45:0.4,strength5:1.25},referenceSettings:structuredClone(settings),
    imageBase:'https://current-connection.invalid',imageKey:'not-a-portable-key',naiReferenceApproved:true});
const snapshot=()=>({style:{kind:'reference',id:'style-original'},connection:connection(),draw:{...draw}});

test('reference choices survive actual profile snapshot, serialization and restore without connection credentials',()=>{
    const input=snapshot(),value=validateStyleProfileSnapshot(input);
    assert.deepEqual(value.connection.referenceSettings,normalized);
    const store=serializeStyleProfiles({styleProfiles:[{id:'ref-profile',name:'画风原图方案',snapshot:value}],
        styleBindings:{[styleParameterKey(value)]:value},styleProfileByCard:{card:'ref-profile'},activeStyleProfile:'ref-profile'});
    const stored=JSON.stringify(store);
    assert.doesNotMatch(stored,/current-connection|not-a-portable-key|ReferenceApproved|imageBase|imageKey/);
    const restored=readStyleProfile(JSON.parse(stored).styleProfiles[0]);
    assert.deepEqual(restored.snapshot.connection.referenceSettings,normalized);
    assert.deepEqual(JSON.parse(stored).styleBindings[styleParameterKey(value)].connection.referenceSettings,normalized);
    restored.snapshot.connection.referenceSettings.naiStyleReference.strength45=0.2;
    assert.equal(input.connection.referenceSettings.naiStyleReference.strength45,'0.65','restored options do not alias source input');
});

test('NAI recipe snapshots carry the style-image switch, strengths and fit through encode and decode',()=>{
    for(const model of MODELS) {
        const config={...connection(),imageModel:model,naiModel:model};
        const recipe=snapshotRecipe('原图画风配方',config,draw,null);
        assert.deepEqual(recipe.config.referenceSettings,normalized);
        const text=encodeRecipeFile(recipe),restored=decodeRecipeFile(text);
        assert.deepEqual(restored,recipe);
        assert.equal(restored.config.draw.count,undefined);
        assert.doesNotMatch(text,/current-connection|not-a-portable-key|ReferenceApproved|imageBase|imageKey/);
        config.referenceSettings.naiStyleReference.strength5=1.1;
        assert.equal(recipe.config.referenceSettings.naiStyleReference.strength5,2.75);
    }
});

test('expert parameter recipes do not reduce an active original-image style or artist string to a color accent',()=>{
    const sourceStyle={id:'reference-style',name:'上传原图',reference:true,imageId:'source-pixels',
        line:'fine connected eyelid strokes',color:'ivory and blue',light:'soft diffuse light'};
    const artistStyle={name:'锁定画师串',artist:{name:'原串',positive:' 1.2::artist:fixture::, {{scene}}\n',negative:'lowres'},
        color:'palette from wrapper',light:'light from wrapper'};
    for(const style of [sourceStyle,artistStyle]) {
        const original=structuredClone(style);
        const restored=decodeRecipeFile(encodeRecipeFile(snapshotRecipe('只切参数',connection(),draw,style)));
        assert.equal(restored.style,null,'parameter recipes must not replace the active reference or artist with a palette accent');
        assert.deepEqual(restored.config.referenceSettings,normalized);
        assert.deepEqual(style,original,'source image selection and original artist bytes remain unchanged');
    }
    const accent={name:'普通光色补充',color:'muted cobalt',light:'cool reflected light'};
    const restored=decodeRecipeFile(encodeRecipeFile(snapshotRecipe('带光色参数',connection(),draw,accent)));
    assert.deepEqual(restored.style,accent,'ordinary explicit accents remain portable');
});

test('compatible NAI recipes retain drawing preferences without portable relay approval',()=>{
    const config={...connection(),imageProvider:'other',imageModel:'my-nai-model-alias'};
    const recipe=decodeRecipeFile(encodeRecipeFile(snapshotRecipe('兼容线路画风',config,draw,null)));
    assert.equal(recipe.route,'nai-compatible');
    assert.deepEqual(recipe.config.referenceSettings,normalized);
    assert.equal(recipe.config.precise.enabled,false,'the existing character-reference route guard stays intact');
    assert.equal(recipe.config.referenceSettings.naiReferenceApproved,undefined);
});

test('reference-image preference can be preserved for another image protocol without adding NAI-only defaults',()=>{
    const input=snapshot();input.connection={imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2',
        referenceSettings:{sendOriginal:false}};
    const value=validateStyleProfileSnapshot(input);
    assert.deepEqual(value.connection.referenceSettings,{sendOriginal:false});
    assert.equal(Object.hasOwn(value.connection.referenceSettings,'naiStyleReference'),false);
});

test('old profiles and recipes with no reference settings acquire no new default fields',()=>{
    const input=snapshot();delete input.connection.referenceSettings;
    const profile=validateStyleProfileSnapshot(input);
    assert.equal(Object.hasOwn(profile.connection,'referenceSettings'),false);
    assert.deepEqual(validateStyleProfileSnapshot(JSON.parse(JSON.stringify(profile))),profile);
    const config=connection();delete config.referenceSettings;
    const recipe=snapshotRecipe('旧版配方',config,draw,null);
    assert.equal(Object.hasOwn(recipe.config,'referenceSettings'),false);
    assert.deepEqual(decodeRecipeFile(encodeRecipeFile(recipe)),recipe);
});

test('parameter bindings restore reference settings while keeping current seed, count and source style',()=>{
    const current=snapshot();current.draw.seed=21;current.draw.count=4;
    current.connection.referenceSettings={sendOriginal:false};
    const bound=snapshot();bound.draw.steps=32;
    const value=applyBoundStyleParameters(current,bound);
    assert.deepEqual(value.connection.referenceSettings,normalized);
    assert.equal(value.draw.seed,21);assert.equal(value.draw.count,4);assert.equal(value.draw.steps,32);
    assert.deepEqual(value.style,current.style);
});

test('numeric ranges and all fit modes validate without manufacturing absent options',()=>{
    for(const fit of ['contain','cover','balanced']) {
        const input={sendOriginal:false,naiStyleReference:{strength45:' .01 ',fidelity45:0,strength5:'5e0',fit}};
        assert.deepEqual(validateReferenceSettings(input),{sendOriginal:false,naiStyleReference:{strength45:0.01,fidelity45:0,strength5:5,fit}});
    }
    assert.deepEqual(validateReferenceSettings({sendOriginal:true,naiStyleReference:{fidelity45:'1'}}),
        {sendOriginal:true,naiStyleReference:{fidelity45:1}});
    assert.deepEqual(validateReferenceSettings({sendOriginal:false}),{sendOriginal:false});
});

test('malformed booleans and numeric coercion traps are rejected in profile and recipe paths',()=>{
    const invalid=[null,[],{},true,'yes',{sendOriginal:'true'},{sendOriginal:1},{sendOriginal:null},
        {sendOriginal:true,naiStyleReference:null},{sendOriginal:true,naiStyleReference:[]}];
    for(const bad of [null,true,false,'',' ',[],{},NaN,Infinity,'NaN','Infinity','0x1']) {
        invalid.push({sendOriginal:true,naiStyleReference:{strength45:bad}});
        invalid.push({sendOriginal:true,naiStyleReference:{fidelity45:bad}});
        invalid.push({sendOriginal:true,naiStyleReference:{strength5:bad}});
    }
    for(const [key,bad]of [['strength45',0],['strength45',1.01],['strength5',0.009],['strength5',5.01],['fidelity45',-0.001],['fidelity45',1.001],['fit','stretch'],['fit',null],['fit',true]]) {
        invalid.push({sendOriginal:true,naiStyleReference:{[key]:bad}});
    }
    const recipe=snapshotRecipe('验证',connection(),draw,null);
    for(const raw of invalid) {
        assert.throws(()=>validateReferenceSettings(raw),/原图参考|画风参考/);
        assert.throws(()=>validateStyleProfileSnapshot({...snapshot(),connection:{...connection(),referenceSettings:raw}}),/原图参考|画风参考/);
        assert.throws(()=>readRecipe({...recipe,config:{...recipe.config,referenceSettings:raw}}),/原图参考|画风参考/);
    }
});

test('settings reject credential, endpoint, relay approval and prototype fields instead of exporting them',()=>{
    const extras=[{imageBase:'https://relay.invalid'},{apiKey:'secret'},{naiReferenceApproved:true},{relaySupportsReference:true},
        JSON.parse('{"__proto__":{"sendOriginal":true}}')];
    for(const extra of extras) {
        assert.throws(()=>validateReferenceSettings({sendOriginal:true,...extra}),/不允许保存/);
        assert.throws(()=>validateReferenceSettings({sendOriginal:true,naiStyleReference:{...extra}}),/不允许保存/);
    }
    assert.throws(()=>validateReferenceSettings(Object.create({sendOriginal:true})),/格式无效/);
});
