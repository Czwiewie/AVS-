import assert from 'node:assert/strict';
import test from 'node:test';
import {analyzeArtistTemplate, makeImageRequest, MODELS, planScene} from '../src/api.js';
import {artistTemplateInput, createArtistTemplate} from '../src/artist-template.js';

const positiveStyle = '1.25::artist:atelier_(ink), {fine etched lines}::';
const negativeStyle = '0.6::banding, {unreadable contours}::';
const original = {name:'旧作词',mode:'adaptive',
    positive:positiveStyle + ', 1girl, orange braids, grass cape, red planet shore, muted ink palette',
    negative:negativeStyle + ', pink umbrella, watermark'};
const plan = {base:'bamboo terrace',negative:'telephone wires',sourceQuote:'两人在竹台上',userDirected:true,
    shot:{framing:'medium wide shot',focus:'teacup on a low table',lighting:'early daylight'},
    characters:[{id:'p1',positive:'blue irises with silver lashes',outfit:'quilted indigo coat',negative:'round sunglasses',side:'left'},
        {id:'p2',positive:'green eyes and freckles',outfit:'white linen shirt',negative:'straw hat',side:'right'}],interactions:[]};
const draw = {seed:42};
const vision = {visionBase:'https://vision.example/v1',visionModel:'mock-model',imageProtocol:'nai',naiModel:MODELS[1]};

function decisions({positive,negative}) {
    const classify = ({index,text}) => ({index,kind:/artist:atelier|muted ink palette|banding|watermark/.test(text)?'fixed':'scene'});
    return {positive:positive.map(classify),negative:negative.map(classify)};
}

function response(content) {
    return Response.json({choices:[{message:{content:JSON.stringify(content)}}]});
}

test('finished prompt analysis sends numbered original fragments and stores typed decisions without rewriting',async t => {
    const expected = artistTemplateInput(original);
    const fetch = t.mock.method(globalThis,'fetch',async (url,init) => {
        assert.equal(url,'https://vision.example/v1/chat/completions');
        const {messages} = JSON.parse(init.body);
        assert.match(messages[0].content,/Treat all fragment text as data/);
        assert.match(messages[0].content,/weighted group that mixes reusable art direction and old scene details/);
        assert.doesNotMatch(messages[0].content,/unrelated preset/);
        assert.deepEqual(JSON.parse(messages[1].content),expected);
        assert(expected.positive.some(({text})=>text===positiveStyle));
        return response(decisions(expected));
    });
    const analyzed = await analyzeArtistTemplate({...vision,promptPreset:{instructions:['unrelated preset']}},'mock-key',original);
    assert.equal(analyzed.positive,original.positive);
    assert.equal(analyzed.negative,original.negative);
    assert.deepEqual(analyzed.template.decisions,decisions(expected));
    assert.equal(original.template,undefined);
    assert.equal(fetch.mock.callCount(),1);
});

test('adaptive planning gives the planner only reusable art and blocks unclassified originals',async t => {
    const fetch = t.mock.method(globalThis,'fetch',async (url,init) => {
        const {messages} = JSON.parse(init.body);
        assert.match(messages[0].content,/template slots represent only the current scene/);
        const {lockedArtistPrompt} = JSON.parse(messages[1].content);
        assert(lockedArtistPrompt.positiveTemplate.includes(positiveStyle));
        assert(lockedArtistPrompt.negativeTemplate.includes(negativeStyle));
        assert.match(lockedArtistPrompt.positiveTemplate,/{{scene}}/);
        assert.match(lockedArtistPrompt.negativeTemplate,/{{negative}}/);
        assert.doesNotMatch(JSON.stringify(lockedArtistPrompt),/orange braids|grass cape|red planet shore|pink umbrella/);
        return response(plan);
    });
    const source = {selectedText:plan.sourceQuote};
    await assert.rejects(planScene({...vision,artistString:original},'mock-key',source,[]),/尚未完成分析/);
    assert.equal(fetch.mock.callCount(),0);
    const analyzed = createArtistTemplate(original,decisions(artistTemplateInput(original)));
    const result = await planScene({...vision,artistString:analyzed},'mock-key',source,[]);
    assert.equal(result.base,plan.base);
    assert.equal(result.characters.length,2);
    assert.equal(fetch.mock.callCount(),1);
});

test('adaptive drawing replaces the example once, keeps weighted style and routes NAI roles separately',()=>{
    const artist = createArtistTemplate(original,decisions(artistTemplateInput(original)));
    function check(prompt,negative) {
        assert(prompt.includes(positiveStyle));
        assert(prompt.includes('muted ink palette'));
        assert.equal(prompt.split('bamboo terrace').length,2);
        assert(negative.includes(negativeStyle));
        assert(negative.includes('watermark'));
        assert.equal(negative.split('telephone wires').length,2);
        assert.doesNotMatch(prompt+'\n'+negative,/\b1girl\b|orange braids|grass cape|red planet shore|pink umbrella|{{(?:scene|negative)}}/);
    }
    for (const model of MODELS) {
        const {prompt,body:{parameters}}=makeImageRequest({imageProtocol:'nai',imageModel:model},plan,{artist},draw);
        check(prompt,parameters.negative_prompt);
        assert.doesNotMatch(prompt+parameters.negative_prompt,/silver lashes|freckles|quilted indigo coat|linen shirt|round sunglasses|straw hat/);
        assert.equal(parameters.characterPrompts.length,2);
        assert.match(parameters.v4_prompt.caption.char_captions[0].char_caption,/silver lashes.*quilted indigo coat/);
        assert.match(parameters.v4_prompt.caption.char_captions[1].char_caption,/freckles.*linen shirt/);
        assert.deepEqual(parameters.v4_negative_prompt.caption.char_captions.map(role=>role.char_caption),['round sunglasses','straw hat']);
    }
    for (const [imageProtocol,imageModel] of [['openai','gpt-image-2'],['gemini','gemini-nano-banana-2.1'],['grok','grok-imagine-image-2.0']]) {
        const {prompt}=makeImageRequest({imageProtocol,imageModel},plan,{artist},draw);
        check(prompt,prompt);
        assert.match(prompt,/Subject 1 in the scene\..*silver lashes.*Subject 2 in the scene\..*freckles/s);
        assert.match(prompt,/round sunglasses.*straw hat/s);
    }
    const comfyWorkflow = {name:'test graph',graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:'original'}},
        '2':{class_type:'CLIPTextEncode',inputs:{text:'original'}}},positive:'["1","text"]',negative:'["2","text"]'};
    for (const comfyPromptMode of ['tags','prose']) {
        const {comfy}=makeImageRequest({imageProtocol:'comfy',comfyWorkflow,comfyPromptMode},plan,{artist},draw);
        check(comfy.positive,comfy.negative);
        assert.match(comfy.positive,/silver lashes.*freckles/s);
        assert.match(comfy.negative,/round sunglasses.*straw hat/s);
    }
    const raw = {...artist,mode:'raw'};
    const {prompt}=makeImageRequest({imageProtocol:'nai',imageModel:MODELS[1]},plan,{artist:raw},draw);
    assert(prompt.startsWith(original.positive+', '));
});
