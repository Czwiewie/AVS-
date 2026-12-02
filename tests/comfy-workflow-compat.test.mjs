import assert from 'node:assert/strict';
import test from 'node:test';
import {buildComfyRequest,comfySeedBinding,comfyWorkflowChoices,importComfyWorkflow} from '../src/comfyui.js';

const node=(class_type,inputs)=>({class_type,inputs});
const graph=()=>({
    p:node('CLIPTextEncode',{text:'old positive'}),
    n:node('CLIPTextEncode',{text:'old negative'}),
    k:node('KSampler',{positive:['p',0],negative:['n',0],seed:12,steps:27,cfg:6,sampler_name:'euler',scheduler:'normal'}),
    latent:node('EmptyLatentImage',{width:1024,height:1536,batch_size:1}),
    out:node('SaveImage',{images:['k',0],filename_prefix:'ComfyUI'})
});
const imported=value=>importComfyWorkflow(JSON.stringify(value),'Compatibility fixture');
const prompt={positive:'new woman in a garden',negative:'new exclusion'};
const build=(workflow,seed=42)=>buildComfyRequest(workflow,'tags',prompt,{seed});

test('SD3 binds all three encoder inputs and preserves non-prompt parameters',()=>{
    const source=graph();
    source.p=node('CLIPTextEncodeSD3',{clip_l:'old L',clip_g:'old G',t5xxl:'old T',empty_padding:'none'});
    source.n=node('CLIPTextEncodeSD3',{clip_l:'old negative L',clip_g:'old negative G',t5xxl:'old negative T',empty_padding:'empty_prompt'});
    const workflow=imported(source), before=JSON.stringify(workflow);
    assert.equal(workflow.positive,'["p"]');
    assert.equal(workflow.negative,'["n"]');
    const request=build(workflow), sent=request.body.prompt;
    for (const field of ['clip_l','clip_g','t5xxl']) {
        assert.equal(sent.p.inputs[field],prompt.positive);
        assert.equal(sent.n.inputs[field],prompt.negative);
    }
    assert.equal(sent.p.inputs.empty_padding,'none');
    assert.equal(sent.n.inputs.empty_padding,'empty_prompt');
    assert.equal(sent.k.inputs.seed,42);
    for (const field of ['steps','cfg','sampler_name','scheduler']) assert.equal(sent.k.inputs[field],source.k.inputs[field]);
    assert.deepEqual(sent.latent,source.latent);
    assert.equal(JSON.stringify(workflow),before);
});

test('String processing settings are never prompt slots and a manual binding preserves the other text',()=>{
    for (const [class_type,inputs,expectedKey] of [
        ['StringConcatenate',{string_a:'fixed painting style',string_b:'old scene',delimiter:', '},'string_b'],
        ['StringFunction|pysssss',{action:'append',tidy_tags:'yes',text_a:'fixed style',text_b:'old scene',text_c:''},'text_b']
    ]) {
        const source=graph();
        source.p.inputs.text=['strings',0];
        source.strings=node(class_type,inputs);
        const workflow=imported(source), choices=comfyWorkflowChoices(workflow);
        assert.equal(workflow.positive,'');
        for (const field of ['delimiter','action','tidy_tags']) {
            assert(!choices.positive.some(slot=>slot.id===JSON.stringify(['strings',field])));
        }
        assert(!choices.positive.some(slot=>slot.id==='["strings"]'));
        const sent=build({...workflow,positive:JSON.stringify(['strings',expectedKey])}).body.prompt;
        assert.deepEqual(sent.strings.inputs,{...inputs,[expectedKey]:prompt.positive});
        assert.deepEqual(sent.p.inputs.text,['strings',0]);
    }
});

test('same-node positive and negative strings are bound separately instead of grouped together',()=>{
    const source=graph();
    delete source.p; delete source.n;
    source.loader=node('Efficient Loader',{positive:'old woman',negative:'old exclusion',ckpt_name:'model.safetensors',token_normalization:'none'});
    source.k.inputs.positive=['loader',1];
    source.k.inputs.negative=['loader',2];
    const workflow=imported(source), choices=comfyWorkflowChoices(workflow);
    assert.equal(workflow.positive,'["loader","positive"]');
    assert.equal(workflow.negative,'["loader","negative"]');
    assert(!choices.positive.some(slot=>slot.id==='["loader"]' || slot.id==='["loader","negative"]'));
    const sent=build(workflow).body.prompt;
    assert.deepEqual(sent.loader.inputs,{...source.loader.inputs,positive:prompt.positive,negative:prompt.negative});
});

test('percent prompt aliases replace only explicit markers and retain fixed prefixes and suffixes',()=>{
    const source=graph();
    source.p.inputs.text='fixed style, %prompt%, final quality';
    source.n.inputs.text='fixed exclusion, %negative_prompt%, final exclusion';
    const workflow=imported(source), request=build(workflow);
    assert.equal(workflow.positive,'markers');
    assert.equal(workflow.negative,'markers');
    assert.equal(request.body.prompt.p.inputs.text,'fixed style, '+prompt.positive+', final quality');
    assert.equal(request.body.prompt.n.inputs.text,'fixed exclusion, '+prompt.negative+', final exclusion');
    assert.equal(request.comfy.positive,request.body.prompt.p.inputs.text);
});

test('explicit markers can target a string processor without rewriting its operation or delimiter',()=>{
    const source=graph();
    source.p.inputs.text=['strings',0];
    source.strings=node('StringConcatenate',{string_a:'artist:fixed',string_b:'%prompt%',delimiter:', '});
    const workflow=imported(source), sent=build(workflow).body.prompt;
    assert.equal(workflow.positive,'markers');
    assert.deepEqual(sent.strings.inputs,{string_a:'artist:fixed',string_b:prompt.positive,delimiter:', '});
});

test('one seed is bound automatically while multiple independent seeds keep their original values',()=>{
    const source=graph();
    const single=imported(source);
    assert.equal(single.seed,'["k","seed"]');
    assert(comfyWorkflowChoices(single).seeds.some(slot=>slot.id===single.seed));
    assert.equal(build(single).body.prompt.k.inputs.seed,42);
    source.noise=node('RandomNoise',{noise_seed:93});
    const multiple=imported(source), sent=build(multiple);
    assert.equal(multiple.seed,'');
    assert.equal(comfyWorkflowChoices(multiple).seeds.length,2);
    assert.equal(sent.body.prompt.k.inputs.seed,12);
    assert.equal(sent.body.prompt.noise.inputs.noise_seed,93);
    assert.equal(sent.comfy.seed,undefined);
});

test('a selected seed input is the only numeric seed modified',()=>{
    const source=graph();
    source.noise=node('RandomNoise',{noise_seed:93});
    const workflow={...imported(source),seed:'["noise","noise_seed"]'};
    const sent=build(workflow);
    assert.equal(sent.body.prompt.k.inputs.seed,12);
    assert.equal(sent.body.prompt.noise.inputs.noise_seed,42);
    assert.equal(sent.comfy.seed,42);
    assert.equal(workflow.graph.noise.inputs.noise_seed,93);
});

test('seed markers take priority and replace aliases without overwriting fixed numeric seeds',()=>{
    const source=graph();
    source.noise=node('RandomNoise',{noise_seed:'%seed%'});
    source.other=node('RandomNoise',{noise_seed:'{{seed}}'});
    source.caption=node('PrimitiveString',{value:'%seed%'});
    source.p.inputs.text='fixed style, %prompt%, variant %seed%';
    source.out.inputs.filename_prefix='AVS_%seed%';
    const workflow=imported(source), sent=build(workflow);
    assert.equal(workflow.seed,'markers');
    assert.deepEqual(comfyWorkflowChoices(workflow).seeds.map(slot=>slot.id),['markers']);
    assert.equal(sent.body.prompt.k.inputs.seed,12);
    assert.equal(sent.body.prompt.noise.inputs.noise_seed,42);
    assert.equal(sent.body.prompt.other.inputs.noise_seed,42);
    assert.equal(sent.body.prompt.caption.inputs.value,'42');
    assert.equal(sent.body.prompt.out.inputs.filename_prefix,'AVS_42');
    assert.equal(sent.body.prompt.p.inputs.text,'fixed style, '+prompt.positive+', variant 42');
    assert.equal(sent.comfy.positive,sent.body.prompt.p.inputs.text);
    assert.throws(()=>build({...workflow,seed:''}),/种子占位符/);
});

test('old saved workflows infer only a safe seed binding without mutating history or already built requests',()=>{
    for (const multiple of [false,true]) {
        const source=graph();
        if (multiple) source.noise=node('RandomNoise',{noise_seed:93});
        const old=imported(source);
        delete old.seed;
        const before=JSON.stringify(old), request=build(old,17);
        assert.equal(comfySeedBinding(old),multiple ? '' : '["k","seed"]');
        assert.equal(JSON.stringify(old),before);
        assert.equal(Object.hasOwn(old,'seed'),false);
        assert.equal(request.body.prompt.k.inputs.seed,multiple ? 12 : 17);
        const prepared=JSON.stringify(request.body);
        build(old,99);
        assert.equal(JSON.stringify(request.body),prepared);
    }
});

test('unsupported percent parameters fail before submission and ordinary percent text is kept',()=>{
    for (const marker of ['%width%','%height%','%steps%','%cfg%']) {
        const source=graph(); source.latent.inputs.width=marker;
        assert.throws(()=>imported(source),error=>error.message.includes(marker) && /具体值/.test(error.message));
        const saved=imported(graph()); saved.graph.latent.inputs.width=marker;
        assert.throws(()=>build(saved),/未支持的占位符/);
    }
    const source=graph(); source.p.inputs.text='50% opacity, hand painted';
    assert.doesNotThrow(()=>imported(source));
});

test('ControlNet positive and negative outputs trace independently through known conditioning nodes',()=>{
    const source=graph();
    source.control=node('ControlNetApplyAdvanced',{positive:['p',0],negative:['n',0],strength:0.7});
    source.guidance=node('FluxGuidance',{conditioning:['control',0],guidance:3.5});
    source.zero=node('ConditioningZeroOut',{conditioning:['control',1]});
    source.k.inputs.positive=['guidance',0];
    source.k.inputs.negative=['zero',0];
    const workflow=imported(source), sent=build(workflow).body.prompt;
    assert.equal(workflow.positive,'["p","text"]');
    assert.equal(workflow.negative,'["n","text"]');
    assert.equal(sent.p.inputs.text,prompt.positive);
    assert.equal(sent.n.inputs.text,prompt.negative);
    assert.equal(sent.control.inputs.strength,0.7);
    assert.equal(sent.guidance.inputs.guidance,3.5);
});

test('unknown multi-output conditioning processors remain unbound for manual selection',()=>{
    const source=graph();
    source.multi=node('UnknownMultiConditioning',{positive:['p',0],negative:['n',0],conditioning:['p',0]});
    source.k.inputs.positive=['multi',1]; source.k.inputs.negative=['multi',0];
    const workflow=imported(source);
    assert.equal(workflow.positive,'');
    assert.equal(workflow.negative,'');
    assert.throws(()=>build(workflow),/选择接收正面提示词/);
    const manual={...workflow,positive:'["p","text"]',negative:'["n","text"]'};
    assert.equal(build(manual).body.prompt.p.inputs.text,prompt.positive);
});
