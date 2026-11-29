import assert from 'node:assert/strict';
import test from 'node:test';
import {makeImageRequest,MODELS,planScene,SAMPLERS} from '../src/api.js';
import {suggestedIdentity} from '../src/identity.js';
import {workshopPanel} from '../src/panel.js';
import {DRAW_BRIEF_FIELDS,readDrawBrief} from '../src/planning.js';
import {optionalLooks} from '../src/scene.js';

const target = {index:0, latest:true, selectedText:'今汐在热闹的茶馆端起青瓷茶杯。',
    focus:'看清茶杯'};
const identity = {...suggestedIdentity('今汐'),type:'fan',imageToken:'original-reference'};
const archive = [{id:'jinhsi_id',name:'今汐',identity,facts:{},items:[]}];
const routes = [
    {imageProtocol:'nai',imageModel:MODELS[0],imageProvider:'official'},
    {imageProtocol:'nai',imageModel:MODELS[1],imageProvider:'official'},
    {imageProtocol:'openai',imageModel:'gpt-image-2'},
    {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},
    {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'}
].map(route=>({...route,visionModel:'test',visionBase:'https://vision.test/v1',
    promptPreset:{instructions:['Keep the teahouse described in the source.']}}));
const brief = {works:' 鸣潮 ',characters:'今汐、旅人',women:'今汐留短黑发，穿黑色雨衣',men:'旅人穿深灰大衣',
    scene:'改成两人在雨中道别',focus:'她握住伞时的犹豫',minor:'远处街景一笔带过',omit:'忽略茶杯和围观者'};
const planResult = {
    base:'a deserted walkway in the rain, two people parting, softened buildings in the distance',
    sourceQuote:'',
    shot:{framing:'medium close shot',camera:'eye level',layout:'woman sharp at left and man at right',
        focus:'tense fingers gripping the umbrella handle',lighting:'soft rainy backlight'},
    interactions:[],
    characters:[
        {id:'p1',positive:'woman with short black hair',outfit:'black raincoat',side:'left',
            archiveId:'jinhsi_id',evidence:'今汐',identityOverride:'appearance'},
        {id:'p2',positive:'male traveler',outfit:'charcoal overcoat',side:'right'}
    ],
    negative:'teacup, crowd'
};

test('the questionnaire exposes all eight optional fields and drops empty or unrelated data',()=>{
    const form = workshopPanel(SAMPLERS).match(/<form class="studio-brief-form"[\s\S]*?<\/form>/)[0];
    for (const [key,{label,max}] of Object.entries(DRAW_BRIEF_FIELDS)) {
        assert(form.includes(label));
        assert(form.includes('name="'+key+'" maxlength="'+max+'"'));
    }
    assert.doesNotMatch(form,/\brequired\b/);
    assert.match(form,/<button class="studio-primary" type="submit">开始生成<\/button>/);
    assert.deepEqual(readDrawBrief({works:'  鸣潮  ',men:' ',scene:123,irrelevant:'no'}),{works:'鸣潮'});
});

test('overrides and refined visual details reach every supported image adapter',async ()=>{
    let calls=0;
    globalThis.fetch=async (url,options)=>{
        calls++;
        assert.equal(url,'https://vision.test/v1/chat/completions');
        const {messages} = JSON.parse(options.body);
        const input = JSON.parse(messages[1].content);
        assert.deepEqual(input.drawingBrief,{...brief,works:'鸣潮'});
        assert.equal(input.selectedReply,target.selectedText);
        assert.match(messages[0].content,/highest-priority directions for scene content and visual emphasis/);
        assert.match(messages[0].content,/above selectedReply, requestedFocus, archives, prior scenes and preset guidance/);
        assert.match(messages[0].content,/Translate vague or figurative wishes into concrete visible decisions/);
        assert.match(messages[0].content,/Omit takes precedence/);
        return Response.json({choices:[{message:{content:JSON.stringify(planResult)}}]});
    };
    for (const route of routes) {
        const plan = await planScene(route,'fixture',target,archive,undefined,brief);
        assert.equal(plan.sourceQuote,'');
        assert.equal(plan.characters[0].drawIdentity.romanName,'Jinhsi');
        assert.equal(plan.characters[0].useReferenceImage,false);
        const request = makeImageRequest(route,plan,null,{seed:7});
        assert.match(request.prompt,/walkway in the rain/);
        assert.match(request.prompt,/tense fingers gripping the umbrella handle/);
        assert.doesNotMatch(request.prompt,/character focal point|sharpest contrast on the face/);
        if (route.imageProtocol!=='nai') assert.match(request.prompt,/specified visual focus/);
        const characters = request.body.parameters?.characterPrompts?.map(person=>person.prompt).join(' ') ?? request.prompt;
        assert.match(characters,/short black hair.*black raincoat.*charcoal overcoat/s);
        assert.doesNotMatch(characters,/silver-white hair|茶馆|看清茶杯/);
        assert.match(request.body.parameters?.negative_prompt ?? request.prompt,/teacup, crowd/);
    }
    assert.equal(calls,routes.length);
});

test('role swaps suppress old identity links and empty input retains ordinary source behavior',async ()=>{
    const [route] = routes;
    let withBrief = true;
    globalThis.fetch=async (_,options)=>{
        const {messages} = JSON.parse(options.body);
        const input = JSON.parse(messages[1].content);
        assert.equal(Object.hasOwn(input,'drawingBrief'),withBrief);
        const role = {...planResult.characters[0],identityOverride:'replace'};
        return Response.json({choices:[{message:{content:JSON.stringify({...planResult,characters:[role]})}}]});
    };
    const override = await planScene(route,'fixture',target,archive,undefined,{characters:'以原创旅者替换今汐'});
    assert.equal(override.characters[0].identity,undefined);
    withBrief=false;
    const normal = await planScene(route,'fixture',target,archive,undefined,{works:'   '});
    assert.equal(normal.characters[0].useReferenceImage,true);
    assert.equal(normal.characters[0].identity.imageToken,'original-reference');
    assert.match(makeImageRequest(route,normal,null,{seed:7}).prompt,/character focal point/);
});

test('a role explicitly supplied by the user can use a matching archive outside the reply',async ()=>{
    const textOnly = {index:0,selectedText:'店门关上了。'};
    const bridge = {async fullInspector(){return {runtime:{},characters:[{character_id:'jinhsi_id',name:'今汐',active:true}]};}};
    const found = await optionalLooks(bridge,textOnly,{jinhsi_id:identity},true,1800,{characters:'今汐'});
    assert.deepEqual(found.map(item=>item.id),['jinhsi_id']);
    globalThis.fetch=async ()=>Response.json({choices:[{message:{content:JSON.stringify({
        ...planResult,characters:[{...planResult.characters[0],identityOverride:undefined}]
    })}}]});
    const plan = await planScene(routes[0],'fixture',textOnly,found,undefined,{characters:'今汐'});
    assert.equal(plan.characters[0].useReferenceImage,true);
});
