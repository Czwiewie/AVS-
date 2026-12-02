import assert from 'node:assert/strict';
import test from 'node:test';
import {availableModels, generate, identityImageLimit, makeImageRequest, MODELS, supportsStyleImage} from '../src/api.js';
import {nativeImageOptions} from '../src/image-providers.js';

const draw = {seed:12};
const plan = {base:'three people at a threshold',negative:'signage',characters:[
    {positive:'silver hair, blue linen coat',negative:''},
    {positive:'brown hair, grey scarf',negative:''},
    {positive:'short curls, green vest',negative:''}
]};
const style = {reference:true,line:'tapered ink lines',rendering:'layered washes'};
const attachment = content => ({type:'image/png',data:Buffer.from(content).toString('base64'),blob:new Blob([content],{type:'image/png'})});
const styleImage = {image:attachment('style-fixture')};
const portraits = [1,2,3].map(subject=>({subject,image:attachment('person-'+subject)}));
const smallModels = ['gemini-3.1-flash-lite-image','gemini-2.5-flash-image'];

test('Gemini interactions sends image bytes for the active Nano Banana model with conservative limits',()=>{
    for (const imageModel of ['gemini-nano-banana-2.1','gemini-3.1-flash-image','gemini-3-pro-image',...smallModels]) {
        const connection = {imageProtocol:'gemini',imageModel};
        const limit = smallModels.includes(imageModel) ? 0 : 3;
        assert.equal(supportsStyleImage(connection),true);
        assert.equal(identityImageLimit(connection,3,true),limit);
        const request = makeImageRequest(connection,plan,style,draw,portraits,styleImage);
        assert.equal(request.path,'/interactions');
        assert.equal(request.styleImage,true);
        assert.deepEqual(request.body.input.filter(part=>part.type==='image').map(({data})=>data),
            [...portraits.slice(0,limit).map(({image})=>image.data),styleImage.image.data]);
        assert.deepEqual(request.body.input.at(-1),{type:'text',text:'The preceding image is only a style reference.'});
        assert.match(request.prompt,/green vest/);
        if (!limit) assert.doesNotMatch(request.prompt,/Bind each image to the numbered subject/);
    }
    for (const model of smallModels) {
        assert.deepEqual(nativeImageOptions('gemini',model).resolutions,['1K']);
        assert.throws(()=>makeImageRequest({imageProtocol:'gemini',imageModel:model,geminiResolution:'2K'},plan,style,draw,[],styleImage),/分辨率/);
    }
    assert.equal(supportsStyleImage({imageProtocol:'gemini',imageModel:'unverified-model'}),false);
});

test('GPT and Grok transmit the style image in edit requests without labelling it character identity',()=>{
    const gpt = {imageProtocol:'openai',imageModel:'chatgpt-image-latest',otherReply:'b64_json'};
    const gptEdit = makeImageRequest(gpt,plan,style,draw,portraits,styleImage);
    assert.equal(gptEdit.path,'/images/edits');
    assert.equal(gptEdit.styleImage,true);
    assert.equal(gptEdit.body.has('input_fidelity'),false);
    assert.equal(gptEdit.body.has('response_format'),false);
    assert.deepEqual(gptEdit.body.getAll('image[]').map(file=>file.name),['character.png','character.png','character.png','style.png']);
    assert.match(gptEdit.prompt,/image 3 depicts subject 3; image 4 supplies illustration technique only/);
    const styleOnly = makeImageRequest(gpt,plan,style,draw,[],styleImage);
    assert.doesNotMatch(styleOnly.prompt,/Retain facial identity/);
    assert.match(styleOnly.prompt,/style image is the visual authority for drawing technique/);
    assert.match(styleOnly.prompt,/follow the reference pixels; explicit user scene requirements still take priority/);
    assert.match(styleOnly.prompt,/eye and lash construction when applicable/);
    assert.match(styleOnly.prompt,/Do not copy its people, costume, props or poster layout/);

    const grok = {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'};
    const grokEdit = makeImageRequest(grok,plan,style,draw,portraits,styleImage);
    assert.equal(grokEdit.path,'/images/edits');
    assert.equal(grokEdit.styleImage,true);
    assert.deepEqual(grokEdit.body.images.map(({url})=>url),[...portraits.map(({image})=>image),styleImage.image]
        .map(({type,data})=>`data:${type};base64,${data}`));
    assert.equal(grokEdit.body.image,undefined);
    const legacy = makeImageRequest({...grok,imageModel:'grok-imagine-image'},plan,style,draw,portraits,styleImage);
    assert.deepEqual(legacy.body.image,{type:'image_url',url:`data:image/png;base64,${styleImage.image.data}`});
    assert.equal(legacy.body.images,undefined);
    assert.doesNotMatch(legacy.prompt,/image 1 depicts|numbered input mapping/);
    assert.match(legacy.prompt,/green vest/);
});

test('NovelAI only sends original style pixels on the supported official route',()=>{
    const options = {enabled:true,strength45:0.8,fidelity45:0.2,strength5:2};
    const single = {...plan,characters:plan.characters.slice(0,1)};
    for (const model of MODELS) {
        const connection = {imageProtocol:'nai',imageModel:model,naiModel:model,imageProvider:'official',naiReference:options};
        const input = {naiData:'nai-style-base64',options};
        const request = makeImageRequest(connection,single,style,draw,[{naiData:'nai-identity-base64'}],input);
        assert.equal(request.styleImage,true);
        assert.deepEqual(request.body.parameters.director_reference_images,['nai-identity-base64','nai-style-base64']);
        assert.deepEqual(request.body.parameters.director_reference_descriptions.map(field=>field.caption.base_caption),['character','style']);
        assert.deepEqual(request.body.parameters.director_reference_strength_values,Array(2).fill(model===MODELS[0]?0.8:2));
        const relay = {...connection,imageProvider:'other'};
        assert.equal(supportsStyleImage(relay),false);
        assert.throws(()=>makeImageRequest(relay,single,style,draw,[],input),/未确认支持画风原图/);
        const withoutImage = makeImageRequest(relay,single,style,draw);
        assert(!withoutImage.styleImage);
        assert.equal(withoutImage.body.parameters.director_reference_images,undefined);
        assert.match(withoutImage.prompt,/layered washes/);
    }
    const comfy = {imageProtocol:'comfy',comfyWorkflow:{name:'text only',graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:'old'}}},
        positive:'["1","text"]'}};
    assert.equal(supportsStyleImage(comfy),false);
    assert.throws(()=>makeImageRequest(comfy,plan,style,draw,[],styleImage),/未确认支持画风原图/);
    const comfyRequest = makeImageRequest(comfy,plan,style,draw);
    assert(!comfyRequest.styleImage);
    assert.doesNotMatch(JSON.stringify(comfyRequest.body),new RegExp(styleImage.image.data));
});

test('a full edit URL serves both paths and model listing without an accidental second POST',async t=>{
    const base = 'https://relay.example/v1/images/edits/';
    const config = {imageProtocol:'openai',imageModel:'gpt-image-2',imageBase:base};
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
    const urls = [];
    t.mock.method(globalThis,'fetch',async (url,init)=>{
        urls.push(String(url));
        if (init.method!=='POST') return Response.json({data:[{id:'gpt-image-2'}]});
        if (String(url).endsWith('/edits')) assert.equal(await init.body.get('image[]').text(),'style-fixture');
        else assert.equal(JSON.parse(init.body).model,'gpt-image-2');
        return Response.json({data:[{b64_json:png}]});
    });
    for (const original of [styleImage,undefined]) {
        const request = makeImageRequest(config,plan,style,draw,[],original);
        const image = await generate(config,'MOCK-ONLY',request,undefined,()=>{});
        assert.equal(image.type,'image/png');
    }
    assert.deepEqual(await availableModels(base,'MOCK-ONLY',AbortSignal.timeout(1000),'/images/generations'),['gpt-image-2']);
    assert.deepEqual(urls,['https://relay.example/v1/images/edits','https://relay.example/v1/images/generations','https://relay.example/v1/models']);
});


test('original-image guidance preserves facial junctions, chromatic relationships and reference-dependent reflection choices',()=>{
    for (const imageProtocol of ['openai','grok','gemini','seedream','qwen','minimax']) {
        const models={openai:'gpt-image-2',grok:'grok-imagine-image-2.0',gemini:'gemini-nano-banana-2.1',seedream:'doubao-seedream-5-5-261028',qwen:'qwen-image-2.0-pro',minimax:'MiniMax-H3-Image'};
        const config={imageProtocol,imageModel:models[imageProtocol]};
        assert.equal(supportsStyleImage(config),true,imageProtocol);
        const req=makeImageRequest(config,plan,style,draw,[],styleImage);
        assert.equal(req.styleImage,true,imageProtocol);
        assert.match(req.prompt,/lash roots join the eyelid edge/);
        assert.match(req.prompt,/relative thickness and taper/);
        assert.match(req.prompt,/cheek-to-chin relationships/);
        assert.match(req.prompt,/skin base value and warm\/cool balance/);
        assert.match(req.prompt,/placement, extent and hue of visible reflected light/);
        assert.match(req.prompt,/bold marks, deep skin values or strong reflections, retain those/);
        assert.match(req.prompt,/explicit user scene requirements still take priority/);
        assert.match(req.prompt,/green vest/);
    }
    const plain=makeImageRequest({imageProtocol:'openai',imageModel:'gpt-image-2'},plan,style,draw);
    assert.doesNotMatch(plain.prompt,/lash roots join the eyelid edge/,'pixel matching guidance belongs only to attached-image requests');
});


test('explicit style-image intent cannot be submitted without the promised pixel attachment',()=>{
    const models={openai:'gpt-image-2.6',gemini:'gemini-nano-banana-2.1',grok:'grok-imagine-image-2.0',qwen:'qwen-image-3.0-pro',seedream:'doubao-seedream-5-5-261028',minimax:'MiniMax-H3-Image'};
    for(const [imageProtocol,imageModel]of Object.entries(models)) {
        const connection={imageProtocol,imageModel,referenceSettings:{sendOriginal:true}};
        assert.throws(()=>makeImageRequest(connection,plan,style,draw),/请求中没有原图数据/,imageProtocol);
        assert.equal(makeImageRequest(connection,plan,style,draw,[],styleImage).styleImage,true,imageProtocol);
    }
});
