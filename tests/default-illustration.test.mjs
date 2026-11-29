import assert from 'node:assert/strict';
import test from 'node:test';
import {MODELS,compileImagePrompt,planScene,makeImageRequest,generate} from '../src/api.js';

const blob64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const imageBytes=Buffer.from(blob64,'base64');
const source={visualText:'桥灯下，她抬手把折好的信递给来客。'};
const scene={
    base:'stone bridge with one lantern, photorealistic',
    characters:[
        {positive:'woman with deep blue hair',id:'p1',outfit:'ivory linen jacket',side:'left'},
        {positive:'gray-haired courier',id:'p2',outfit:'dark coat',side:'right'}
    ],
    shot:{camera:'view from slightly below, 85mm portrait lens',lighting:'light from the lantern to the left'},
    interactions:[{actor:'p1',target:'p2',action:'offers a folded letter',object:'paper letter',holder:'p1',contact:'one hand pinches its edge'},
        {actor:'p99',action:'takes the sword'}]
};

test('API-only illustration compiles once and receives an image on every normal line',async()=>{
    const routes=[
        {imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[0]},
        {imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[1]},
        {imageProtocol:'openai',imageModel:'gpt-image-2'},
        {imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'},
        {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'}
    ];
    for (const route of routes) {
        let stage=0,submitted=0;
        const config={...route,visionBase:'https://planner.test/v1',visionModel:'fixture',imageBase:'https://image.test'};
        globalThis.fetch=async (url,options)=>{
            const body=JSON.parse(options.body);
            if (String(url).startsWith('https://planner.test')) {
                assert.equal(stage++,0);
                const input=JSON.parse(body.messages[1].content);
                assert.deepEqual(input.optionalAppearance,[]);
                assert.equal(input.lockedArtistPrompt,undefined);
                assert.equal(input.drawingBrief,undefined);
                assert.match(body.messages[0].content,/fixed contemporary Azur Lane 2D/);
                return Response.json({choices:[{message:{content:JSON.stringify(scene)}}]});
            }
            assert.equal(stage++,1);
            submitted++;
            const actual=body.prompt ?? body.input;
            assert.equal(typeof actual,'string');
            assert.match(actual,/Azur Lane/i);
            assert.match(actual,/tapered (?:lineart|outlines)/i);
            assert.match(actual,/view from slightly below/);
            assert.doesNotMatch(actual,/85mm|takes the sword|^.*stone bridge with one lantern, photorealistic/m);
            assert.doesNotMatch(actual,/Character reference images:|Optional reference accents:/);
            if (route.imageProtocol==='nai') {
                assert.match(body.parameters.negative_prompt,/photorealistic.*fused fingers/);
                assert.doesNotMatch(JSON.stringify(body),/director_reference_images/);
                assert.match(body.parameters.characterPrompts[0].prompt,/ivory linen jacket.*paper letter/);
                return new Response(imageBytes,{headers:{'Content-Type':'image/png'}});
            }
            assert.match(actual,/ivory linen jacket/);
            assert.match(actual,/offers a folded letter/);
            assert.match(actual,/Exclude live-action photography/);
            if (route.imageProtocol==='gemini') return Response.json({status:'completed',steps:[
                {type:'model_output',content:[{type:'image',data:blob64}]}]});
            return Response.json({data:[{b64_json:blob64}]});
        };
        const compiled=await planScene(config,'prompt-test-key',source,[]);
        assert.equal(compiled.shot.framing,'scene-wide view');
        assert.equal(compiled.interactions.length,1);
        const request=makeImageRequest(config,compiled,null,{seed:9});
        assert.doesNotMatch(request.path,/edits/);
        const blob=await generate(config,'image-test-key',request,undefined,()=>{});
        assert.equal(blob.type,'image/png');
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),imageBytes);
        assert.equal(submitted,1);
    }
});

test('style adaptation respects specific framing, a setting without people, and artist mode',()=>{
    const landscape={base:'empty glazed-tile courtyard in the rain',characters:[],negative:''};
    const nai=compileImagePrompt('nai',landscape);
    assert.doesNotMatch(nai.base,/detailed anime eyes|character focal point|hair locks/);
    const gpt=compileImagePrompt('openai',landscape);
    assert.match(gpt.base,/Arrange foreground, midground and background/);
    assert.doesNotMatch(gpt.base,/layered irises|graphic catchlights/);
    assert.notEqual(compileImagePrompt('grok',landscape).base,gpt.base);

    const withArtist={artist:{name:'Ink',positive:'ink drawing, {{scene}}, rough paper',negative:'glossy CG'}};
    const custom=compileImagePrompt('nai',landscape,withArtist);
    assert.equal(custom.base,'ink drawing, empty glazed-tile courtyard in the rain, rough paper');
    assert.equal(custom.negative,'glossy CG');
});
