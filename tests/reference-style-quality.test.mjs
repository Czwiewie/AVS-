import assert from 'node:assert/strict';
import test from 'node:test';
import {extractStyle,makeImageRequest,compileImagePrompt,MODELS} from '../src/api.js';
import {createArtistTemplate} from '../src/artist-template.js';
import {sceneInstruction} from '../src/planning.js';

const traits={line:'fine tinted linework with delicate broken inner contours',color:'soft pastel palette with pale lavender shadows',
    light:'bright diffused backlight and smooth transitions',rendering:'smooth airbrushed surfaces with restrained reflections',
    composition:'quiet background with locally concentrated detail'};
const plan={base:'palace window, one woman',negative:'cropped feet',shot:{framing:'full body',camera:'eye level',
    layout:'one woman centered',focus:'her face and clothing',lighting:'warm window light'},characters:[{
        id:'p1',positive:'adult woman, tall hourglass figure, narrow waist, long legs, violet eyes, long black hair',
        outfit:'white spirit silk dress, fine woven motifs, jade hairpin in a gold mount, white high heels',
        pose:'standing',expression:'calm',gaze:'toward the window',side:'center',depth:'midground',negative:'short hair'
    }],interactions:[]};
const style={name:'reference',reference:true,...traits};
const config=model=>({imageProtocol:'nai',imageModel:model,imageProvider:'official'});
const completion=value=>Response.json({choices:[{message:{content:JSON.stringify(value)}}]});

test('reference mode keeps appearance, body and wardrobe facts with its own neutral completion layer',()=>{
    for (const model of MODELS) {
        const request=makeImageRequest(config(model),plan,style,{seed:23,quality:false});
        const role=request.body.parameters.characterPrompts[0];
        for (const value of ['hourglass figure','narrow waist','long legs','violet eyes','white spirit silk dress','jade hairpin','white high heels']) assert(role.prompt.includes(value),value);
        assert.equal(role.uc,'short hair');
        assert.match(request.prompt,/fine lineart|colored lineart/);
        assert.match(request.prompt,/coherent lighting/);
        assert.match(request.body.parameters.negative_prompt,/bad hands/);
        assert.doesNotMatch(request.prompt,/azur lane|light peach skin halftones|simplified drawn nose/i);
        assert.doesNotMatch(request.body.parameters.negative_prompt,/3d render|photorealistic|realistic face|skin pores|plastic skin|thick uniform outlines/i);
        assert(!request.prompt.includes(traits.line));
    }
    const realistic={...style,rendering:'photorealistic skin and physically based 3d rendering'};
    const rendered=compileImagePrompt('nai',{base:'portrait',negative:'',characters:[{positive:'realistic face, long black hair',negative:''}]},realistic);
    assert.match(rendered.base,/photorealistic|3d rendering/);
    assert.equal(rendered.characters[0].positive,'realistic face, long black hair');
});

test('reference quality follows the user switch and the actual base captions match without duplicates',()=>{
    for (const model of MODELS) {
        const own={...style,positive:'masterpiece, very aesthetic'};
        const enabled=makeImageRequest(config(model),plan,own,{seed:23,quality:true}).body;
        const disabled=makeImageRequest(config(model),plan,style,{seed:23,quality:false}).body;
        assert.equal(enabled.parameters.qualityToggle,true);
        assert.equal(disabled.parameters.qualityToggle,false);
        assert.equal(enabled.input,enabled.parameters.v4_prompt.caption.base_caption);
        assert.equal(disabled.input,disabled.parameters.v4_prompt.caption.base_caption);
        for (const tag of ['masterpiece','very aesthetic','no text']) {
            assert.equal(enabled.input.split(tag).length-1,1,tag);
            assert(!disabled.input.includes(tag),tag);
        }
        if (model===MODELS[0]) assert.match(enabled.input,/location/);
    }
});

test('legacy five-field extraction stays valid while optional techniques and compact NAI tags are retained',async()=>{
    const original=globalThis.fetch;
    try {
        let next=traits,system='';
        globalThis.fetch=async(_url,options)=>{system=JSON.parse(options.body).messages[0].content;return completion(next);};
        const connection={visionBase:'https://fixture.test/v1',visionModel:'fixture'};
        assert.deepEqual(await extractStyle(connection,'fixture','data:image/png;base64,fixture'),traits);
        next={...traits,techniques:{face:'simple feature planes, clean upper lashes',skin:'selective soft transitions'},
            naiTags:{style:['watercolor','fine lineart'],face:['simplified facial planes'],skin:['selective soft transitions']}};
        const result=await extractStyle(connection,'fixture','data:image/png;base64,fixture');
        assert.deepEqual(result.techniques,next.techniques);
        assert.deepEqual(result.naiTags,next.naiTags);
        assert.match(system,/Never copy.*identity.*hair or eye color/);
        assert.match(system,/Do preserve transferable feature simplification, stylization ratios/);
        assert.match(system,/do not automatically improve it with more gradients/);
        const active=compileImagePrompt('nai',plan,{reference:true,...result});
        assert.match(active.base,/watercolor/);
        assert(!active.base.includes(traits.line));
        const changed=compileImagePrompt('nai',plan,{reference:true,...result,line:'thick unbroken contours'});
        assert(!changed.base.includes('watercolor'),'editing source invalidates cached tags');
        next={...traits,naiTags:{style:['x'.repeat(65)]}};
        await assert.rejects(extractStyle(connection,'fixture','data:image/png;base64,fixture'),/短标签/);
    } finally {globalThis.fetch=original;}
});

test('extracted NAI tags cannot import obvious old identity, wardrobe, counts or composition',()=>{
    const extracted={...style,naiTags:{style:['watercolor','1girl','silver hair','blue dress','bedroom','full body','artist:example'],
        face:['delicate painted features'],fabric:['painted thread highlights']}};
    const output=compileImagePrompt('nai',plan,extracted);
    assert.match(output.base,/watercolor/);
    assert.match(output.base,/painted thread highlights/);
    assert.doesNotMatch(output.base,/1girl|silver hair|blue dress|bedroom|artist:example/);
    const landscape=compileImagePrompt('nai',{base:'empty courtyard',characters:[],negative:''},extracted);
    assert.doesNotMatch(landscape.base,/painted features|thread highlights|facial features|costume details|anatomy/);
});

test('embedded prepared prompts retain fixed style bytes while old scene facts are replaced',()=>{
    const original={name:'embedded metadata',positive:'1girl, silver hair, blue dress, bedroom, 1.2::artist:example::,  dry brush\n',
        negative:'bad quality, red hair'};
    const artist=createArtistTemplate(original,{positive:[
        {index:0,kind:'scene'},{index:1,kind:'scene'},{index:2,kind:'scene'},{index:3,kind:'scene'},
        {index:4,kind:'fixed'},{index:5,kind:'fixed'}],negative:[{index:0,kind:'fixed'},{index:1,kind:'scene'}]});
    const embedded={name:'PNG Comment',reference:true,embeddedPrompt:artist,metadataSource:'PNG Comment'};
    const request=makeImageRequest(config(MODELS[1]),plan,embedded,{seed:23,quality:true});
    assert.match(request.prompt,/1\.2::artist:example::,  dry brush/);
    assert.doesNotMatch(request.prompt,/silver hair|blue dress|bedroom|1girl|Azur Lane/);
    assert.match(request.body.parameters.characterPrompts[0].prompt,/long black hair/);
    assert.match(request.body.parameters.negative_prompt,/bad quality/);
    assert.doesNotMatch(request.body.parameters.negative_prompt,/red hair/);
    assert.match(request.prompt,/masterpiece/);
    assert.equal(request.body.parameters.qualityToggle,true);
});

test('explicit technique edits supplement embedded metadata without changing its fixed original template',()=>{
    const embeddedPrompt=createArtistTemplate({name:'metadata',positive:'artist:example, dry brush, bedroom',negative:''},{
        positive:[{index:0,kind:'fixed'},{index:1,kind:'fixed'},{index:2,kind:'scene'}],negative:[]});
    const original=JSON.stringify(embeddedPrompt);
    const embedded={name:'PNG Comment',reference:true,embeddedPrompt};
    const overrides={line:'bold ink contours',color:'muted teal accents',light:'soft lighting',
        rendering:'translucent watercolor glazes',composition:'sparse edge detail',
        techniques:{face:'facial plane simplification',fabric:'fine weave highlights'},
        positive:'iridescent trim highlights'};
    const baseline=makeImageRequest(config(MODELS[1]),plan,embedded,{seed:23,quality:false});
    assert.doesNotMatch(baseline.prompt,/bold ink contours|iridescent trim highlights/);
    const modified=makeImageRequest(config(MODELS[1]),plan,{...embedded,...overrides},{seed:23,quality:false});
    for (const value of Object.values(overrides).filter(value=>typeof value==='string')) assert(modified.prompt.includes(value),value);
    assert.match(modified.prompt,/fine weave highlights/);
    assert.match(modified.prompt,/facial plane simplification/);
    assert.match(modified.prompt,/artist:example, dry brush/);
    assert.doesNotMatch(modified.prompt,/bedroom/);
    const prose=makeImageRequest({imageProtocol:'openai',imageModel:'gpt-image-2'},plan,{...embedded,...overrides},{seed:23,quality:false});
    assert.match(prose.prompt,/Additional reference technique overrides:/);
    assert.match(prose.prompt,/Linework: bold ink contours/);
    assert.match(prose.prompt,/Additional style cues: iridescent trim highlights/);
    assert.match(prose.prompt,/fabric rendering technique: fine weave highlights/);
    assert.equal(JSON.stringify(embeddedPrompt),original);
    assert.equal(makeImageRequest(config(MODELS[1]),plan,embedded,{seed:23,quality:false}).prompt,baseline.prompt);
});

test('artist raw and adaptive templates receive neither reference completion nor automatic quality',()=>{
    const artist={name:'raw',mode:'raw',positive:' 1.2::artist:example::, {{scene}},  dry brush\n',negative:'glossy CG'};
    const requested=makeImageRequest(config(MODELS[1]),plan,{reference:true,artist},{seed:23,quality:true});
    assert(requested.prompt.startsWith(' 1.2::artist:example::, '));
    assert(requested.prompt.endsWith(',  dry brush\n'));
    assert.doesNotMatch(requested.prompt,/masterpiece|coherent lighting|clear material definition/);
    assert.equal(requested.body.parameters.qualityToggle,false);
    assert.equal(requested.body.parameters.negative_prompt,'glossy CG, cropped feet');
});

test('reference planning protects body, material and visible shoe facts without imposing a drawing medium',()=>{
    const system=sceneInstruction(true,false,false,false,true);
    assert.match(system,/established body proportions/);
    assert.match(system,/visible footwear/);
    assert.match(system,/1600 characters, not a target/);
    assert.match(system,/especially for NAI 4\.5/);
    assert.doesNotMatch(system,/contemporary Azur Lane|highest art priority/);
});
