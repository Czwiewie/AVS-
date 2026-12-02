import assert from 'node:assert/strict';
import test from 'node:test';
import {compileImagePrompt, makeImageRequest, searchFandom} from '../src/api.js';
import {prepareIdentityRoles} from '../src/identity.js';
import {adaptedDrawingCard, configuredFandomWorks, fandomResponse, mergeFandomLooks, readDrawingCanon, scopeFandom} from '../src/fandom.js';

const story = '清宵把伞收好，靠在门边。';
const card = {name:'清宵',avatar:'qing.png',data:{description:'《鸣潮》\n性别：女',
    scenario:'玄方城的剑修',extensions:{world:'旁书'},character_book:{entries:[
        {keys:['清宵'],content:'清宵的袖口有青色边缘。'},
        {keys:['不在场'],content:'本轮无关的别人的衣服。'}
    ]}}};
const canon = {cards:[{name:'清宵',scenario:'玄方城',description:'《鸣潮》\n性别：女',notes:'',tags:[]}],lore:[]};
const cite = 'https://game.example/characters/qingxiao';
const result = {workIndex:1,sceneName:'清宵',quote:'清宵把伞收好',name:'清宵',romanName:'Qingxiao',
    work:'Wuthering Waves',workLabel:'鸣潮',workEvidence:'玄方城',originalGender:'female',
    source:cite,compatible:true,features:'Cool blue hair'};
const searched = (...characters)=>({output:[{type:'web_search_call',status:'completed'},
    {type:'message',content:[{type:'output_text',text:JSON.stringify({characters}),
        annotations:[{type:'url_citation',url:cite}]}]}]});
const game = {selected:true,title:'鸣潮',url:'https://game.example/works/wuthering-waves',characters:'清宵、今汐'};
const catalog = {enabled:true,works:{game,novel:{selected:false,title:'另一部作品'}}};
const {works} = configuredFandomWorks(catalog);

test('reads the card and relevant linked lore before planning',async ()=>{
    const ctx = {characters:[card],characterId:0,loadWorldInfo:async name=>{
        assert.equal(name,'旁书');
        return {entries:{0:{key:['清宵'],content:'她现在把长剑留在书房。'},
            1:{key:['清宵'],content:'已停用旧设',disable:true}}};
    }};
    const source = {visualText:story,speaker:'清宵'};
    const local = await readDrawingCanon(ctx,{},source,new AbortController().signal);
    assert.match(local.cards[0].description,/鸣潮/);
    assert.deepEqual(local.lore,['清宵的袖口有青色边缘。','她现在把长剑留在书房。']);
    assert(adaptedDrawingCard({...local,lore:['本卡为男变女改编。']}));
});

test('each selected type requires a title; optional hints are scoped to that type',()=>{
    assert.deepEqual(configuredFandomWorks(true).works,[]);
    assert.deepEqual(configuredFandomWorks({...catalog,enabled:false}).works,[]);
    assert.deepEqual(works,[{type:'game',title:game.title,url:game.url,characters:game.characters}]);
    assert.match(configuredFandomWorks({enabled:true,works:{game:{...game,title:'   '}}}).issue,/游戏作品的作品名称/);
    assert.deepEqual(configuredFandomWorks({enabled:true,works:{game:{selected:true,title:'鸣潮'}}}).works,
        [{type:'game',title:'鸣潮',url:'',characters:''}]);
    const multi = configuredFandomWorks({enabled:true,works:{game,novel:{selected:true,title:'另一部作品'}}});
    assert.deepEqual(multi.works.map(work=>work.type),['game','novel']);
});

test('uses the visual model with configured work scope, required citations and the current scene',async ()=>{
    assert.equal(fandomResponse(searched(result),story,canon,works).length,1);
    assert.equal(fandomResponse(searched({...result,workEvidence:'鸣潮'}),story,{cards:[],lore:[]},works).length,1);
    assert.deepEqual(fandomResponse(searched({...result,workIndex:2}),story,canon,works),[]);
    assert.deepEqual(fandomResponse(searched({...result,work:'Other Game',workLabel:'其他游戏'}),story,canon,works),[]);
    assert.deepEqual(fandomResponse(searched({...result,originalGender:'male'}),story,canon,works),[]);
    assert.deepEqual(fandomResponse(searched({...result,workEvidence:'不存在的世界'}),story,canon,works),[]);
    assert.deepEqual(fandomResponse(searched({...result,source:'https://elsewhere.example/role'}),story,canon,works),[]);
    assert.deepEqual(fandomResponse(searched({...result,sceneName:'今汐',quote:'今汐'}),story,canon,works),[]);
    assert.deepEqual(fandomResponse(searched(result),story,{...canon,cards:[{...canon.cards[0],description:'性别：男'}]},works),[]);
    const adaptation = {...result,workIndex:2,work:'Wuthering Waves manga'};
    assert.deepEqual(fandomResponse(searched(result,adaptation),story,canon,[...works,{...works[0],type:'comic'}]),[]);
    const old=globalThis.fetch;
    try {
        globalThis.fetch=async (url,options)=>{
            assert.equal(url,'https://search.example/v1/responses');
            const payload=JSON.parse(options.body);
            assert.equal(payload.tools[0].type,'web_search');
            assert.equal(payload.model,'prompt-model');
            const input = JSON.parse(payload.input[1].content);
            assert.deepEqual(input.works,[{...works[0],workIndex:1}]);
            assert.equal(input.visible,story);
            assert.equal(input.canon.cards[0].scenario,'玄方城');
            return Response.json(searched(result));
        };
        const connection={visionBase:'https://search.example/v1/chat/completions',visionKey:'token',
            visionModel:'prompt-model',fandomSearchModel:'search-model'};
        const found=await searchFandom(connection,canon,{visualText:story},undefined,works,new AbortController().signal);
        const looks=mergeFandomLooks([],found);
        const role={id:'p1',archiveId:looks[0].id,evidence:'清宵',positive:'a woman with a folded umbrella'};
        const draft=prepareIdentityRoles({base:'A stone hall',characters:[role]},looks,{visualText:story},true);
        assert.match(draft.characters[0].positive,/Qingxiao \(Wuthering Waves\)/);
        assert.equal(scopeFandom(draft,works).characters[0].positive,draft.characters[0].positive);
        assert.equal(scopeFandom(draft,[{...works[0],type:'comic'}]).characters[0].positive,'a woman with a folded umbrella');
        assert.equal(scopeFandom(draft).characters[0].positive,'a woman with a folded umbrella');
        assert.equal(scopeFandom({...draft,characters:[{...draft.characters[0],imageToken:'portrait'}]}).characters[0].imageToken,undefined);
    } finally { globalThis.fetch=old; }
});

const plan={base:'Rainy stone gate',characters:[{positive:'a short-haired woman',negative:''}],negative:''};
const wash={reference:true,line:'dry broken ink lines',color:'cool blue',light:'soft backlight',
    rendering:'layered washes and rough paper',composition:'open low-detail areas'};
const cel={...wash,line:'clean uniform black contours',rendering:'flat cel shadows',composition:'sharp central contrast'};
const blob=new Blob(['fixture'],{type:'image/png'});
const reference={image:{type:'image/png',data:'AA==',blob}};
const image={subject:1,image:{type:'image/png',data:'AA==',blob},naiData:'character-data'};

test('full styles produce different prompts even with the same color and light',()=>{
    for (const protocol of ['nai','openai','grok','gemini','comfy']) {
        const first=compileImagePrompt(protocol,plan,wash);
        const second=compileImagePrompt(protocol,plan,cel);
        assert.match(first.base,/layered washes and rough paper/);
        assert.match(first.base,/open low-detail areas/);
        assert.doesNotMatch(first.base,/Azur Lane/);
        assert.notEqual(first.base,second.base);
    }
});

test('native image requests keep the style reference separate from character references',()=>{
    const gpt=makeImageRequest({imageProtocol:'openai',imageModel:'gpt-image-2'},plan,wash,{},[image],reference);
    assert.equal(gpt.path,'/images/edits');
    assert.equal(gpt.body.getAll('image[]').length,2);
    assert.match(gpt.prompt,/image 2 supplies illustration technique only/);
    const nano=makeImageRequest({imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},plan,wash,{},[],reference);
    assert.equal(nano.styleImage,true);
    assert.equal(nano.path,'/interactions');
    assert.deepEqual(nano.body.input.slice(1),[{type:'image',mime_type:'image/png',data:'AA=='},
        {type:'text',text:'The preceding image is only a style reference.'}]);
    assert.match(nano.prompt,/layered washes/);
    const settings={enabled:true,strength45:0.6,fidelity45:0.4,strength5:1.25};
    for (const model of ['nai-diffusion-4-5-full','nai-diffusion-5-full']) {
        const nai=makeImageRequest({imageProtocol:'nai',imageModel:model,naiModel:model,imageProvider:'official',naiReference:settings},
            plan,wash,{},[image],{naiData:'style-data',options:settings});
        assert.deepEqual(nai.body.parameters.director_reference_images,['character-data','style-data']);
        assert.deepEqual(nai.body.parameters.director_reference_descriptions.map(item=>item.caption.base_caption),['character','style']);
    }
});
