import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizeScenePlan} from '../src/planning.js';
import {SHOT_ROLE_LIMITS} from '../src/shots.js';
import {makeImageRequest,MODELS} from '../src/api.js';

const outfit=[
    'A fitted white silk robe with a pale lavender lining and fine woven cloud motifs.',
    'The shoulder panels overlap beneath a narrow silver clasp, with a thin gauze sleeve falling from each upper arm.',
    'The waist is wrapped in a lilac silk sash with two flat folds and a small jade fastening.',
    'The skirt panels remain light and fluid, with a narrow embroidered border and a clean asymmetric hem.',
    'Fine thread follows each flower petal, while the plain silk stays smooth between the motifs.',
    'Footwear: pale lavender pointed heels with a silver heel cap and a tiny moon clasp.',
    'Accessories: translucent moon-jade earrings suspended from fine gold links.'
].join(' ');
const makePlan=value=>({base:'one woman in a quiet pavilion',sourceQuote:'月婵站在亭内。',
    shot:{framing:'full body',focus:'her face, complete outfit, earrings and shoes'},interactions:[],
    characters:[{id:'p1',positive:'long black hair, expressive silver eyes',outfit:value,
        pose:'standing beside a carved screen',expression:'quiet smile',gaze:'looking toward the viewer'}]});
const normalize=value=>normalizeScenePlan(makePlan(value),'月婵站在亭内。',6);
const tail='translucent moon-jade earrings suspended from fine gold links';
const shoe='pale lavender pointed heels with a silver heel cap';
const workflow={name:'outfit fixture',graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:'old'}},
    '2':{class_type:'CLIPTextEncode',inputs:{text:'old negative'}}},positive:'["1","text"]',negative:'["2","text"]'};

test('structured outfit preserves detailed garments, footwear and jewelry beyond 280 characters',()=>{
    assert(outfit.length>280 && outfit.length<SHOT_ROLE_LIMITS.outfit);
    const plan=normalize(outfit);
    assert.equal(plan.characters[0].outfit,outfit);
    assert(plan.characters[0].outfit.includes(tail));
    assert(plan.characters[0].outfit.includes(shoe));
    assert.equal(normalize('  white silk robe\n  with silver earrings  ').characters[0].outfit,
        'white silk robe with silver earrings');
});

test('oversized outfit descriptions fail explicitly instead of silently dropping the final details',()=>{
    const atLimit='a'.repeat(SHOT_ROLE_LIMITS.outfit);
    assert.equal(normalize(atLimit).characters[0].outfit,atLimit);
    assert.throws(()=>normalize(atLimit+'x'),/穿搭描述超过 1600 字符.*精简.*配饰.*鞋履/);
    assert.throws(()=>normalize('white silk robe, '+outfit.repeat(4)),/穿搭描述超过/);
});

test('footwear and jewelry reach actual request fields across every image protocol and artist mode',()=>{
    const routes=[
        ...MODELS.map(imageModel=>({imageProtocol:'nai',imageModel})),
        {imageProtocol:'openai',imageModel:'gpt-image-2'},
        {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},
        {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'},
        {imageProtocol:'comfy',comfyWorkflow:workflow,comfyPromptMode:'tags'},
        {imageProtocol:'comfy',comfyWorkflow:workflow,comfyPromptMode:'prose'}
    ];
    const artist={name:'固定串',positive:'artist:example, {{scene}}',negative:'bad anatomy',mode:'raw'};
    for (const config of routes) for (const style of [null,{artist}]) {
        const request=makeImageRequest(config,normalize(outfit),style,{seed:3});
        const transmitted=config.imageProtocol==='nai'
            ? request.body.parameters.characterPrompts[0].prompt
            : config.imageProtocol==='comfy' ? request.body.prompt['1'].inputs.text : request.prompt;
        assert(transmitted.includes(tail),config.imageProtocol+' jewelry');
        assert(transmitted.includes(shoe),config.imageProtocol+' footwear');
    }
});

test('long outfit capacity does not expand action, expression or gaze fields',()=>{
    const raw=makePlan(outfit);
    raw.characters[0].pose='p'.repeat(400);
    raw.characters[0].expression='e'.repeat(400);
    raw.characters[0].gaze='g'.repeat(400);
    const plan=normalizeScenePlan(raw,raw.sourceQuote,6);
    for (const key of ['pose','expression','gaze']) assert.equal(plan.characters[0][key].length,280);
    assert.equal(plan.characters[0].outfit,outfit);
});
