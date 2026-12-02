import assert from 'node:assert/strict';
import test from 'node:test';
import {compileImagePrompt,makeImageRequest,naiBody,MODELS,planScene} from '../src/api.js';

// Compiler/controlled-planner tests only; no image service or paid model calls.
const fresh={base:'one adult woman by a quiet window',negative:'rain',characters:[{positive:'adult woman, black hair, jade earrings',negative:'red scarf'}]};
const reference={reference:true,line:'sculptural edge transitions',rendering:'photorealistic 3d rendering',avoid:['toon shader bands']};
const artist={name:'deliberate 3D artist',mode:'raw',positive:'1.35::photorealistic sculpture, artist:exact_example::, {{scene}}',negative:'broken carved edges, {{negative}}'};
const defaultDirective=/azur lane style|contemporary Azur Lane|polished anime game character splash art|2d anime illustration/i;
const renderedDefault=()=>{
    const body=naiBody(MODELS[0],fresh,null,{seed:4});
    return {base:body.input,negative:body.parameters.negative_prompt,
        characters:body.parameters.characterPrompts.map(role=>({positive:role.prompt,negative:role.uc}))};
};

test('fresh default, reference and artist compilation use their own art source across tag and prose routes',()=>{
    for(const protocol of ['nai','openai','gemini','grok','qwen','seedream','minimax']){
        assert.match(compileImagePrompt(protocol,fresh,null).base,defaultDirective,protocol);
        const ref=compileImagePrompt(protocol,fresh,reference),selected=compileImagePrompt(protocol,fresh,{artist});
        assert.doesNotMatch(ref.base,defaultDirective,protocol+' reference');
        assert.doesNotMatch(selected.base,defaultDirective,protocol+' artist');
        assert.match(ref.base,/photorealistic 3d rendering/,protocol);
        assert(selected.base.includes('1.35::photorealistic sculpture, artist:exact_example::'),protocol+' artist bytes');
        assert.match(JSON.stringify(ref),/black hair/);assert.match(JSON.stringify(selected),/black hair/);
    }
});

test('switching a compiled current default NAI plan to reference removes only the workshop default exclusion prefix',()=>{
    const compiled=renderedDefault(),output=compileImagePrompt('nai',compiled,reference);
    assert.doesNotMatch(output.negative,/\b(?:3d render|cgi|photorealistic|flat vector art|realistic face)\b/);
    assert.match(output.negative,/rain/);assert.match(output.negative,/bad anatomy/);
    assert.match(output.characters[0].negative,/red scarf/);
    assert.doesNotMatch(output.base,defaultDirective);assert.match(output.base,/photorealistic 3d rendering/);
});

test('switching a compiled current default NAI plan to artist removes inherited exclusions while preserving the selected original template',()=>{
    const output=compileImagePrompt('nai',renderedDefault(),{artist});
    assert(output.base.includes('1.35::photorealistic sculpture, artist:exact_example::'));
    assert.match(output.negative,/broken carved edges/);assert.match(output.negative,/rain/);
    assert.doesNotMatch(output.negative,/\b(?:3d render|cgi|photorealistic|flat vector art|realistic face)\b/);
    assert.doesNotMatch(output.base,defaultDirective);
});

test('reference compilation cannot inherit exact competing workshop art tags from scene and character fields',()=>{
    const polluted={...fresh,base:'azur lane style, polished anime game character splash art, '+fresh.base,
        characters:[{positive:fresh.characters[0].positive+', 2d anime illustration, fine tapered lineart',negative:'rain'}]};
    for(const protocol of ['nai','openai','comfy']){
        const output=compileImagePrompt(protocol,polluted,reference);
        assert.doesNotMatch(output.base,defaultDirective,protocol);
        assert.doesNotMatch(JSON.stringify(output),/fine tapered lineart/);
        assert.match(JSON.stringify(output),/jade earrings/);
        assert.match(output.base,/photorealistic 3d rendering/);
    }
});

test('artist compilation cannot inherit exact competing workshop art tags from a separately edited scene',()=>{
    const polluted={...fresh,base:'2d anime illustration, polished anime game character splash art, '+fresh.base,
        characters:[{positive:fresh.characters[0].positive+', fine tapered lineart',negative:'rain'}]};
    for(const protocol of ['nai','openai','comfy-tags','comfy']){
        const output=compileImagePrompt(protocol,polluted,{artist});
        assert.doesNotMatch(JSON.stringify(output),defaultDirective,protocol);
        assert.doesNotMatch(JSON.stringify(output),/fine tapered lineart/);
        assert(output.base.includes('1.35::photorealistic sculpture, artist:exact_example::'));
        assert.match(JSON.stringify(output),/jade earrings/);
    }
});

test('automatic NAI quality is disabled for artist strings and does not silently become default art for a reference',()=>{
    for(const model of MODELS){
        const selected=naiBody(model,fresh,{artist},{seed:4,quality:true});
        assert.equal(selected.parameters.qualityToggle,false);
        assert.doesNotMatch(selected.input,/very aesthetic|masterpiece|azur lane style/);
        const ref=naiBody(model,fresh,reference,{seed:4,quality:false});
        assert.equal(ref.parameters.qualityToggle,false);assert.doesNotMatch(ref.input,/very aesthetic|masterpiece|azur lane style/);
        const normal=naiBody(model,fresh,null,{seed:4,quality:true});
        assert.equal(normal.parameters.qualityToggle,true);assert.match(normal.input,/azur lane style/);
    }
});

test('a planner or optional task preset cannot reintroduce workshop default directives into outgoing reference or artist requests',async t=>{
    let inspected=[];
    const polluted={sourceQuote:'她站在窗边',base:'azur lane style, 2d anime illustration, one adult woman by a window',
        characters:[{id:'p1',positive:'adult woman, black hair, jade earrings, polished anime game character splash art'}],negative:'rain'};
    t.mock.method(globalThis,'fetch',async(_url,options)=>{
        inspected.push(JSON.parse(options.body));
        return Response.json({choices:[{message:{content:JSON.stringify(polluted)}}]});
    });
    for(const style of [reference,{artist}]){
        const config={imageProtocol:'openai',imageModel:'gpt-image-2.6',visionBase:'https://planner.fixture/v1',visionModel:'fixture',
            referenceStyle:!!style.reference,artistString:style.artist,taskPresets:{illustration:'Use the source art style only.'}};
        const plan=await planScene(config,'LOCAL-ONLY',{visualText:'她站在窗边',speaker:'Narrator'},[]);
        const request=makeImageRequest(config,plan,style,{seed:4});
        assert.doesNotMatch(request.prompt,defaultDirective);
        assert.match(request.prompt,/jade earrings/);
    }
    for(const request of inspected)assert.doesNotMatch(request.messages[0].content,/contemporary Azur Lane/);
});


test('selected reference descriptions and artist original bytes keep the same words that are removed only from the scene layer',()=>{
    const literal='1.15::azur lane style, fine tapered lineart::';
    const chosen={name:'explicit original',mode:'raw',positive:literal+', {{scene}}',negative:'3d render, {{negative}}'};
    const ref={reference:true,line:'fine tapered lineart',rendering:'azur lane style with deliberately flat fills'};
    for(const protocol of ['nai','openai','comfy-tags']){
        const output=compileImagePrompt(protocol,fresh,{artist:chosen});
        assert(output.base.includes(literal));assert.match(JSON.stringify(output),/3d render/);
        assert.match(compileImagePrompt(protocol,fresh,ref).base,/fine tapered lineart/);
    }
});

test('physical garment facts and individually written scene exclusions survive selected-style cleanup',()=>{
    const plan={base:'one adult woman in a palace',negative:'photorealistic, rain',characters:[{positive:'black hair, white silk robe, fine directional fabric weave, precise 3D-printed metal brooch, navy uniform',negative:'red scarf'}]};
    for(const style of [reference,{artist}]){
        const output=compileImagePrompt('nai',plan,style);
        assert.match(output.characters[0].positive,/white silk robe, fine directional fabric weave, precise 3D-printed metal brooch, navy uniform/);
        assert.match(output.negative,/photorealistic/);assert.match(output.negative,/rain/);assert.match(output.characters[0].negative,/red scarf/);
    }
});


test('individually supplied negative art words and neutral scene readability are never treated as a default negative wrapper',()=>{
    const plan={base:'one adult woman by a window',negative:'2d anime illustration, azur lane style',characters:[{positive:'adult woman, readable hands, clear silhouette, white silk robe',negative:'fine tapered lineart'}]};
    for(const style of [reference,{artist}]){
        const output=compileImagePrompt('nai',plan,style);
        assert.match(output.negative,/2d anime illustration, azur lane style/);
        assert.equal(output.characters[0].negative,'fine tapered lineart');
        assert.match(output.characters[0].positive,/readable hands, clear silhouette, white silk robe/);
    }
});
