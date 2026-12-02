import assert from 'node:assert/strict';
import test from 'node:test';
import {generate,makeImageRequest,MODELS,planComic,planPoster,planScene,supportsStyleImage} from '../src/api.js';
import {createArtistTemplate} from '../src/artist-template.js';
import {comicPanelOptions,comicSpec} from '../src/comics.js';
import {posterOptions} from '../src/poster.js';

// Protocol fixtures only: no provider account, GPU or paid image request.
const source={key:'selected-reply-and-swipe',index:17,selectedText:'她站在窗边。她伸手接过茶杯。',visualText:'她站在窗边。她伸手接过茶杯。',speaker:'Narrator'};
const scene={sourceQuote:'她站在窗边。',base:'matrix palace window',negative:'scene wires',shot:{framing:'full body',camera:'eye level',layout:'one centered woman',focus:'her face and silver clasp',lighting:'morning window light'},characters:[{id:'p1',positive:'adult woman, long black hair, violet eyes',outfit:'matrix white spirit silk robe, silver moon clasp, violet high heels',pose:'standing by the window',expression:'calm',negative:'scene sunglasses',side:'center',depth:'midground'}],interactions:[]};
const poster={appearance:scene.characters[0].positive,outfit:scene.characters[0].outfit,pose:'standing',expression:'calm',background:'matrix palace window',lighting:'morning window light'};
const artist=createArtistTemplate({name:'matrix finished prompt',mode:'adaptive',positive:'1.2::artist:fixed_matrix::, old courtyard, old violet coat, etched matrix shading',negative:'matrix_style_defect, old umbrella'}, {positive:[{index:0,kind:'fixed'},{index:1,kind:'scene'},{index:2,kind:'scene'},{index:3,kind:'fixed'}],negative:[{index:0,kind:'fixed'},{index:1,kind:'scene'}]});
const reference={name:'matrix uploaded reference',reference:true,line:'matrix cobalt hatching',color:'pale cobalt accents',rendering:'matrix cobalt hatching',naiTags:{style:['matrix cobalt hatching']}};
const image64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const pixelBytes=Uint8Array.from(Buffer.from(image64,'base64'));
const attachment={image:{type:'image/png',data:image64,blob:new Blob([pixelBytes],{type:'image/png'})},naiData:'matrix-style-pixels',options:{enabled:true,strength45:0.8,fidelity45:0.2,strength5:2}};
const graph={name:'matrix graph',graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:'old positive'}},'2':{class_type:'CLIPTextEncode',inputs:{text:'old negative'}},'3':{class_type:'SaveImage',inputs:{images:['1',0]}}},positive:'["1","text"]',negative:'["2","text"]',output:'3'};
const routes=[...MODELS.map(imageModel=>({imageProtocol:'nai',imageProvider:'official',imageModel})),{imageProtocol:'openai',imageModel:'gpt-image-2'},{imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},{imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'},...['tags','prose'].map(comfyPromptMode=>({imageProtocol:'comfy',comfyPromptMode,comfyWorkflow:graph}))];
const draw={seed:37,width:832,height:1216,count:1,quality:true};
const spec=comicSpec('two',1);

for (const mode of ['illustration','comic','poster']) for (const kind of ['default','reference','artist']) {
    test(`${mode} / ${kind}: planner, request and simulated image decoding across seven routes`,async t=>{
        const style=kind==='artist'?{artist}:kind==='reference'?reference:null;
        let nextPlan,visionCalls=0,imagePosts=0;
        t.mock.method(globalThis,'fetch',async(url,init={})=>{
            const path=new URL(url).pathname;
            if (path.endsWith('/chat/completions')) {
                visionCalls++;
                const {messages}=JSON.parse(init.body),input=JSON.parse(messages[1].content);
                if (mode==='poster') {
                    assert.equal(input.character.name,'matrix archived woman');
                    assert.equal(input.selectedReply,undefined);
                } else assert.equal(input.selectedReply,source.selectedText);
                if (kind==='artist') {
                    assert.match(input.lockedArtistPrompt.positiveTemplate,/1\.2::artist:fixed_matrix::/);
                    assert.doesNotMatch(JSON.stringify(input.lockedArtistPrompt),/old courtyard|old violet coat|old umbrella/);
                } else assert.equal(input.lockedArtistPrompt,undefined);
                if (mode!=='poster') {
                    if (kind==='default') assert.match(messages[0].content,/contemporary Azur Lane/);
                    else assert.doesNotMatch(messages[0].content,/contemporary Azur Lane/);
                }
                return Response.json({choices:[{message:{content:JSON.stringify(nextPlan)}}]});
            }
            if (path.endsWith('/history/matrix-task')) return Response.json({'matrix-task':{status:{status_str:'success',completed:true},outputs:{'3':{images:[{filename:'matrix.png',type:'output'}]}}}});
            if (path.endsWith('/view')) return new Response(pixelBytes,{headers:{'content-type':'image/png'}});
            assert.equal(init.method,'POST');imagePosts++;
            if (path.endsWith('/prompt')) return Response.json({prompt_id:'matrix-task'});
            if (path.endsWith('/interactions')) return Response.json({status:'completed',steps:[{type:'model_output',content:[{type:'image',data:image64}]}]});
            return Response.json({data:[{b64_json:image64}]});
        });
        for (const route of routes) {
            let connection={...route,visionBase:'https://matrix-planner.test/v1',visionModel:'matrix',imageBase:'https://matrix-image.test/v1',naiModel:route.imageModel,...(kind==='artist'?{artistString:artist}:{}),referenceStyle:kind==='reference'};
            let plan,options=draw;
            if (mode==='poster') {
                nextPlan=poster;
                plan=await planPoster(connection,'mock-key',{name:'matrix archived woman',facts:{hair:'long black hair'}},'quiet window');
                ({connection,draw:options}=posterOptions(connection,draw));
            } else if (mode==='comic') {
                nextPlan={title:'杯中晨光',panels:[{scene,letters:[{type:'dialogue',anchor:'auto',text:'早上好。'}]},{scene:{...scene,sourceQuote:'她伸手接过茶杯。'},letters:[]}]};
                const comic=await planComic(connection,'mock-key',source,[],spec);
                plan=comic.panels[0].scene;
                assert.equal(comic.panels[0].letters[0].text,'早上好。');
                ({connection,draw:options}=comicPanelOptions(connection,draw,spec.cells[0],0));
            } else {
                nextPlan=scene;
                plan=await planScene(connection,'mock-key',source,[]);
            }
            const request=makeImageRequest(connection,plan,style,options,[],connection.imageProtocol==='comfy'?undefined:attachment);
            const positive=request.comfy?.positive ?? request.prompt;
            const transmitted=positive+'\n'+(request.comfy?.negative ?? request.body.parameters?.negative_prompt ?? '')+'\n'+(request.body.parameters?.characterPrompts?.map(role=>role.prompt).join('\n') ?? '');
            for (const detail of ['long black hair','violet eyes','matrix white spirit silk robe','silver moon clasp','violet high heels']) assert(transmitted.includes(detail),`${mode}/${kind}/${route.imageProtocol}: ${detail}`);
            assert.doesNotMatch(transmitted,/早上好。|old courtyard|old violet coat|old umbrella/);
            if (kind==='default') assert.match(positive,/azur lane/i);
            else {
                assert.doesNotMatch(positive,/azur lane/i);
                if (kind==='reference') assert.match(positive,/matrix cobalt hatching/);
                else assert.match(positive,/1\.2::artist:fixed_matrix::/);
            }
            assert.equal(!!request.styleImage,kind==='reference'&&supportsStyleImage(connection));
            const blob=await generate(connection,'mock-key',request,undefined,()=>{});
            assert.equal(blob.type,'image/png');
            assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),pixelBytes);
        }
        assert.equal(visionCalls,routes.length);
        assert.equal(imagePosts,routes.length);
    });
}

test('Comfy prose reference metadata sends fixed and scene exclusions to the selected negative node',()=>{
    const embeddedPrompt={name:'PNG metadata',mode:'raw',positive:'1.2::artist:metadata_matrix::, {{scene}}',negative:'matrix frozen negative, {{negative}}'};
    for (const embedded of [false,true]) for (const separate of [false,true]) {
        const workflow=separate?graph:{...graph,negative:''};
        const style={...reference,negative:'matrix extra negative',...(embedded?{embeddedPrompt}:{})};
        const request=makeImageRequest({imageProtocol:'comfy',comfyPromptMode:'prose',comfyWorkflow:workflow},scene,style,draw);
        const {positive,negative}=request.comfy;
        const exclusions=['matrix extra negative','scene wires','scene sunglasses','bad hands',...(embedded?['matrix frozen negative']:[])];
        if (separate) {
            for (const value of exclusions) {
                assert(negative.includes(value),value);
                assert(!positive.includes(value),value);
            }
            assert.equal(request.body.prompt['2'].inputs.text,negative);
        } else for (const value of exclusions) assert(positive.includes(value),value);
        if (embedded) assert(positive.includes('1.2::artist:metadata_matrix::'));
    }
});
