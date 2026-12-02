import assert from 'node:assert/strict';
import test from 'node:test';
import {MODELS,compileImagePrompt,planScene,makeImageRequest,generate} from '../src/api.js';
import {importComfyWorkflow} from '../src/comfyui.js';

const blob64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const imageBytes=Buffer.from(blob64,'base64');
const source={visualText:'桥灯下，她抬手把折好的信递给来客。'};
const scene={
    base:'stone bridge with one lantern, photorealistic, film grain',
    characters:[
        {positive:'woman with deep blue hair, realistic face',negative:'anime face, hat',id:'p1',outfit:'ivory linen jacket',side:'left'},
        {positive:'gray-haired courier',id:'p2',outfit:'dark coat',side:'right'}
    ],
    shot:{camera:'view from slightly below, 85mm portrait lens',lighting:'light from the lantern to the left, photographic bokeh'},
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
                assert.match(body.messages[0].content,/highest art priority: contemporary Azur Lane female character splash art \(2023 onward\)/);
                assert.match(body.messages[0].content,/Keep explicitly requested lens cues and describe their visible effect/);
                return Response.json({choices:[{message:{content:JSON.stringify(scene)}}]});
            }
            assert.equal(stage++,1);
            submitted++;
            const actual=body.prompt ?? body.input;
            assert.equal(typeof actual,'string');
            assert.match(actual,/soft painted color transitions/i);
            assert.match(actual,/tapered (?:lineart|outlines)/i);
            assert.match(actual,/view from slightly below/);
            assert.doesNotMatch(actual,/takes the sword|^.*stone bridge with one lantern, photorealistic/m);
            assert.doesNotMatch(actual,/Character reference images:|Optional reference accents:/);
            if (route.imageProtocol==='nai') {
                assert.match(actual,/^2d anime illustration, azur lane style, polished anime game character splash art/);
                assert.match(actual+' '+body.parameters.characterPrompts[0].prompt,/expressive anime eyes/i);
                assert.doesNotMatch(actual,/85mm|film grain|photographic bokeh/);
                assert.match(body.parameters.negative_prompt,/photorealistic.*fused fingers/);
                assert.doesNotMatch(JSON.stringify(body),/director_reference_images/);
                assert.match(body.parameters.characterPrompts[0].prompt,/ivory linen jacket.*paper letter/);
                assert.doesNotMatch(body.parameters.characterPrompts[0].prompt,/realistic face/);
                assert.equal(body.parameters.characterPrompts[0].uc,'hat');
                return new Response(imageBytes,{headers:{'Content-Type':'image/png'}});
            }
            assert.match(actual,/^.*visual standard of contemporary Azur Lane female character splash art \(2023 onward\)/);
            assert.match(actual,/highest-priority art direction/);
            assert.match(actual,/anime facial features/i);
            assert.match(actual,/peach halftones/i);
            assert.match(actual,/fabric weave/i);
            assert.match(actual,/85mm portrait lens/);
            assert.match(actual,/film grain/);
            assert.match(actual,/photographic bokeh/);
            assert.doesNotMatch(actual,/two or three crisp cel-shadow masses/);
            assert.match(actual,/ivory linen jacket/);
            assert.match(actual,/Avoid for this subject: hat/);
            assert.doesNotMatch(actual,/woman with deep blue hair, realistic face/);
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
    assert.doesNotMatch(nai.base,/anime eyes|character focal point|hair locks/);
    const gpt=compileImagePrompt('openai',landscape);
    assert.match(gpt.base,/Arrange foreground, midground and background/);
    assert.doesNotMatch(gpt.base,/anime facial features|layered irises|graphic catchlights/);
    assert.notEqual(compileImagePrompt('grok',landscape).base,gpt.base);

    const withArtist={artist:{name:'Ink',positive:'ink drawing, {{scene}}, rough paper',negative:'glossy CG'}};
    const custom=compileImagePrompt('nai',landscape,withArtist);
    assert.equal(custom.base,'ink drawing, empty glazed-tile courtyard in the rain, rough paper');
    assert.equal(custom.negative,'glossy CG');
});

const textilePortrait={base:'a woman by a lantern on an arched bridge',negative:'',characters:[{
    positive:'white silk jacquard with woven motifs, sheer gauze sleeves with lotus embroidery',negative:''
}]};
const textileTags=/tone-on-tone woven motifs|fine embroidery stitches|sheer weave following folds/gi;

test('default fabric rendering separates woven motifs, stitching and gauze without adding them to plain clothing',()=>{
    const tags=compileImagePrompt('nai',textilePortrait);
    const naiText=[tags.base,...tags.characters.map(role=>role.positive)].join(', ');
    assert.match(naiText,/tone-on-tone woven motifs/i);
    assert.match(naiText,/fine embroidery stitches/i);
    assert.match(naiText,/sheer weave following folds/i);

    const prose=compileImagePrompt('openai',textilePortrait).base;
    assert.match(prose,/tone-on-tone woven motifs/i);
    assert.match(prose,/individual embroidery stitches/i);
    assert.match(prose,/layered gauze/i);

    for (const [outfit,expected] of [
        ['white silk jacquard with woven motifs',['tone-on-tone woven motifs']],
        ['linen coat with lotus embroidery',['fine embroidery stitches']],
        ['sheer gauze sleeves',['sheer weave following folds']],
        ['plain linen coat',[]]
    ]) {
        const plan={...textilePortrait,characters:[{positive:outfit,negative:''}]};
        const caption=compileImagePrompt('nai',plan);
        const prompt=[caption.base,...caption.characters.map(role=>role.positive)].join(', ');
        assert.deepEqual(prompt.match(textileTags) ?? [],expected,outfit);
    }
});

test('fine silk rendering follows the specified fabric and leaves rough plant fibers intact',()=>{
    for (const [outfit,silk] of [
        ['white spun silk robe',true],
        ['pale spirit silk robe',true],
        ['银白灵丝裙',true],
        ['coarse unbleached linen coat',false],
        ['rough cotton smock',false],
        ['coarse jute apron',false]
    ]) {
        const plan={...textilePortrait,characters:[{positive:outfit,negative:''}]};
        const nai=compileImagePrompt('nai',plan);
        const caption=[nai.base,...nai.characters.map(role=>role.positive)].join(', ');
        assert.equal(caption.includes('fine tightly woven silk'),silk,outfit);
        assert(nai.characters[0].positive.includes(outfit),outfit);

        const prose=compileImagePrompt('openai',plan).base;
        assert(prose.includes('Subject 1 in the scene. '+outfit),outfit);
        assert.match(prose,/Follow the specified fabric and trim/i);
        assert.match(prose,/tightly woven fine silk/i);
        assert.match(prose,/larger yarns[^.]+cloth specified as coarse/i);
    }
});

test('default material finish preserves intentionally shiny materials and literal plastic props',()=>{
    const details=['patent leather heels','latex sleeve','metallic fabric sash','a plastic figurine held in her hand'];
    const positive=['woman by the lantern',...details,'plastic figurine style','plastic figurine rendering'].join(', ');
    const plan={base:'a lantern-lit bridge',negative:'',characters:[{positive,negative:''}]};
    const nai=compileImagePrompt('nai',plan);
    const prose=compileImagePrompt('openai',plan).base;
    const proseSubject=prose.split('\n\n').find(block=>block.startsWith('Subject 1 in the scene. '));
    for (const caption of [nai.characters[0].positive,proseSubject]) {
        for (const detail of details) assert(caption.includes(detail),detail);
        assert.doesNotMatch(caption,/plastic figurine (?:style|rendering)/i);
    }

    const negativeTags=nai.negative.split(', ');
    assert(negativeTags.includes('plastic figurine rendering'));
    for (const tag of ['plastic figurine','plastic','patent leather','latex','metallic fabric sheen']) {
        assert(!negativeTags.includes(tag),tag);
    }
    const proseExclusions=prose.split('\n\n').find(block=>block.startsWith('Exclude '));
    assert.doesNotMatch(proseExclusions,/plastic figurine\b(?! rendering)|patent leather|latex|long metallic reflections on cloth/i);
    for (const rule of [/For polished metal/i,/For faceted gems/i,/For jade and pearls/i,/For visible footwear/i]) {
        assert.match(prose,rule);
    }
});

test('the fabric finish does not override a deliberately selected artist string',()=>{
    const artist={name:'Ink',positive:'ink drawing, {{scene}}, rough paper',negative:'glossy CG'};
    const nai=compileImagePrompt('nai',textilePortrait,{artist});
    assert.equal(nai.base,'ink drawing, '+textilePortrait.base+', rough paper');
    assert.deepEqual(nai.characters,textilePortrait.characters);
    const prose=compileImagePrompt('openai',textilePortrait,{artist}).base;
    assert.match(prose,/^ink drawing, a woman by a lantern/);
    assert.match(prose,/white silk jacquard with woven motifs/);
    assert.doesNotMatch(prose,/tone-on-tone woven motifs|individual embroidery stitches|layered gauze/i);
});

const manualPortrait={
    base:'1girl, sitting by a lantern in a linen coat, realistic face, PBR textures, commercial product photography lighting',
    negative:'anime face, hand-drawn rendering, cel shading, hat',
    characters:[]
};

test('manual portraits retain the figure finish and discard competing rendering cues',()=>{
    const nai=compileImagePrompt('nai',manualPortrait);
    const prose=compileImagePrompt('openai',manualPortrait).base;
    const depiction=prose.split('\n\n').find(block=>block.startsWith('Scene to illustrate: '));
    for (const scene of [nai.base,depiction]) {
        assert.match(scene,/sitting by a lantern in a linen coat/);
        assert.doesNotMatch(scene,/\brealistic face\b|PBR textures|commercial product photography/i);
    }
    assert.match(nai.base,/expressive anime eyes/i);
    assert.match(prose,/anime facial features/i);
    assert.match(nai.negative,/(?:^|, )hat\b/);
    assert.doesNotMatch(nai.negative,/anime face|hand-drawn rendering|cel shading/i);
    assert.match(prose,/Scene exclusions: hat\b/);
});

test('ComfyUI prose uses default artwork and clean scene exclusions with a bound negative node',()=>{
    const graph={
        1:{class_type:'CLIPTextEncode',inputs:{text:'original positive'}},
        2:{class_type:'CLIPTextEncode',inputs:{text:'original negative'}},
        3:{class_type:'KSampler',inputs:{positive:['1',0],negative:['2',0]}}
    };
    const comfyWorkflow=importComfyWorkflow(JSON.stringify(graph),'Fixture');
    const request=makeImageRequest({imageProtocol:'comfy',comfyPromptMode:'prose',comfyWorkflow},manualPortrait,null,{seed:21});
    assert.match(request.body.prompt[1].inputs.text,/anime facial features/i);
    const negative=request.body.prompt[2].inputs.text;
    assert.match(negative,/photorealistic/);
    assert.match(negative,/(?:^|, )hat\b/);
    assert.doesNotMatch(negative,/anime face|hand-drawn rendering|cel shading/i);
    assert.equal(comfyWorkflow.graph[2].inputs.text,'original negative');
});

test('replaying stored default prompts replaces rendering instructions instead of stacking them',()=>{
    const sharedTags=[
        '2d anime illustration','azur lane style','polished anime game character splash art','fine tapered lineart',
        'colored inner lineart','clear silhouette','layered cel shading'
    ];
    const historicalTags=[
        ['soft painted color transitions','colored reflected light','detailed anime eyes','layered hair locks',
            'graphic hair highlights','painted fabric folds','fine costume details','distinct material highlights','readable hands'],
        ['clean broad shadow shapes','soft painted color transitions','selective edge highlights','expressive anime eyes',
            'simplified drawn nose and mouth','layered hair locks','graphic hair highlights','light peach skin halftones',
            'small painted skin highlights','painted fabric folds','fine directional fabric weave',
            'material-specific painted highlights','readable hands']
    ];
    const nai=compileImagePrompt('nai',textilePortrait);
    for (const tags of historicalTags) {
        const base=[...sharedTags,...tags,'character focal point',textilePortrait.base].join(', ');
        assert.deepEqual(compileImagePrompt('nai',{...textilePortrait,base}),nai);
    }
    const previousTextileBase=[...sharedTags,...historicalTags[1],'character focal point','tone-on-tone woven motifs',
        'fine embroidery stitches','sheer weave following folds',textilePortrait.base].join(', ');
    assert.deepEqual(compileImagePrompt('nai',{...textilePortrait,base:previousTextileBase}),nai);
    const previousExclusions=[
        '3d render','cgi','photorealistic','live action','realistic face','realistic skin texture','skin pores',
        'waxy skin','plastic skin','doll-like face','plastic figurine','metallic fabric sheen','flat vector art',
        'thick uniform outlines','muddy shading','uniform detail density','extra limbs','fused fingers','floating accessories'
    ].join(', ');
    assert.deepEqual(compileImagePrompt('nai',{...textilePortrait,base:previousTextileBase,negative:previousExclusions+', hat'}),
        {...nai,negative:nai.negative+', hat'});
    const userExclusions='plastic figurine, metallic fabric sheen';
    const userCaption=compileImagePrompt('nai',{...textilePortrait,negative:userExclusions});
    assert.equal(userCaption.negative,nai.negative+', '+userExclusions);
    assert.deepEqual(compileImagePrompt('nai',nai),nai);

    const prose=compileImagePrompt('openai',textilePortrait);
    assert.deepEqual(compileImagePrompt('openai',prose),prose);
});
