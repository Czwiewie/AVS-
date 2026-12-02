import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {generate,makeImageRequest,planComic,planPoster,planScene,supportsStyleImage,endpoint,IMAGE_PATHS,knownNaiModel} from '../src/api.js';
import {NATIVE_IMAGE_PROVIDERS,nativeImageOptions} from '../src/image-providers.js';
import {createArtistTemplate} from '../src/artist-template.js';
import {comicPanelOptions,comicSpec} from '../src/comics.js';
import {posterOptions} from '../src/poster.js';
import {snapshotRecipe,decodeRecipeFile,encodeRecipeFile} from '../src/recipes.js';
import {validateStyleProfileSnapshot} from '../src/style-profiles.js';
import {exportWorkshopArchive,parseWorkshopArchive} from '../src/workshop-transfer.js';
import {requestPreview} from '../src/task-presets.js';
import {qwenPromptBudgetInfo} from '../src/qwen-provider.js';

const png64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const pixels=Buffer.from(png64,'base64'),dataURL='data:image/png;base64,'+png64;
const attachment={image:{type:'image/png',data:png64,blob:new Blob([pixels],{type:'image/png'})}};
const source={key:'new-route-floor',index:23,text:'她站在窗边。她举起玉佩。',visualText:'她站在窗边。她举起玉佩。'};
const scene={sourceQuote:'她站在窗边。',base:'a quiet window with one woman',negative:'extra props',
    shot:{framing:'full body',camera:'eye level',layout:'one centered woman',focus:'face and moon jade',lighting:'soft window light'},
    characters:[{id:'p1',positive:'long black hair, violet eyes',outfit:'white spirit silk robe, moon jade earrings, lavender high heels',pose:'standing',expression:'calm',negative:'red sunglasses',side:'center',depth:'midground'}],interactions:[]};
const poster={appearance:scene.characters[0].positive,outfit:scene.characters[0].outfit,pose:'standing',expression:'calm',background:'quiet window',lighting:'soft window light'};
const reference={name:'uploaded ink style',reference:true,imageId:'style-1',line:'cobalt ink hatching',rendering:'delicate cobalt washes'};
const artist=createArtistTemplate({name:'locked finished string',mode:'adaptive',positive:'1.2::artist:new_route_master::, old forest, old scarlet dress, delicate ink lines',negative:'frozen style defect, old umbrella'},
    {positive:[{index:0,kind:'fixed'},{index:1,kind:'scene'},{index:2,kind:'scene'},{index:3,kind:'fixed'}],negative:[{index:0,kind:'fixed'},{index:1,kind:'scene'}]});
const draw={width:832,height:1216,seed:17,count:1,steps:28,sampler:'k_euler_ancestral',scale:5,rescale:0,quality:true};
const spec=comicSpec('two',1);
const routes=[{imageProtocol:'seedream',imageModel:'seedream-4-5-251128'},
    {imageProtocol:'seedream',imageModel:'doubao-seedream-5-5-261028'},
    {imageProtocol:'qwen',imageModel:'qwen-image-2.0-pro'},{imageProtocol:'qwen',imageModel:'qwen-image-3.0-pro'}];
function connectionFor(route) {
    const p=route.imageProtocol,options=nativeImageOptions(p,route.imageModel);
    return {...route,imageProvider:'other',imageBase:'https://provider.test',imageKey:'provider-test-secret',
        visionBase:'https://planner.test/v1',visionModel:'planner-test',
        [p+'Aspect']:options.aspects.includes('2:3')?'2:3':options.aspects[0],
        [p+'Resolution']:options.resolutions.includes('2K')?'2K':options.resolutions[0],
        seedreamWatermark:'off'};
}
const responseFor=protocol=>protocol==='qwen'?{output:{choices:[{message:{role:'assistant',content:[{image:dataURL}]}}]}}:
    {data:[{b64_json:png64}]};

for (const mode of ['illustration','comic','poster']) for (const kind of ['default','reference','artist']) {
    test(`new native routes: ${mode} / ${kind} preserves content and style or explicitly rejects over-budget input`,async t=>{
        let planned,plannerCalls=0,imageCalls=0,budgetRejections=0;
        const style=kind==='reference'?reference:kind==='artist'?{name:artist.name,artist}:null;
        t.mock.method(globalThis,'fetch',async(url,init)=>{
            const payload=JSON.parse(init.body);
            if(new URL(url).hostname==='planner.test'){
                plannerCalls++;
                const [instruction,data]=payload.messages,input=JSON.parse(data.content);
                if(mode==='poster')assert.equal(input.character.name,'archived woman');
                else assert.equal(input.selectedReply,source.visualText);
                if(kind==='artist'){
                    assert.match(input.lockedArtistPrompt.positiveTemplate,/1\.2::artist:new_route_master::/);
                    assert.doesNotMatch(JSON.stringify(input.lockedArtistPrompt),/old forest|old scarlet dress|old umbrella/);
                }
                if(mode!=='poster')assert.equal(/contemporary Azur Lane/.test(instruction.content),kind==='default');
                return Response.json({choices:[{message:{content:JSON.stringify(planned)}}]});
            }
            imageCalls++;
            assert.equal(init.method,'POST');assert.equal(init.headers.Authorization,'Bearer provider-test-secret');
            assert.equal(init.headers['Content-Type'],'application/json');
            assert(!(init.body instanceof FormData));
            assert.doesNotMatch(JSON.stringify(payload),/characterPrompts|v4_prompt|k_euler_ancestral/);
            return Response.json(responseFor(payload.model.startsWith('qwen')?'qwen':'seedream'));
        });
        for(const route of routes){
            let connection=connectionFor(route),options=draw;
            connection={...connection,referenceStyle:kind==='reference',...(kind==='artist'?{artistString:artist}:{})};
            let plan;
            if(mode==='poster'){
                planned=poster;plan=await planPoster(connection,'planner-key',{name:'archived woman',facts:{}},'quiet window');
                ({connection,draw:options}=posterOptions(connection,draw));
            }else if(mode==='comic'){
                planned={title:'晨光',panels:[{scene,letters:[{type:'dialogue',anchor:'auto',text:'这句不要画进原图。'}]},
                    {scene:{...scene,sourceQuote:'她举起玉佩。'},letters:[]}]};
                const record=await planComic(connection,'planner-key',source,[],spec);
                plan=record.panels[0].scene;({connection,draw:options}=comicPanelOptions(connection,draw,spec.cells[0],0));
            }else{planned=scene;plan=await planScene(connection,'planner-key',source,[]);}
            const planBefore=JSON.stringify(plan),imageCallsBefore=imageCalls;
            const buildRequest=()=>makeImageRequest(connection,plan,style,options,[{subject:1,name:'archived woman',image:attachment.image}],attachment);
            if(kind==='default' && route.imageModel==='qwen-image-2.0-pro'){
                assert.throws(buildRequest,error=>{
                    assert.match(error.message,/超过.*1300 Token/);
                    assert.match(error.message,/仅近似估算/);assert.match(error.message,/未提交.*未改写或截短提示词/);
                    return true;
                });
                assert.equal(imageCalls,imageCallsBefore,'over-budget requests must stop before a paid image POST');
                assert.equal(JSON.stringify(plan),planBefore,'do not truncate or rewrite the source plan to pass the budget');
                budgetRejections++;continue;
            }
            const request=buildRequest();
            for(const detail of ['long black hair','violet eyes','white spirit silk robe','moon jade earrings','lavender high heels'])assert(typeof request.prompt==='string'&&request.prompt.includes(detail),route.imageProtocol+'/'+route.imageModel+': '+detail);
            assert.doesNotMatch(request.prompt,/undefined|old forest|old scarlet dress|old umbrella|这句不要画进原图/);
            if(kind==='default')assert.match(request.prompt,/Azur Lane/i);
            else{assert.doesNotMatch(request.prompt,/Azur Lane/i);assert.match(request.prompt,kind==='artist'?/1\.2::artist:new_route_master::/:/cobalt ink hatching/);}
            assert.equal(!!request.styleImage,kind==='reference'&&supportsStyleImage(connection));
            assert(JSON.stringify(request.body).includes(dataURL),'native JSON must carry assigned identity/style image bytes');
            assert.doesNotMatch(JSON.stringify(requestPreview(request.body,['provider-test-secret'])),new RegExp(png64.slice(0,40)));
            const blob=await generate(connection,connection.imageKey,request,undefined,()=>{});
            assert.equal(blob.type,'image/png');assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);
        }
        assert.equal(plannerCalls,routes.length);assert.equal(imageCalls,routes.length-budgetRejections);
        assert.equal(budgetRejections,kind==='default'?1:0);
    });
}

test('Seedream/Qwen recipes, bound style profiles and complete backup preserve their own settings but omit all keys',async()=>{
    for(const route of routes){
        const connection=connectionFor(route),p=route.imageProtocol;
        const recipe=snapshotRecipe('native example',connection,draw,null);
        assert.equal(recipe.route,p);assert.equal(recipe.config.aspect,connection[p+'Aspect']);
        assert.equal(recipe.config.resolution,connection[p+'Resolution']);
        if(p==='seedream')assert.equal(recipe.config.watermark,'off');
        assert.deepEqual(decodeRecipeFile(encodeRecipeFile(recipe)),recipe);
        const profile=validateStyleProfileSnapshot({style:{kind:'default'},connection,draw});
        assert.equal(profile.connection[p+'Aspect'],connection[p+'Aspect']);assert.equal(profile.connection[p+'Resolution'],connection[p+'Resolution']);
        assert.equal(profile.connection.imageKey,undefined);
        const settings={[p+'Base']:'https://provider.test', [p+'Model']:route.imageModel,[p+'Aspect']:connection[p+'Aspect'],[p+'Resolution']:connection[p+'Resolution'],
            seedreamWatermark:'off',seedreamKey:'seedream-top-secret',qwenKey:'qwen-top-secret',
            connectionProfiles:[{id:'gateway',name:'gateway',connection:{qwenKey:'nested-secret',seedreamKey:'nested-secret'}}],
            styleProfiles:[{id:'p',name:'saved native',snapshot:profile}],activeStyleProfile:'p'};
        const blob=await exportWorkshopArchive(settings,{getStyleImage:async()=>undefined}),encoded=await blob.text(),archive=parseWorkshopArchive(encoded);
        assert.doesNotMatch(encoded,/top-secret|nested-secret|provider-test-secret|seedreamKey|qwenKey/);
        assert.equal(archive.settings[p+'Model'],route.imageModel);assert.equal(archive.settings.seedreamWatermark,'off');
        assert.equal(archive.settings.styleProfiles[0].snapshot.connection.imageProtocol,p);
    }
    assert.throws(()=>validateStyleProfileSnapshot({style:{kind:'default'},connection:{...connectionFor(routes[0]),seedreamWatermark:'unexpected'},draw}),/水印/);
    const badArchive={format:'avs-workshop-backup',version:1,settings:{seedreamWatermark:'unexpected'},images:[]};
    assert.throws(()=>parseWorkshopArchive(JSON.stringify(badArchive)),/水印/);
});

test('Qwen 2.0 can still generate a complete default-style image for a short single subject without reference-image instructions',async t=>{
    const config=connectionFor(routes[2]);let posts=0;
    const simple={base:'one woman by a window',characters:[{id:'p1',positive:'long black hair, white silk robe, standing',negative:''}],negative:''};
    t.mock.method(globalThis,'fetch',async(_url,init)=>{
        posts++;assert.equal(init.method,'POST');
        const body=JSON.parse(init.body);
        assert.equal(body.parameters.prompt_extend,false);
        assert.match(body.input.messages[0].content.at(-1).text,/Azur Lane/i);
        assert.match(body.input.messages[0].content.at(-1).text,/white silk robe/);
        return Response.json(responseFor('qwen'));
    });
    const before=JSON.stringify(simple),request=makeImageRequest(config,simple,null,draw);
    const budget=qwenPromptBudgetInfo(config.imageModel,request.prompt);
    assert.equal(budget.limit,1300);assert.equal(budget.approximate,true);assert.equal(budget.exceedsLimit,false);
    assert.equal(request.body.input.messages[0].content.at(-1).text,request.prompt);
    assert.equal(JSON.stringify(simple),before);
    const blob=await generate(config,config.imageKey,request,undefined,()=>{});
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);assert.equal(posts,1);
});

const studio=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const profileStart=studio.indexOf('    function applyStyleProfile('),profileEnd=studio.indexOf('    function galleryFilter(',profileStart);
const restoreStart=studio.indexOf('    function restoreWorkbenchSettings('),restoreEnd=studio.indexOf('    function initializeWorkbench(',restoreStart);
assert(profileStart>=0 && profileEnd>profileStart && restoreStart>=0 && restoreEnd>restoreStart);
const nativeSettingsUI=new Function('state','field','nativeImageOptions','Option',`
    const settings=()=>state.stored,text=key=>String(field(key).value ?? '').trim();
    const defaults=state.defaults,nativeProtocols=Object.keys(state.providers),naiRefInputs={};
    const clearRecipeStyle=()=>{},populateStyles=()=>{},saveDraw=()=>{},setDraw=()=>{},save=()=>{};
    const setNaiStyleOptions=(_options,enabled)=>{field('sendNaiStyle').checked=enabled;};
    const showArtistEditor=()=>{},currentArtist=()=>null,showTaskPreset=()=>{},showComfyWorkflow=()=>{};
    const DRAW_BRIEF_FIELDS={},comicView={invalidate(){}},refresh=async()=>{},comfyProfiles=null,styleProfiles=null,queueView=null,automatic=null,vibeView=null;
    const keyKinds=[],readKey=()=>'',activeRecipeRoute=()=>field('otherProtocol').value;
    let applyingProfile=false,draftStyle;
    const syncImageFields=()=>{
        const protocol=field('otherProtocol').value,allowed=nativeImageOptions(protocol,text(protocol+'Model'));
        for (const [suffix,values] of [['Aspect',allowed.aspects],['Resolution',allowed.resolutions]]) {
            const select=field(protocol+suffix),before=select.value;
            select.replaceChildren(...values.map(value=>new Option(value,value)));
            select.value=values.includes(before)?before:values.includes(defaults[protocol+suffix])?defaults[protocol+suffix]:values[0];
        }
    };
    ${studio.slice(profileStart,profileEnd)}
    ${studio.slice(restoreStart,restoreEnd)}
    return {applyStyleProfile,restoreWorkbenchSettings,syncImageFields};
`);
function nativeSettingsFixture() {
    const fields=new Map(),field=key=>{
        if(!fields.has(key)) {
            if(/(?:Aspect|Resolution)$/.test(key)) {
                let value='',options=[];
                fields.set(key,{get value(){return value;},set value(next){value=options.includes(next)?next:'';},
                    replaceChildren(...nodes){options=nodes.map(node=>node.value);value=options[0]??'';}});
            } else fields.set(key,{value:'',checked:false});
        }
        return fields.get(key);
    };
    const defaults={imageProvider:'other',otherProtocol:'seedream',seedreamModel:'doubao-seedream-5-5-261028',
        seedreamAspect:'2:3',seedreamResolution:'2K',seedreamWatermark:'default',qwenModel:'qwen-image-3.0-pro',qwenAspect:'2:3',qwenResolution:'2K'};
    const state={defaults,providers:{seedream:NATIVE_IMAGE_PROVIDERS.seedream,qwen:NATIVE_IMAGE_PROVIDERS.qwen},stored:{...defaults}};
    for(const [key,value]of Object.entries(defaults))if(!/(?:Aspect|Resolution)$/.test(key))field(key).value=value;
    const ui=nativeSettingsUI(state,field,nativeImageOptions,function Option(_label,value){this.value=value;});
    ui.syncImageFields();
    return {state,field,ui};
}
test('applying native style schemes restores resolution after switching away from Seedream 5.5',()=>{
    for(const [model,resolution]of [['seedream-4-5-251128','4K'],['seedream-5-0-lite-260128','3K']]) {
        const {state,field,ui}=nativeSettingsFixture();
        const snapshot={style:{kind:'default'},draw,connection:{imageProtocol:'seedream',imageProvider:'other',imageModel:model,
            seedreamAspect:'3:2',seedreamResolution:resolution,seedreamWatermark:'off'}};
        ui.applyStyleProfile(snapshot);
        assert.equal(field('seedreamModel').value,model);
        assert.equal(field('seedreamResolution').value,resolution);assert.equal(field('seedreamAspect').value,'3:2');
        assert.equal(state.stored.seedreamResolution,resolution);assert.equal(state.stored.seedreamWatermark,'off');
    }
});
test('restoring a backup preserves native model parameters even for an inactive native route',()=>{
    for(const active of ['seedream','qwen'])for(const [model,resolution]of [['seedream-4-5-251128','4K'],['seedream-5-0-lite-260128','3K']]) {
        const {state,field,ui}=nativeSettingsFixture();
        state.stored={...state.stored,otherProtocol:active,seedreamModel:model,seedreamResolution:resolution,seedreamAspect:'3:2',seedreamWatermark:'on'};
        const storedBefore=JSON.stringify(state.stored);
        ui.restoreWorkbenchSettings();
        assert.equal(field('seedreamModel').value,model);assert.equal(field('seedreamResolution').value,resolution);
        assert.equal(field('seedreamAspect').value,'3:2');assert.equal(field('seedreamWatermark').value,'on');
        assert.equal(field('qwenResolution').value,'2K');
        assert.equal(JSON.stringify(state.stored),storedBefore,'backfill must not change the just-imported stored configuration');
    }
});
const start=studio.indexOf('    function redrawConnection('),end=studio.indexOf('    function validateImageConnection(',start);
assert(start>=0 && end>start);
const replay=new Function('saved','live','tools',`
    const {endpoint,IMAGE_PATHS,knownNaiModel}=tools;
    const nativeProtocols=Object.keys(tools.providers),readConnections=()=>structuredClone(live),readOpenAIReferenceMode=()=> 'auto';
    ${studio.slice(start,end)}
    return redrawConnection(saved);
`);
test('history redraw restores each native aspect, resolution and watermark instead of taking current UI choices',()=>{
    for(const route of routes){
        const live=connectionFor(route),p=route.imageProtocol;
        live[p+'Base']='https://native-history.test';live[p+'Key']='current-device-secret';
        const saved={model:route.imageModel,imageProtocol:p,imageProvider:'other',nativeOptions:{aspect:'3:2',resolution:'2K',watermark:'on'}};
        const restored=replay(saved,live,{endpoint,IMAGE_PATHS,knownNaiModel,providers:NATIVE_IMAGE_PROVIDERS});
        assert.equal(restored[p+'Aspect'],'3:2');assert.equal(restored[p+'Resolution'],'2K');
        assert.equal(restored.imageKey,'current-device-secret');assert.equal(restored.imageBase,'https://native-history.test');
        if(p==='seedream')assert.equal(restored.seedreamWatermark,'on');
    }
});

test('native signed-image URLs are downloaded without forwarding generation credentials or resubmitting',async t=>{
    const calls=[];let current;
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        calls.push({url:String(url),init});
        if(new URL(url).hostname==='image-return.test'){
            assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');
            assert.equal(init.headers?.Authorization,undefined);
            return new Response(pixels,{headers:{'content-type':'image/png'}});
        }
        const imageURL='https://image-return.test/result.png?signature=fixture';
        return Response.json(current==='qwen'?{output:{choices:[{message:{content:[{image:imageURL}]}}]}}:{data:[{url:imageURL}]});
    });
    for(const route of [routes[0],routes[2]]){
        current=route.imageProtocol;const config=connectionFor(route),request=makeImageRequest(config,scene,null,draw);
        const blob=await generate(config,config.imageKey,request,undefined,()=>{});
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),pixels);
    }
    assert.equal(calls.filter(row=>row.init.method==='POST').length,2);
    assert.equal(calls.filter(row=>row.init.method!=='POST').length,2);
});

test('Qwen error payloads redact the configured key and failed image downloads never repeat paid POSTs',async t=>{
    const config=connectionFor(routes[2]),request=makeImageRequest(config,scene,null,draw);let calls=0,download=false;
    t.mock.method(globalThis,'fetch',async(url,init)=>{
        calls++;
        if(!download)return Response.json({code:'InvalidApiKey',message:'Echoed key '+config.imageKey});
        if(init.method==='POST')return Response.json({output:{choices:[{message:{content:[{image:'https://image-return.test/missing.png'}]}}]}});
        throw new TypeError('download blocked');
    });
    await assert.rejects(generate(config,config.imageKey,request,undefined,()=>{}),error=>{
        assert.match(error.message,/InvalidApiKey/);assert(!error.message.includes(config.imageKey));return true;
    });
    assert.equal(calls,1);download=true;calls=0;
    await assert.rejects(generate(config,config.imageKey,request,undefined,()=>{}),/无法下载|跨域|浏览器/);
    assert.equal(calls,2,'one POST plus one failed GET, without another generation request');
});
