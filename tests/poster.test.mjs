import assert from 'node:assert/strict';
import test from 'node:test';
import {makeImageRequest, planPoster, MODELS} from '../src/api.js';
import {importComfyWorkflow} from '../src/comfyui.js';
import {composePoster,posterCharacter, posterCharacters, posterOptions} from '../src/poster.js';
import {SHOT_ROLE_LIMITS} from '../src/shots.js';

const archived = {character_id:'woman-1',name:'清宵'};
const summary = {
    characters:[archived,{character_id:'woman-2',name:'今汐',active:true},
        {character_id:'blocked',name:'停用人物',blocked:true},{character_id:'man',name:'男角色',sex:'male'}],
    selected:{...archived,identity:{sex:'female'},status:{active:false},
        visual59:{groups:{beauty:{'发色发质':{fact:'浅青色长发'}},scene:{'当前动作':{fact:'正在桥上接伞'}}}},
        ng_items:[{slot:'上身外衣',name:'绣花长外套',wear_state:'worn',design:{fact:'带细银线刺绣的白色外套'}},
            {slot:'装备',name:'雨伞',wear_state:'carried',location:{label:'石桥'}}]}
};

test('poster accepts only the requested admitted female record and omits scene and held objects',()=>{
    assert.deepEqual(posterCharacters(summary),[{id:'woman-1',name:'清宵'},{id:'woman-2',name:'今汐'}]);
    const character = posterCharacter(summary,'woman-1');
    assert.equal(character.facts.beauty['发色发质'],'浅青色长发');
    assert.equal(character.facts.scene,undefined);
    assert.deepEqual(character.worn,[{slot:'上身外衣',name:'绣花长外套',design:'带细银线刺绣的白色外套'}]);
    assert.throws(()=>posterCharacter(summary,'woman-2'),/不可用/);
    assert.throws(()=>posterCharacter({...summary,selected:{...summary.selected,identity:{sex:'male'}}},'woman-1'),/不可用/);
    assert.throws(()=>posterCharacter({...summary,selected:{...summary.selected,status:{detached_from_active_timeline:true}}},'woman-1'),/不可用/);
});

test('worn poster clothing retains visible item and member conditions without importing scene locations',()=>{
    const input={...summary,selected:{...summary.selected,ng_items:[
        {slot:'上身外衣',name:'白色丝绸外套',wear_state:'worn',condition:'damaged',location:{label:'桥边茶室'},
            design:{fact:'银线刺绣的白色丝绸外套'},members:[
                {label:'左袖',wear_state:'worn',condition:'damaged',location:{label:'左前臂'}},
                {label:'右袖',wear_state:'worn',condition:'intact',location:{label:'右前臂'}}]},
        {slot:'装备',name:'雨伞',wear_state:'carried',condition:'wet',location:{label:'手中'}}
    ]}};
    const before=JSON.stringify(input), character=posterCharacter(input,'woman-1');
    assert.deepEqual(character.worn,[{slot:'上身外衣',name:'白色丝绸外套',design:'银线刺绣的白色丝绸外套',condition:'damaged',members:[
        {label:'左袖',wearState:'worn',condition:'damaged'},
        {label:'右袖',wearState:'worn',condition:'intact'}
    ]}]);
    assert.doesNotMatch(JSON.stringify(character),/桥边茶室|左前臂|右前臂|雨伞|接伞|手中/);
    assert.equal(JSON.stringify(input),before);
});

test('partial worn accessories retain each member state so removed pieces are not put back',()=>{
    const input={...summary,selected:{...summary.selected,ng_items:[
        {slot:'耳饰',name:'成对月玉耳坠',wear_state:'partial',condition:'intact',location:{label:'一侧仍佩戴'},
            design:{fact:'细金链连接半透明月玉'},members:[
                {label:'左耳坠',wear_state:'worn',condition:'intact',location:{label:'左耳垂'}},
                {label:'右耳坠',wear_state:'not_worn',condition:'intact',location:{label:'首饰盒'}}]}
    ]}};
    const item=posterCharacter(input,'woman-1').worn[0];
    assert.equal(item.wearState,'partial');
    assert.equal(item.condition,'intact');
    assert.deepEqual(item.members,[
        {label:'左耳坠',wearState:'worn',condition:'intact',location:'左耳垂'},
        {label:'右耳坠',wearState:'not_worn',condition:'intact',location:'首饰盒'}
    ]);
});

test('standalone archive material produces a single full-body poster across image routes',async()=>{
    const workflow=importComfyWorkflow(JSON.stringify({
        '1':{class_type:'CLIPTextEncode',inputs:{text:'positive',clip:['3',1]}},
        '2':{class_type:'CLIPTextEncode',inputs:{text:'negative',clip:['3',1]}},
        '3':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'test.safetensors'}},
        '4':{class_type:'KSampler',inputs:{seed:21,positive:['1',0],negative:['2',0]}},
        '5':{class_type:'SaveImage',inputs:{images:['4',0]}}
    }),'poster fixture');
    const routes=[
        {imageProtocol:'nai',imageModel:MODELS[0],imageProvider:'official'},
        {imageProtocol:'nai',imageModel:MODELS[1],imageProvider:'official'},
        {imageProtocol:'openai',imageModel:'gpt-image-2',otherSize:'1536x1024'},
        {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1',geminiAspect:'3:2'},
        {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0',grokAspect:'3:2'},
        {imageProtocol:'comfy',comfyWorkflow:workflow,comfyPromptMode:'tags'},
        {imageProtocol:'comfy',comfyWorkflow:workflow,comfyPromptMode:'prose'}
    ];
    const character=posterCharacter(summary,'woman-1');
    const fetch=globalThis.fetch;
    let calls=0;
    try {
        globalThis.fetch=async (url,options)=>{
            calls++;
            assert.equal(url,'https://planner.test/v1/chat/completions');
            const [{content:instruction},{content:input}]=JSON.parse(options.body).messages;
            assert.match(instruction,/standalone full-body character poster.*exactly one woman/);
            assert.deepEqual(JSON.parse(input),{character,posterDirections:'浅青色背景'});
            assert.doesNotMatch(input,/今汐|雨伞|石桥|selectedReply/);
            return Response.json({choices:[{message:{content:JSON.stringify({appearance:'long teal hair',
                outfit:'white coat with silver embroidery',pose:'turns slightly to the side',background:'pale teal background'})}}]});
        };
        for (const route of routes) {
            const config={...route,visionBase:'https://planner.test/v1',visionModel:'fixture'};
            const plan=await planPoster(config,'fixture',character,'浅青色背景');
            assert.equal(plan.characters.length,1);
            assert.equal(plan.characters[0].outfit,'white coat with silver embroidery');
            assert.deepEqual(plan.interactions,[]);
            const {connection,draw}=posterOptions(config,{width:1216,height:832,count:4,seed:42});
            assert.equal(draw.count,1);
            const request=makeImageRequest(connection,plan,null,draw);
            assert.match(request.prompt,/Azur Lane/i);
            assert.match(request.prompt,/full[ -]body/);
            assert.match(request.prompt,/pale teal background/);
            assert.doesNotMatch(request.prompt,/桥上接伞/);
            if (route.imageProtocol==='nai') {
                assert.equal(request.body.parameters.width,832);
                assert.equal(request.body.parameters.height,1216);
                assert.equal(request.body.parameters.characterPrompts.length,1);
                assert.match(request.body.parameters.characterPrompts[0].prompt,/white coat with silver embroidery/);
            } else {
                assert.match(request.prompt,/white coat with silver embroidery/);
            }
            if (route.imageProtocol==='openai') assert.equal(request.body.size,'1024x1536');
        }
        assert.equal(calls,routes.length);
    } finally { globalThis.fetch=fetch; }
});

test('poster composition preserves tail footwear, jewelry and material details beyond the old 600-character cut',async()=>{
    const outfit='White silk outer robe with fine woven cloud motifs and a pale lavender lining. '.repeat(10)+
        'Footwear: lavender pointed heels in soft calfskin with a silver heel cap and tiny moon clasp. '+
        'Accessories: translucent moon-jade earrings on delicate gold links.';
    assert(outfit.length>600 && outfit.length<SHOT_ROLE_LIMITS.outfit);
    const fields={appearance:'long black hair, expressive silver eyes',outfit,background:'quiet decorative backdrop'};
    assert.equal(composePoster(fields).characters[0].outfit,outfit);
    const routes=[...MODELS.map(imageModel=>({imageProtocol:'nai',imageModel})),
        {imageProtocol:'openai',imageModel:'gpt-image-2'},
        {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},
        {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'}];
    const originalFetch=globalThis.fetch;
    try {
        globalThis.fetch=async()=>Response.json({choices:[{message:{content:JSON.stringify(fields)}}]});
        for (const config of routes) {
            const plan=await planPoster({...config,visionBase:'https://poster.test/v1',visionModel:'test'},
                'test-key',{name:'月婵',facts:{}},'');
            assert.equal(plan.characters[0].outfit,outfit);
            const request=makeImageRequest(config,plan,null,{seed:7});
            const transmitted=config.imageProtocol==='nai' ? request.body.parameters.characterPrompts[0].prompt : request.prompt;
            assert.match(transmitted,/soft calfskin with a silver heel cap/);
            assert.match(transmitted,/translucent moon-jade earrings on delicate gold links/);
        }
    } finally {globalThis.fetch=originalFetch;}
});

test('poster composition rejects oversized outfits while keeping other field limits unchanged',()=>{
    const fields={appearance:'a'.repeat(1400),outfit:'x'.repeat(SHOT_ROLE_LIMITS.outfit),
        pose:'p'.repeat(400),expression:'e'.repeat(400),background:'b'.repeat(400),lighting:'l'.repeat(400)};
    const plan=composePoster(fields);
    assert.equal(plan.characters[0].outfit.length,SHOT_ROLE_LIMITS.outfit);
    assert.equal(plan.characters[0].positive.length,1300);
    assert.equal(plan.characters[0].pose.length,240);
    assert.equal(plan.characters[0].expression.length,240);
    assert.equal(plan.shot.lighting.length,240);
    assert.throws(()=>composePoster({...fields,outfit:fields.outfit+'x'}),/海报穿搭描述超过 1600 字符.*精简.*配饰.*鞋履/);
});
