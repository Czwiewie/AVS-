import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {generate,generatedImageInfo,makeImageRequest,planComic,planPoster,planScene,supportsStyleImage,identityImageLimit,endpoint,IMAGE_PATHS,knownNaiModel} from '../src/api.js';
import {NATIVE_IMAGE_PROVIDERS,nativeImageOptions} from '../src/image-providers.js';
import {createArtistTemplate} from '../src/artist-template.js';
import {comicPanelOptions,comicSpec} from '../src/comics.js';
import {posterOptions} from '../src/poster.js';
import {snapshotRecipe,decodeRecipeFile,encodeRecipeFile} from '../src/recipes.js';
import {validateStyleProfileSnapshot} from '../src/style-profiles.js';
import {exportWorkshopArchive,parseWorkshopArchive} from '../src/workshop-transfer.js';
import {requestPreview} from '../src/task-presets.js';
import {minimaxPromptBudgetInfo} from '../src/minimax-provider.js';

const png64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const pixels=Buffer.from(png64,'base64'),dataURL='data:image/png;base64,'+png64;
const attachment={image:{type:'image/png',data:png64,blob:new Blob([pixels],{type:'image/png'})}};
const source={key:'minimax-floor',index:23,text:'她站在窗边。她举起玉佩。',visualText:'她站在窗边。她举起玉佩。'};
const scene={sourceQuote:'她站在窗边。',base:'a quiet window with one woman',negative:'extra props',
    shot:{framing:'full body',camera:'eye level',layout:'one centered woman',focus:'face and moon jade',lighting:'soft window light'},
    characters:[{id:'p1',positive:'long black hair, violet eyes',outfit:'white spirit silk robe, moon jade earrings, lavender high heels',pose:'standing',expression:'calm',negative:'red sunglasses',side:'center',depth:'midground'}],interactions:[]};
const poster={appearance:scene.characters[0].positive,outfit:scene.characters[0].outfit,pose:'standing',expression:'calm',background:'quiet window',lighting:'soft window light'};
const reference={name:'uploaded ink style',reference:true,imageId:'style-minimax',line:'cobalt ink hatching',rendering:'delicate cobalt washes'};
const artist=createArtistTemplate({name:'locked MiniMax string',mode:'adaptive',positive:'1.2::artist:minimax_master::, old forest, old scarlet dress, delicate ink lines',negative:'frozen style defect, old umbrella'},
    {positive:[{index:0,kind:'fixed'},{index:1,kind:'scene'},{index:2,kind:'scene'},{index:3,kind:'fixed'}],negative:[{index:0,kind:'fixed'},{index:1,kind:'scene'}]});
const draw={width:832,height:1216,seed:17,count:1,steps:28,sampler:'k_euler_ancestral',scale:5,rescale:0,quality:true};
const spec=comicSpec('two',1);
const modernModels=['MiniMax-H3-Image','MiniMax-H3-Image-Highspeed'];
function connectionFor(model=modernModels[0]) {
    const options=nativeImageOptions('minimax',model);
    return {imageProtocol:'minimax',imageProvider:'other',imageBase:'https://minimax-image.test/v1',imageModel:model,imageKey:'minimax-test-secret',
        minimaxBase:'https://minimax-image.test/v1',minimaxModel:model,minimaxKey:'minimax-test-secret',
        visionBase:'https://planner.test/v1',visionModel:'planner-test',
        minimaxAspect:'2:3',minimaxResolution:options.resolutions.includes('2K')?'2K':options.resolutions[0],minimaxWatermark:model.startsWith('image-01')?'off':'default'};
}
const success=(model=modernModels[0],url)=>model.startsWith('image-01')?
    {data:url?{image_urls:[url]}:{image_base64:[png64]},base_resp:{status_code:0,status_msg:'success'}}:
    {data:[url?{url}:{b64_json:png64}],base_resp:{status_code:0,status_msg:'success'}};

for(const mode of ['illustration','comic','poster'])for(const kind of ['default','reference','artist']) {
    test(`MiniMax ${mode} / ${kind} preserves the scene, archive appearance and selected art direction`,async t=>{
        let planned,plannerCalls=0,imageCalls=0;
        const style=kind==='reference'?reference:kind==='artist'?{name:artist.name,artist}:null;
        t.mock.method(globalThis,'fetch',async(url,init)=>{
            const body=JSON.parse(init.body);
            if(new URL(url).hostname==='planner.test') {
                plannerCalls++;
                const [instruction,data]=body.messages,input=JSON.parse(data.content);
                if(mode==='poster')assert.equal(input.character.name,'archived woman');
                else assert.equal(input.selectedReply,source.visualText);
                if(kind==='artist') {
                    assert.match(input.lockedArtistPrompt.positiveTemplate,/1\.2::artist:minimax_master::/);
                    assert.doesNotMatch(JSON.stringify(input.lockedArtistPrompt),/old forest|old scarlet dress|old umbrella/);
                }
                if(mode!=='poster')assert.equal(/contemporary Azur Lane/.test(instruction.content),kind==='default');
                return Response.json({choices:[{message:{content:JSON.stringify(planned)}}]});
            }
            imageCalls++;
            assert.equal(init.method,'POST');assert.equal(init.headers.Authorization,'Bearer minimax-test-secret');
            assert.equal(init.headers['Content-Type'],'application/json');assert(!(init.body instanceof FormData));
            assert.equal(new URL(url).pathname,kind==='artist'?'/v1/images/generations':'/v1/images/edits');
            assert.doesNotMatch(JSON.stringify(body),/characterPrompts|v4_prompt|k_euler_ancestral|cfg_rescale/);
            return Response.json(success(body.model));
        });
        for(const model of modernModels) {
            let connection={...connectionFor(model),referenceStyle:kind==='reference',...(kind==='artist'?{artistString:artist}:{})},options=draw,plan;
            if(mode==='poster') {
                planned=poster;plan=await planPoster(connection,'planner-key',{name:'archived woman',facts:{}},'quiet window');
                ({connection,draw:options}=posterOptions(connection,draw));
            }else if(mode==='comic') {
                planned={title:'晨光',panels:[{scene,letters:[{type:'dialogue',anchor:'auto',text:'这句不要画进原图。'}]},
                    {scene:{...scene,sourceQuote:'她举起玉佩。'},letters:[]}]};
                const record=await planComic(connection,'planner-key',source,[],spec);
                plan=record.panels[0].scene;({connection,draw:options}=comicPanelOptions(connection,draw,spec.cells[0],0));
            }else {planned=scene;plan=await planScene(connection,'planner-key',source,[]);}
            const before=JSON.stringify(plan);
            // H3's edit service always enhances prompts; locked artist strings
            // therefore use text-only generation instead of silently rewriting.
            const refs=kind==='artist'?[]:[{subject:1,name:'archived woman',image:attachment.image}];
            const request=makeImageRequest(connection,plan,style,options,refs,kind==='reference'?attachment:undefined);
            assert.equal(JSON.stringify(plan),before);
            for(const detail of ['long black hair','violet eyes','white spirit silk robe','moon jade earrings','lavender high heels'])assert(request.prompt.includes(detail),model+': '+detail);
            assert.equal(request.body.prompt,request.prompt);
            assert.doesNotMatch(request.prompt,/undefined|old forest|old scarlet dress|old umbrella|这句不要画进原图/);
            if(kind==='default')assert.match(request.prompt,/Azur Lane/i);
            else {assert.doesNotMatch(request.prompt,/Azur Lane/i);assert.match(request.prompt,kind==='artist'?/1\.2::artist:minimax_master::/:/cobalt ink hatching/);}
            assert.equal(!!request.styleImage,kind==='reference');
            assert.equal(request.body.images?.length??0,kind==='artist'?0:kind==='reference'?2:1);
            if(kind==='artist')assert.equal(request.body.disable_prompt_enhanced,true);
            else assert(JSON.stringify(request.body).includes(dataURL));
            assert.doesNotMatch(JSON.stringify(requestPreview(request.body,['minimax-test-secret'])),new RegExp(png64.slice(0,40)));
            const blob=await generate(connection,connection.imageKey,request,undefined,()=>{});
            assert.equal(blob.type,'image/png');assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);
        }
        assert.equal(plannerCalls,modernModels.length);assert.equal(imageCalls,modernModels.length);
    });
}

test('MiniMax does not send an overlong image-01 default prompt or alter it to fit the old 1500-character limit',t=>{
    let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('must not submit');});
    for(const model of ['image-01','image-01-live']) {
        const plan=structuredClone(scene),before=JSON.stringify(plan);
        assert.throws(()=>makeImageRequest(connectionFor(model),plan,null,draw),/1500/);
        assert.equal(JSON.stringify(plan),before);
    }
    assert.equal(calls,0);
});

test('MiniMax H3 rejects locked artist strings with reference images before a paid editing request',t=>{
    let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('must not submit');});
    for(const model of modernModels) {
        const style={name:artist.name,artist},before=JSON.stringify(style);
        assert.equal(identityImageLimit({...connectionFor(model),artistString:artist},1,false),0);
        assert.throws(()=>makeImageRequest(connectionFor(model),scene,style,draw,[{subject:1,image:attachment.image}]),/画师串|扩写|改写/);
        assert.equal(JSON.stringify(style),before);
    }
    assert.equal(calls,0);
});

test('MiniMax image-01 uses one character reference and never advertises its character API as a style-image API',async t=>{
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        const body=JSON.parse(init.body);
        assert.equal(new URL(url).pathname,'/v1/image_generation');assert.equal(body.prompt_optimizer,false);
        assert.equal(body.subject_reference.length,1);assert.equal(body.subject_reference[0].type,'character');
        assert.equal(body.subject_reference[0].image_file,dataURL);assert.equal(body.images,undefined);
        return Response.json(success(body.model));
    });
    for(const model of ['image-01','image-01-live']) {
        const config=connectionFor(model);
        assert.equal(supportsStyleImage(config),false);assert.equal(identityImageLimit(config,1,false),1);
        assert.equal(identityImageLimit({...config,artistString:artist},1,false),1);
        const short={base:'a window',negative:'',characters:[{id:'p1',positive:'black hair',outfit:'white silk robe',pose:'standing'}]};
        const style={artist:{name:'short locked style',positive:'thin ink lines',negative:'',mode:'raw'}};
        const request=makeImageRequest(config,short,style,draw,[{subject:1,image:attachment.image}]);
        const blob=await generate(config,config.imageKey,request,undefined,()=>{});
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);
    }
});

test('MiniMax H3 plain text generation carries the complete default art direction with enhancement disabled',async t=>{
    const config=connectionFor();let posts=0;
    const request=makeImageRequest(config,scene,null,draw),original=request.prompt;
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        posts++;assert.equal(new URL(url).pathname,'/v1/images/generations');
        const body=JSON.parse(init.body);
        assert.equal(body.disable_prompt_enhanced,true);assert.equal(body.images,undefined);
        assert.equal(body.prompt,original);assert.match(body.prompt,/Azur Lane/);
        assert.match(body.prompt,/white spirit silk robe/);assert.match(body.prompt,/moon jade earrings/);
        return Response.json(success(body.model));
    });
    const blob=await generate(config,config.imageKey,request,undefined,()=>{});
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);assert.equal(posts,1);
});

test('MiniMax H3 applies the 4096-token raw-text guard only after selecting text or reference-image mode',async t=>{
    let posts=0;
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        posts++;assert.equal(new URL(url).pathname,'/v1/images/edits');
        const body=JSON.parse(init.body);
        assert.equal(body.disable_prompt_enhanced,undefined);assert.equal(body.images.length,1);
        return Response.json(success(body.model));
    });
    const longScene={...structuredClone(scene),base:'quiet window '.repeat(1500)+'distinctive complete end of source scene'};
    const before=JSON.stringify(longScene);
    for(const model of modernModels) {
        const config=connectionFor(model),postsBefore=posts;
        assert.throws(()=>makeImageRequest(config,longScene,reference,draw),/4096/);
        assert.equal(posts,postsBefore,'the same over-budget raw-text request must stop before a paid POST');
        const request=makeImageRequest(config,longScene,reference,draw,[],attachment);
        assert(minimaxPromptBudgetInfo(request.prompt).estimatedTokens>4096);
        assert(Array.from(request.prompt).length<32000);
        assert.equal(request.body.prompt,request.prompt);assert(request.prompt.includes(longScene.base));
        assert.match(request.prompt,/distinctive complete end of source scene/);
        assert.equal(request.body.images[0].image_url,dataURL);
        assert.equal(JSON.stringify(longScene),before,'reference-image mode must not shorten the scene to pass text-only limits');
        const blob=await generate(config,config.imageKey,request,undefined,()=>{});
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);
        assert.equal(posts,postsBefore+1);
    }
});

test('MiniMax native paths deduplicate /v1 and switch generation, legacy and edit endpoints within one saved connection',async t=>{
    const addresses=[];
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        addresses.push(String(url));return Response.json(success(JSON.parse(init.body).model));
    });
    const plan={base:'window',negative:'',characters:[]},style={artist:{name:'short ink',positive:'fine blue ink',negative:'',mode:'raw'}};
    const bases=['https://minimax-image.test','https://minimax-image.test/v1','https://minimax-image.test/v1/images/generations',
        'https://minimax-image.test/v1/images/edits','https://minimax-image.test/v1/image_generation'];
    for(const base of bases)for(const model of [modernModels[0],'image-01']) {
        const connection={...connectionFor(model),imageBase:base};
        const request=makeImageRequest(connection,plan,style,draw);
        await generate(connection,connection.imageKey,request,undefined,()=>{});
        assert.equal(new URL(addresses.at(-1)).pathname,model==='image-01'?'/v1/image_generation':'/v1/images/generations');
    }
    assert.equal(addresses.length,bases.length*2);
});

test('MiniMax recipes, bound style profiles and backup preserve native settings and omit all local credentials',async()=>{
    for(const model of [modernModels[0],'image-01']) {
        const connection=connectionFor(model),recipe=snapshotRecipe('MiniMax example',connection,draw,null);
        assert.equal(recipe.route,'minimax');assert.equal(recipe.config.aspect,'2:3');
        assert.equal(recipe.config.resolution,connection.minimaxResolution);assert.equal(recipe.config.watermark,connection.minimaxWatermark);
        assert.deepEqual(decodeRecipeFile(encodeRecipeFile(recipe)),recipe);
        const profile=validateStyleProfileSnapshot({style:{kind:'default'},connection,draw});
        assert.equal(profile.connection.minimaxWatermark,connection.minimaxWatermark);assert.equal(profile.connection.minimaxResolution,connection.minimaxResolution);
        assert.equal(profile.connection.minimaxKey,undefined);assert.equal(profile.connection.imageKey,undefined);
        const settings={minimaxBase:connection.minimaxBase,minimaxModel:model,minimaxAspect:'2:3',minimaxResolution:connection.minimaxResolution,minimaxWatermark:connection.minimaxWatermark,
            minimaxKey:'minimax-top-secret',connectionProfiles:[{id:'gateway',name:'gateway',connection:{minimaxKey:'minimax-nested-secret'}}],
            styleProfiles:[{id:'minimax-style',name:'saved MiniMax',snapshot:profile}],activeStyleProfile:'minimax-style'};
        const encoded=await(await exportWorkshopArchive(settings,{getStyleImage:async()=>undefined})).text(),archive=parseWorkshopArchive(encoded);
        assert.doesNotMatch(encoded,/minimaxKey|top-secret|nested-secret|minimax-test-secret/);
        assert.equal(archive.settings.minimaxModel,model);assert.equal(archive.settings.minimaxWatermark,connection.minimaxWatermark);
        assert.equal(archive.settings.styleProfiles[0].snapshot.connection.imageProtocol,'minimax');
    }
    assert.throws(()=>validateStyleProfileSnapshot({style:{kind:'default'},connection:{...connectionFor(),minimaxWatermark:'invalid'},draw}),/水印/);
    assert.throws(()=>parseWorkshopArchive(JSON.stringify({format:'avs-workshop-backup',version:1,settings:{minimaxWatermark:'invalid'},images:[]})),/水印/);
});

const studio=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const replayStart=studio.indexOf('    function redrawConnection('),replayEnd=studio.indexOf('    function validateImageConnection(',replayStart);
assert(replayStart>=0&&replayEnd>replayStart);
const historyReplay=new Function('record','live','tools',`
    const {endpoint,IMAGE_PATHS,knownNaiModel}=tools;
    const nativeProtocols=Object.keys(tools.providers),readConnections=()=>structuredClone(live),readOpenAIReferenceMode=()=> 'auto';
    ${studio.slice(replayStart,replayEnd)}
    return redrawConnection(record);
`);
test('MiniMax history redraw uses saved model, ratio, resolution and watermark but current device credentials',()=>{
    for(const model of [modernModels[0],'image-01']) {
        const live={...connectionFor(),minimaxAspect:'1:1',minimaxResolution:'1K',minimaxWatermark:'off',artistString:artist};
        const original=connectionFor(model),resolution=model==='image-01'?original.minimaxResolution:'4K',watermark=original.minimaxWatermark;
        const record={imageProtocol:'minimax',imageProvider:'other',model,nativeOptions:{aspect:'3:2',resolution,watermark}};
        const replay=historyReplay(record,live,{endpoint,IMAGE_PATHS,knownNaiModel,providers:NATIVE_IMAGE_PROVIDERS});
        assert.equal(replay.minimaxAspect,'3:2');assert.equal(replay.minimaxResolution,resolution);assert.equal(replay.minimaxWatermark,watermark);
        assert.equal(replay.imageKey,'minimax-test-secret');assert.equal(replay.imageBase,live.minimaxBase);assert.equal(replay.imageModel,model);
        assert.equal(replay.artistString,undefined,'current UI artist selection must not leak into a default-style history request');
        const artistReplay=historyReplay({...record,artistString:artist},live,{endpoint,IMAGE_PATHS,knownNaiModel,providers:NATIVE_IMAGE_PROVIDERS});
        assert.deepEqual(artistReplay.artistString,artist,'historical artist selection remains tied to the saved image');
    }
});

test('MiniMax image URL downloads do not forward the generation key, cookie or redirect credentials',async t=>{
    let posts=0,gets=0;
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        if(init.method==='POST') {posts++;return Response.json(success(JSON.parse(init.body).model,'https://minimax-return.test/result.png?signature=fixture'));}
        gets++;assert.equal(new URL(url).hostname,'minimax-return.test');
        assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');
        assert.equal(init.headers?.Authorization,undefined);assert.equal(init.headers?.Cookie,undefined);
        return new Response(pixels,{headers:{'content-type':'image/png'}});
    });
    for(const model of [modernModels[0],'image-01']) {
        const config=connectionFor(model),request=makeImageRequest(config,{base:'window',negative:'',characters:[]},{artist:{name:'short',positive:'blue ink',negative:'',mode:'raw'}},draw);
        const blob=await generate(config,config.imageKey,request,undefined,()=>{});
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);
    }
    assert.equal(posts,2);assert.equal(gets,2);
});

test('MiniMax native errors redact keys and failed image downloads never repeat the paid generation POST',async t=>{
    const config=connectionFor(),request=makeImageRequest(config,scene,null,draw);let mode='error',posts=0,gets=0;
    t.mock.method(globalThis,'fetch',async(_url,init)=>{
        if(init.method==='POST') {
            posts++;
            return Response.json(mode==='error'?{base_resp:{status_code:1004,status_msg:'Bad key '+config.imageKey}}:success(config.imageModel,'https://minimax-return.test/missing.png'));
        }
        gets++;throw new TypeError('download blocked');
    });
    await assert.rejects(generate(config,config.imageKey,request,undefined,()=>{}),error=>{
        assert.match(error.message,/1004|Bad key/);assert(!error.message.includes(config.imageKey));return true;
    });
    assert.equal(posts,1);assert.equal(gets,0);
    mode='download';posts=0;
    await assert.rejects(generate(config,config.imageKey,request,undefined,()=>{}),/无法下载|跨域|浏览器/);
    assert.equal(posts,1);assert.equal(gets,1);
});


test('MiniMax H3 records service-revised prompts separately from the preserved original request',async t=>{
    const config=connectionFor(),request=makeImageRequest(config,scene,null,draw,[{subject:1,image:attachment.image}]);
    const original=request.prompt;
    t.mock.method(globalThis,'fetch',async()=>Response.json({data:[{b64_json:png64,revised_prompt:'service enhanced window scene',size:'1664x2496'}],base_resp:{status_code:0}}));
    const blob=await generate(config,config.imageKey,request,undefined,()=>{});
    assert.equal(request.prompt,original);assert.equal(request.body.prompt,original);
    const info=generatedImageInfo(blob);
    assert.equal(info.servicePrompt,'service enhanced window scene');assert.equal(info.serviceSize,'1664x2496');
});
