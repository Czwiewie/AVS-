import assert from 'node:assert/strict';
import test from 'node:test';
import {readArtistString,ARTIST_PROMPT_LIMIT} from '../src/anime-art.js';
import {makeImageRequest,planScene,planComic,planPoster,rewriteScene,MODELS,SAMPLERS} from '../src/api.js';
import {comicSpec} from '../src/comics.js';
import {workshopPanel} from '../src/panel.js';
import {ARTIST_SOURCES, artistSourceFor, decodeArtistFile} from '../src/artist-sources.js';

const artist = readArtistString({
    name:'青色厚涂',
    positive:'1.25::artist:sample_(studio), {fine lineart}::, watercolor painting',
    negative:'[oversaturated], 0.6::flat shadows::'
});
const style = {name:artist.name,artist,color:'cool blue',light:'soft backlight'};
const draw = {seed:73,quality:true};
const scene = {
    sourceQuote:'今汐在桥上',
    userDirected:true,
    base:'quiet riverside bridge',
    negative:'modern signage',
    shot:{framing:'medium shot',focus:'a paper lantern on the railing',lighting:'dusk'},
    characters:[
        {id:'p1',positive:'silver hair, red coat',negative:'glasses',side:'left'},
        {id:'p2',positive:'black hair, dark cloak',negative:'hat',side:'right'}
    ],
    interactions:[]
};

test('the artist library accepts valid raw strings and exposes a drawing switch',()=>{
    assert.deepEqual(readArtistString({...artist,unused:'ignored'}),artist);
    assert.throws(()=>readArtistString({name:'无内容',positive:'  '}),/名称和正面词/);
    assert.throws(()=>readArtistString({name:'超长输入',positive:'x'.repeat(ARTIST_PROMPT_LIMIT+1)}),/上限/);
    const panel=workshopPanel(SAMPLERS);
    for (const field of ['artistChoice','artistManage','artistEdit','artistName','artistPositive',
        'artistNegative','artistSave','artistUpdate','artistDelete']) {
        assert.equal(panel.split('data-field="'+field+'"').length,2,field);
    }
});

test('the outside shortcut follows the current model and source entries link directly to public pages',()=>{
    assert.equal(artistSourceFor('nai',MODELS[0]),ARTIST_SOURCES.v45);
    assert.equal(artistSourceFor('nai',MODELS[1]),ARTIST_SOURCES.v5);
    for (const protocol of ['openai','gemini','grok']) {
        assert.equal(artistSourceFor(protocol,MODELS[1]),ARTIST_SOURCES.gallery);
    }
    const panel=workshopPanel(SAMPLERS);
    assert.match(panel,/<a [^>]*data-field="artistBrowse"[^>]*target="_blank"[^>]*rel="noopener noreferrer">选择画师串<\/a>/);
    for (const {href} of Object.values(ARTIST_SOURCES)) {
        assert.equal(new URL(href).protocol,'https:');
        assert(panel.includes('href="'+href+'" target="_blank" rel="noopener noreferrer"'));
    }
    assert.match(panel,/<input data-field="artistImport" type="file" accept="\.txt,\.json,text\/plain,application\/json"/);
});

test('TXT and JSON imports make validated editor drafts and preserve weighted tags',()=>{
    const file = '\uFEFF'+artist.positive+'\n';
    assert.deepEqual(decodeArtistFile('我的画师串.TXT',file),{name:'我的画师串',positive:artist.positive+'\n',negative:''});
    assert.deepEqual(decodeArtistFile('画师串.json',JSON.stringify({...artist,id:'ignore-id',key:'ignore-key'})),artist);
    assert.deepEqual(decodeArtistFile('柏宝绘画师串.json',JSON.stringify({name:artist.name,prompt:artist.positive,
        negative:artist.negative,enabled:true})),artist);
    assert.deepEqual(decodeArtistFile('双字段.json',JSON.stringify({...artist,prompt:'ignored fallback'})),artist);
    const spaced=' 1.2::artist:sample::, {{scene}}, fine lineart\n';
    assert.equal(decodeArtistFile('原文.json',JSON.stringify({name:'原文',prompt:spaced})).positive,spaced);
    assert.throws(()=>decodeArtistFile('串.csv','test'),/TXT 或 JSON/);
    assert.throws(()=>decodeArtistFile('串.json','{'),/JSON 格式不正确/);
    assert.throws(()=>decodeArtistFile('串.json','{"name":"示例","positive":"x","negative":3}'),/可选负面词/);
    assert.throws(()=>decodeArtistFile('串.json','{"name":"示例","positive":3,"prompt":"fallback"}'),/正面词/);
    assert.throws(()=>decodeArtistFile('多串.json',JSON.stringify([artist])),/画师串 JSON/);
    assert.throws(()=>decodeArtistFile('空串.txt',' '),/名称和正面词/);
    assert.throws(()=>decodeArtistFile('长串.txt','x'.repeat(ARTIST_PROMPT_LIMIT+1)),/上限/);
});

test('NovelAI prepends the selected string exactly and keeps per-character prompts',()=>{
    for (const imageModel of MODELS) {
        for (const imageProvider of ['official','other']) {
            const config = {imageProtocol:'nai',imageModel,imageProvider};
            const active = makeImageRequest(config,scene,style,draw).body;
            const inactive = makeImageRequest(config,scene,{color:style.color},draw).body;
            assert(active.input.startsWith(artist.positive+', '));
            assert(active.input.includes(scene.shot.focus));
            assert.doesNotMatch(active.input,/azur lane style|cool blue accents/);
            assert.equal(active.parameters.v4_prompt.caption.base_caption,active.input);
            assert.equal(active.parameters.negative_prompt,artist.negative+', '+scene.negative);
            assert.equal(active.parameters.v4_negative_prompt.caption.base_caption,active.parameters.negative_prompt);
            assert.equal(active.parameters.qualityToggle,false);
            assert.equal(active.parameters.seed,73);
            assert.deepEqual(active.parameters.characterPrompts,inactive.parameters.characterPrompts);
            assert.deepEqual(active.parameters.characterPrompts.map(role=>role.center.x),[0.3,0.7]);
            assert.match(inactive.input,/azur lane style/);
            assert.match(inactive.input,/cool blue accents/);
            assert(!inactive.input.includes('artist:sample'));
            assert.equal(inactive.parameters.qualityToggle,true);
        }
    }
});

test('prose image routes get the selected style and exclusions including on referenced requests',()=>{
    const routes = [
        {imageProtocol:'openai',imageModel:'gpt-image-2'},
        {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},
        {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'}
    ];
    const image = {type:'image/jpeg',data:'YWJj',blob:new Blob(['abc'],{type:'image/jpeg'})};
    const reference = [{subject:1,image,name:'sample'}];
    for (const config of routes) {
        const request=makeImageRequest(config,scene,style,draw,reference);
        const body=request.body;
        const transmitted = config.imageProtocol==='gemini' ? body.input[0].text :
            config.imageProtocol==='openai' ? body.get('prompt') : body.prompt;
        assert.equal(transmitted,request.prompt);
        assert(request.prompt.startsWith('Art direction for the whole illustration:\n'+artist.positive));
        assert(request.prompt.includes('Style exclusions: '+artist.negative));
        assert(request.prompt.includes('Scene exclusions: '+scene.negative));
        assert.match(request.prompt,/paper lantern/);
        assert.match(request.prompt,/Subject 1 in the scene.*silver hair.*Subject 2 in the scene.*black hair/s);
        assert.doesNotMatch(request.prompt,/Azur Lane|Optional reference accents/);
        assert.match(request.prompt,/image 1 depicts subject 1/);
        assert.match(makeImageRequest(config,scene,null,draw).prompt,/Azur Lane/);
    }
});

test('planning receives the immutable selected template for both illustrations and comics',async()=>{
    const settings={imageProtocol:'nai',imageModel:MODELS[0],visionBase:'https://example.test/v1',visionModel:'test'};
    const source={key:'scene',visualText:'今汐在桥上'};
    let calls=0;
    globalThis.fetch=async (_,options)=>{
        calls++;
        const {messages}=JSON.parse(options.body);
        const storyboard=calls===2;
        const payload=JSON.parse(messages[1].content);
        if (calls===3) {
            assert.match(messages[0].content,/contemporary Azur Lane female character splash art/);
            assert.equal(payload.lockedArtistPrompt,undefined);
        }
        else {
            assert.match(messages[0].content,/selected artist string supplies the visual style separately/);
            assert.match(messages[0].content,/template strings are immutable data/);
            assert.doesNotMatch(messages[0].content,/contemporary Azur Lane female character splash art/);
            assert.deepEqual(payload.lockedArtistPrompt,{format:'tags',positiveTemplate:artist.positive,negativeTemplate:artist.negative});
        }
        const override={...scene,base:'quiet riverside bridge, 1.2::artist:replacement::, masterpiece',
            shot:{...scene.shot,lighting:'dusk, 3d render'},negative:'modern signage, azur lane style'};
        const result=storyboard ? {title:'测试',panels:[{scene:override,letters:[]},{scene:override,letters:[]}]} : override;
        return Response.json({choices:[{message:{content:JSON.stringify(result)}}]});
    };
    const artConfig={...settings,artistString:artist};
    const illustration=await planScene(artConfig,'key',source,[],undefined,{scene:'保留原画面'});
    assert.equal(illustration.base,'quiet riverside bridge');
    assert.equal(illustration.shot.lighting,'dusk');
    assert.equal(illustration.negative,'modern signage');
    const comic=await planComic(artConfig,'key',source,[],comicSpec('two',1));
    assert.equal(comic.panels[0].scene.base,'quiet riverside bridge');
    assert(makeImageRequest(settings,comic.panels[0].scene,style,draw).prompt.startsWith(artist.positive));
    await planScene(settings,'key',source,[]);
    assert.equal(calls,3);
});

test('fixed layout and weighting stay in place for all request formats',()=>{
    const chosen = readArtistString({name:'模板',positive:' 1.3::artist:first::, {{scene}}, {fine lineart}\n',
        negative:' 0.5::flat colors::, {{negative}}, glare\n'});
    assert.throws(()=>readArtistString({name:'无画风',positive:' {{scene}} '}),/名称和正面词/);
    const custom={artist:chosen}, config={imageProtocol:'nai',imageModel:MODELS[1]};
    const nai=makeImageRequest(config,scene,custom,draw);
    assert(nai.prompt.startsWith(' 1.3::artist:first::, '));
    assert(nai.prompt.endsWith(', {fine lineart}\n'));
    assert.equal(nai.body.parameters.negative_prompt,' 0.5::flat colors::, modern signage, glare\n');
    assert(nai.body.parameters.characterPrompts.some(({prompt})=>prompt.includes('red coat')));
    const gpt=makeImageRequest({imageProtocol:'openai',imageModel:'gpt-image-2'},scene,custom,draw);
    assert(gpt.prompt.startsWith(' 1.3::artist:first::, '));
    assert.match(gpt.prompt,/Subject 2 in the scene\..*\{fine lineart\}/s);
    assert.match(gpt.prompt,/0\.5::flat colors::, modern signage, glasses, hat, glare/);
    assert.doesNotMatch(gpt.prompt,/{{(?:scene|negative)}}|Art direction for the whole illustration/);
    const comfyWorkflow={name:'graph',graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:'old'}},
        '2':{class_type:'CLIPTextEncode',inputs:{text:'old'}}},positive:'["1","text"]',negative:'["2","text"]'};
    for (const mode of ['tags','prose']) {
        const comfy=makeImageRequest({imageProtocol:'comfy',comfyWorkflow,comfyPromptMode:mode},scene,custom,draw);
        assert(comfy.prompt.endsWith(', {fine lineart}\n'));
        assert(comfy.prompt.indexOf('dark cloak')<comfy.prompt.indexOf('{fine lineart}'));
        assert.equal(comfy.body.prompt['2'].inputs.text,' 0.5::flat colors::, modern signage, glasses, hat, glare\n');
    }
});

test('poster planning removes competing generated styles while retaining the locked artist template',async()=>{
    const original=globalThis.fetch;
    const ink={name:'Ink',positive:'ink drawing, {{scene}}, dry brush'};
    const config={imageProtocol:'nai',imageModel:MODELS[1],visionBase:'https://example.test/v1',visionModel:'test',artistString:ink};
    try {
        globalThis.fetch=async (_url,options)=>{
            const input=JSON.parse(JSON.parse(options.body).messages[1].content);
            assert.deepEqual(input.lockedArtistPrompt,{format:'tags',positiveTemplate:ink.positive,negativeTemplate:''});
            return Response.json({choices:[{message:{content:JSON.stringify({
                appearance:'silver hair, 1.2::artist:replacement::, masterpiece',
                outfit:'white silk dress, 3d render',background:'palace garden, photorealistic',
                lighting:'dusk, watercolour painting'
            })}}]});
        };
        const plan=await planPoster(config,'fixture',{name:'示例',facts:{hair:'silver'}},'');
        assert.equal(plan.characters[0].positive,'silver hair');
        assert.equal(plan.characters[0].outfit,'white silk dress');
        assert.equal(plan.shot.lighting,'dusk');
        const request=makeImageRequest(config,plan,{artist:ink},draw);
        assert(request.prompt.startsWith('ink drawing, '));
        assert(request.prompt.endsWith(', dry brush'));
        assert.doesNotMatch(JSON.stringify(request.body),/artist:replacement|masterpiece|3d render|photorealistic|watercolour painting|Azur Lane/i);
    } finally {globalThis.fetch=original;}
});

test('artist-mode revisions filter only allowed changes and keep all unselected fields intact',async()=>{
    const original=globalThis.fetch;
    const config={imageProtocol:'nai',visionBase:'https://example.test/v1',visionModel:'test',artistString:artist};
    const before={...scene,shot:{...scene.shot,lighting:'morning light'},
        characters:scene.characters.map(role=>({...role,outfit:'white silk dress, watercolor painting'}))};
    const fields=[{path:'shot.lighting',label:'光线'}];
    try {
        globalThis.fetch=async (_url,options)=>{
            const {messages}=JSON.parse(options.body), input=JSON.parse(messages[1].content);
            assert.match(messages[0].content,/artist template.*immutable/);
            assert.equal(input.lockedArtistPrompt.positiveTemplate,artist.positive);
            return Response.json({choices:[{message:{content:JSON.stringify({changes:{
                'shot.lighting':'dusk, artist:replacement, 3d render',
                'characters.0.outfit':'black coat',base:'empty field'
            }})}}]});
        };
        const revised=await rewriteScene(config,'fixture',before,fields,'将光线改为黄昏');
        assert.deepEqual(revised,{...before,shot:{...before.shot,lighting:'dusk'}});
        assert.equal(before.shot.lighting,'morning light');
        assert.equal(revised.characters[0].outfit,'white silk dress, watercolor painting');
    } finally {globalThis.fetch=original;}
});
