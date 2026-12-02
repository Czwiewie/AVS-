import assert from 'node:assert/strict';
import test from 'node:test';
import {referenceStylePrompt,artistPrompt} from '../src/anime-art.js';
import {normalizeExtractedStyle} from '../src/style-analysis.js';
import {createArtistTemplate} from '../src/artist-template.js';

const traits={line:'fine colored lineart',color:'muted colors with small warm accents',
    light:'hard-edged shadows',rendering:'flat colors',composition:'sparse edge detail'};
const plan={base:'one woman beside a garden gate',negative:'signage',characters:[{
    positive:'adult woman, long black hair, violet eyes, white silk dress, calm expression',negative:'short hair'
}]};
const signature={medium:'flat graphic fills with only a few blended transition marks',
    shapeLanguage:'rounded shapes with elongated tapering contours',
    lineHierarchy:'thin local-color inner marks; darker outer contours',
    shadowDesign:'large connected cool shadow planes with crisp cutoffs and only narrow softened joins',
    highlightDesign:'broad interrupted bands on smooth surfaces and isolated tiny pinpoints on hard edges',
    detailBudget:'fine accents cluster at overlap points while broad lit planes remain untextured'};

test('prose compiles the complete discriminating signature and eye construction without default finish drift',()=>{
    const techniques={eyes:'segmented irises, grouped eyelashes; tiny angular catchlights sit above a pale lower iris zone',
        fabric:'folds end in narrow pointed shadows, while the large lit panels remain flat and untextured'};
    const style={reference:true,...traits,signature,techniques,avoid:['continuous gradient shading','photorealistic product materials']};
    for(const protocol of ['openai','gemini','grok','seedream','qwen','minimax','comfy']){
        const output=referenceStylePrompt(plan,style,protocol);
        for(const value of [...Object.values(signature),...Object.values(techniques)]) assert(output.base.includes(value),protocol+': '+value);
        assert.match(output.base,/eyes rendering technique:/);
        assert.match(output.base,/color and value relationships/);
        assert.match(output.base,/Explicit user and scene requirements determine/);
        assert.doesNotMatch(output.base,/Azur Lane|clear material definition|commercial product|oil-painted texture/i);
        assert.match(output.negative,/continuous gradient shading/);
        assert.match(output.base,/Exclusions:.*photorealistic product materials/);
    }
});

test('specific face, eye and skin rules govern drawing conventions without copying subject facts',()=>{
    const construction={face:'a rounded jaw contour meets a small pointed chin; nose and mouth use only short local-color marks',
        eyes:'the tapered upper eyelid and grouped eyelashes join as a single narrow connected shape; the lower eyelid is omitted',
        skin:'warm cream base remains close to its softly pink cheek accent; a small cool shadow covers only the neck turn; highlights are absent'};
    const style={reference:true,...traits,signature,techniques:construction};
    for(const protocol of ['openai','gemini','comfy']){
        const result=referenceStylePrompt(plan,style,protocol);
        for(const value of Object.values(construction)) assert(result.base.includes(value));
        assert.match(result.base,/Specific observed relationships.*take priority over broad style labels/);
        assert.match(result.base,/Face silhouette, relative feature placement and scale/);
        assert.match(result.base,/transferable drawing conventions, not prohibited character-identity copying/);
        assert.match(result.base,/shadow coverage/);
        assert.match(result.base,/rather than replacing them with generic pale, smooth or glossy skin/);
        assert(result.base.includes(plan.characters[0].positive));
    }
});

test('NAI fallback preserves compact qualifiers and does not invent coarse eye or skin tags from long construction rules',()=>{
    const style={reference:true,...traits,techniques:{
        face:'the simplified facial silhouette retains a rounded jaw with a small pointed chin and only one short nose mark',
        eyes:'the grouped eyelashes remain connected to a narrow upper eyelid silhouette and end in only two short tapering points',
        skin:'the smooth skin uses one warm base value with a narrow cool shadow confined to the neck and a tiny skin highlight on the cheek'
    }};
    const result=referenceStylePrompt(plan,style,'nai');
    assert.doesNotMatch(result.base,/simplified facial features|grouped eyelashes|small skin highlights|smooth skin shading|large graphic eyes/);
    const precise=referenceStylePrompt(plan,{reference:true,...traits,
        techniques:{eyes:'thin connected grouped eyelashes',skin:'small warm skin highlights'}},'nai');
    assert.match(precise.base,/thin connected grouped eyelashes/);
    assert.match(precise.base,/small warm skin highlights/);
    assert.doesNotMatch(precise.base,/(?:^|, )grouped eyelashes(?:,|$)|small skin highlights(?:,|$)/);
    const explicit=referenceStylePrompt(plan,{...style,naiTags:{eyes:['grouped eyelashes'],skin:['small skin highlights']}},'nai');
    assert.match(explicit.base,/grouped eyelashes/);
    assert.match(explicit.base,/small skin highlights/);
});

test('NAI puts reference avoid clauses in the negative caption and retains compact eye tags',()=>{
    const style=normalizeExtractedStyle({...traits,signature,techniques:{eyes:'segmented irises and grouped eyelashes'},
        avoid:['avoid photorealistic skin','no 3D rendering','continuous gradients'],
        naiTags:{style:['flat colors','colored lineart'],eyes:['segmented irises','grouped eyelashes']}});
    const result=referenceStylePrompt(plan,{reference:true,...style},'nai');
    assert.match(result.base,/segmented irises/);
    assert.match(result.base,/grouped eyelashes/);
    assert.doesNotMatch(result.base,/photorealistic|3D rendering|continuous gradients/);
    assert.match(result.negative,/photorealistic skin/);
    assert.match(result.negative,/3D rendering/);
    assert.match(result.negative,/continuous gradients/);
    assert.doesNotMatch(result.negative,/avoid photorealistic|no 3D/i);
    assert.equal(result.characters[0].positive,plan.characters[0].positive);
});

test('fallback does not reverse English or Chinese omissions into positive rendering tags',()=>{
    const clauses=[
        'no 3d rendering','no3d','avoid photorealistic skin','no fine fabric weave',
        '3d rendering is absent','fine fabric weave is absent','no oil painting, textured brush grain, photorealistic',
        '没有三维效果','避免细密织纹','不要油画笔触肌理','非写实摄影'
    ];
    for(const rendering of clauses){
        const result=referenceStylePrompt(plan,{reference:true,...traits,rendering},'nai');
        assert.doesNotMatch(result.base,/3d rendering|photorealistic|fine fabric weave|oil painting|textured brushwork|no3d/i,rendering);
        assert.match(result.base,/fine lineart|colored lineart/,rendering);
    }
    const mixed=referenceStylePrompt(plan,{reference:true,...traits,
        rendering:'watercolor; avoid 3d rendering, fine fabric weave; flat colors'},'nai');
    assert.match(mixed.base,/watercolor/);
    assert.match(mixed.base,/flat colors/);
    assert.doesNotMatch(mixed.base,/3d rendering|fine fabric weave/);
});

test('explicit positive realism and texture remain valid when they belong to the reference',()=>{
    const result=referenceStylePrompt(plan,{reference:true,...traits,
        rendering:'photorealistic skin; physically based 3d rendering; fine fabric weave'},'nai');
    for(const tag of ['photorealistic','3d rendering','fine fabric weave']) assert(result.base.includes(tag),tag);
    assert.doesNotMatch(result.negative,/photorealistic|3d rendering|fabric weave/i);
});

test('signature and avoidance edits invalidate cached NAI tags including nested edits',()=>{
    const raw={...traits,signature:{...signature},avoid:['surface grain'],naiTags:{style:['watercolor']}};
    for(const change of [style=>style.signature.medium='angular shapes',style=>style.avoid.push('photorealism')]){
        const extracted=normalizeExtractedStyle(raw);
        assert.match(referenceStylePrompt(plan,{reference:true,...extracted},'nai').base,/watercolor/);
        change(extracted);
        const result=referenceStylePrompt(plan,{reference:true,...extracted},'nai');
        assert.doesNotMatch(result.base,/watercolor/);
        assert.match(result.base,/flat colors/);
    }
});

test('legacy cached five-field styles stay valid and long prose never becomes an NAI tag',()=>{
    const source={...traits,techniques:{}};
    const style={reference:true,...traits,naiTags:{style:['watercolor']},naiTagsSource:source};
    assert.match(referenceStylePrompt(plan,style,'nai').base,/watercolor/);
    const long='isolated tiny marks appear only at the ends of a few long surfaces while broad light zones remain completely empty and almost white';
    const fallback=referenceStylePrompt(plan,{reference:true,...traits,signature:{detailBudget:long},
        positive:long,techniques:{eyes:long}},'nai');
    assert(!fallback.base.includes(long));
    assert.match(fallback.base,/flat colors/);
    assert.match(referenceStylePrompt(plan,{reference:true,...traits,signature:{detailBudget:long}},'openai').base,new RegExp(long));
});

test('subjectless scenes do not inherit figure-only signatures, techniques, tags or omissions',()=>{
    const style={reference:true,...traits,
        signature:{medium:'watercolor; smooth skin shading',highlightDesign:'graphic hair highlights',shapeLanguage:'rounded shapes'},
        techniques:{face:'facial plane marks',eyes:'segmented irises',hair:'grouped hair locks',skin:'dewy skin',fabric:'fine fabric weave',accessories:'glossy jewels'},
        avoid:['photorealistic faces','skin pores','heavy surface grain'],
        naiTags:{style:['watercolor','graphic hair highlights'],eyes:['segmented irises'],fabric:['fine fabric weave']}};
    const environment={base:'empty courtyard at dawn, no people',negative:'signage',characters:[]};
    for(const protocol of ['nai','openai','comfy']){
        const result=referenceStylePrompt(environment,style,protocol);
        assert.match(result.base,/watercolor/);
        assert.doesNotMatch(result.base,/smooth skin|graphic hair|facial plane|segmented irises|grouped hair|dewy skin|fine fabric weave|glossy jewels|eye-construction/);
        assert.doesNotMatch(result.negative,/faces|skin pores|bad anatomy|bad hands/);
        assert.match(result.negative,/heavy surface grain/);
    }
});

test('embedded metadata retains fixed style bytes while supplementary signature and omissions compile',()=>{
    const artist=createArtistTemplate({name:'metadata',positive:'1.2::artist:example::,  dry brush\n, bedroom',negative:'lowres'},
        {positive:[{index:0,kind:'fixed'},{index:1,kind:'fixed'},{index:2,kind:'scene'}],negative:[{index:0,kind:'fixed'}]});
    const original=JSON.stringify(artist);
    const style={reference:true,embeddedPrompt:artist,...traits,signature,
        techniques:{eyes:'segmented irises'},avoid:['photorealistic skin']};
    const result=referenceStylePrompt(plan,style,'nai');
    assert.match(result.base,/1\.2::artist:example::,  dry brush\n/);
    assert.match(result.base,/segmented irises/);
    assert.match(result.negative,/lowres/);
    assert.match(result.negative,/photorealistic skin/);
    assert.doesNotMatch(result.base,/bedroom|Azur Lane|photorealistic skin/);
    const prose=referenceStylePrompt(plan,style,'comfy',true);
    assert.match(prose.base,/Additional reference technique overrides:/);
    assert(prose.base.includes(signature.shadowDesign));
    assert(!prose.base.includes('photorealistic skin'));
    assert.match(prose.negative,/photorealistic skin/);
    assert.equal(JSON.stringify(artist),original);
});

test('raw artist prompts bypass every reference signature, quality and completion edit',()=>{
    const artist={name:'raw',mode:'raw',positive:' 1.2::artist:example::, {{scene}},  dry brush\n',negative:'glossy CG'};
    const compiled=artistPrompt(plan,artist,'nai');
    assert(compiled.base.startsWith(' 1.2::artist:example::, '));
    assert(compiled.base.endsWith(',  dry brush\n'));
    assert.doesNotMatch(compiled.base,/coherent lighting|flat colors|segmented irises/);
    assert.equal(compiled.negative,'glossy CG, signage');
});
