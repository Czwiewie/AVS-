import assert from 'node:assert/strict';
import test from 'node:test';
import {exportWorkshopArchive,parseWorkshopArchive,importWorkshopArchive} from '../src/workshop-transfer.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const image=new Blob([png],{type:'image/png'});
const signatureFields=['medium','shapeLanguage','lineHierarchy','shadowDesign','highlightDesign','detailBudget'];
const techniqueFields=['face','eyes','hair','skin','fabric','accessories'];

function referenceStyle(id='v2'){
    const style={id,name:'薄纱与硬边阴影',reference:true,imageId:'reference-pixels',
        line:'Tapered tinted contours with fewer internal strokes.',
        color:'Controlled blue, ivory and small gold accents.',
        light:'Soft key light; intentionally graphic shadow shapes.',
        rendering:'Clean two-dimensional drawing; restrained material highlights.',
        composition:'Large quiet regions alternate with focused ornament clusters.',
        techniques:Object.fromEntries(techniqueFields.map(key=>[key,key==='eyes'?'Iris uses two broad hue regions, a dark upper lid, and one small cutout highlight.':`${key}: ${'x'.repeat(320)}`])),
        signature:Object.fromEntries(signatureFields.map(key=>[key,`${key}: ${'s'.repeat(280)}`])),
        avoid:['Photographic facial planes','Uniform glossy skin','Dense texture on quiet fabric areas'],
        naiTags:{style:['cel shading','tinted lineart'],face:['simplified facial features'],eyes:['two-tone eyes','small eye highlights'],
            hair:['grouped hair strands'],skin:['soft skin shading'],fabric:['fine silk'],accessories:['small specular highlights']},
        embeddedPrompt:{positive:'1.25::artist:example::,  {fine silk}\nBREAK\n1girl, blue dress',negative:'[photorealistic], 3d, watermark',mode:'raw'},
        metadataSource:'png-text',metadataWarnings:[]};
    style.naiTagsSource={...Object.fromEntries(['line','color','light','rendering','composition'].map(key=>[key,style[key]])),
        techniques:structuredClone(style.techniques),signature:structuredClone(style.signature),avoid:[...style.avoid]};
    return style;
}

const backup=settings=>JSON.stringify({format:'avs-workshop-backup',version:1,settings,images:[]});
const artist=()=>({id:'artist-raw',name:'不可改写的成品画师串',mode:'raw',
    positive:'1.4::artist:example::, 0.8::artist:other::\nBREAK\n{lace}, [grain], 1girl, garden',negative:'lowres,  3d\nwatermark'});

test('v2 reference details, eyes and original prompt bytes survive export, parse and replacement import',async()=>{
    const style=referenceStyle(),settings={styles:[style],selectedStyle:style.id,artistStrings:[artist()],artistByProtocol:{nai:'artist-raw'}};
    const original=structuredClone(settings),archive=parseWorkshopArchive(await (await exportWorkshopArchive(settings,{getStyleImage:async()=>image})).text());
    assert.deepEqual(archive.settings.styles[0],style);
    assert.deepEqual(archive.settings.artistStrings[0],artist());
    const pixels=new Map(),events=[];let committed;
    const result=await importWorkshopArchive({archive,current:{},mode:'replace',uniqueId:()=> 'v2-pixels',library:{
        async putStyleImages(rows){events.push('pixels');for(const [id,blob]of rows)pixels.set(id,blob);},
        async removeStyleImage(id){pixels.delete(id);}},
        commit:async value=>{events.push('settings');assert(pixels.has(value.styles[0].imageId));committed=value;}});
    assert.deepEqual(events,['pixels','settings']);
    assert.equal(result.images,1);
    assert.deepEqual(committed.styles[0],{...style,imageId:'import-v2-pixels'});
    assert.deepEqual(committed.artistStrings[0],artist());
    assert.deepEqual(Buffer.from(await pixels.get('import-v2-pixels').arrayBuffer()),png);
    assert.deepEqual(settings,original,'backup and import must leave the original source untouched');
});

test('merge preserves local reference data and adds an incoming v2 style without flattening its source cache',async()=>{
    const incoming=referenceStyle('incoming'),duplicate=referenceStyle('same');
    delete incoming.imageId;delete duplicate.imageId;
    const current={styles:[{id:'same',name:'保留本地',line:'Old custom line',signature:{medium:'Local medium'},avoid:['Local exclusion']}],selectedStyle:'same'};
    const before=structuredClone(current);
    const archive=parseWorkshopArchive(backup({styles:[duplicate,incoming],selectedStyle:'incoming',artistStrings:[artist()]}));
    let committed;
    await importWorkshopArchive({archive,current,mode:'merge',library:{putStyleImages:async rows=>assert.equal(rows.length,0)},commit:value=>{committed=value;}});
    assert.equal(committed.selectedStyle,'same');
    assert.deepEqual(committed.styles,[before.styles[0],incoming]);
    assert.deepEqual(committed.styles[1].naiTagsSource.avoid,incoming.avoid);
    assert.equal(committed.styles[1].naiTags.eyes[1],'small eye highlights');
    assert.deepEqual(current,before);
});

test('legacy partial styles and style profile references remain compatible alongside v2 styles',async()=>{
    const style=referenceStyle();delete style.imageId;
    const snapshot={style:{kind:'reference',id:style.id},connection:{imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2'},draw:{width:832,height:1216}};
    const binding=JSON.stringify(['openai','reference',style.id]);
    const settings={styles:[{id:'old',name:'旧版手填',line:'Only the line field was entered'},style],selectedStyle:'old',
        styleProfiles:[{id:'profile',name:'参考画风方案',snapshot}],styleBindings:{[binding]:snapshot},
        styleProfileByCard:{'card:test':'profile'},activeStyleProfile:'profile'};
    const first=parseWorkshopArchive(await (await exportWorkshopArchive(settings,{getStyleImage:async()=>undefined})).text());
    let committed;
    await importWorkshopArchive({archive:first,current:{},mode:'replace',library:{putStyleImages:async()=>{}},commit:value=>{committed=value;}});
    assert.deepEqual(committed.styles,settings.styles);
    assert.equal(committed.activeStyleProfile,'profile');
    assert.equal(committed.styleProfileByCard['card:test'],'profile');
    assert.deepEqual(committed.styleProfiles[0].snapshot.style,{kind:'reference',id:'v2'});
    assert.deepEqual(committed.styleBindings[binding].style,{kind:'reference',id:'v2'});
    assert.deepEqual(parseWorkshopArchive(await (await exportWorkshopArchive(committed,{getStyleImage:async()=>undefined})).text()).settings.styles,settings.styles);
});

test('new nested style fields retain recursive credential stripping and forbidden-key guards',async()=>{
    const style=referenceStyle();delete style.imageId;
    style.signature.visionKey='must-remove-signature';
    style.naiTagsSource.api_key='must-remove-cache';
    style.techniques.Authorization='must-remove-technique';
    const exported=await (await exportWorkshopArchive({styles:[style],artistStrings:[artist()]},{getStyleImage:async()=>undefined})).text();
    assert.doesNotMatch(exported,/must-remove-/);
    const clean=parseWorkshopArchive(exported).settings.styles[0];
    assert.equal(clean.signature.medium,style.signature.medium);
    assert.equal(clean.techniques.eyes,style.techniques.eyes);
    assert.equal(clean.embeddedPrompt.positive,style.embeddedPrompt.positive);
    for(const key of ['__proto__','constructor','prototype']){
        const malicious=backup({styles:[{id:'x',name:'x',signature:JSON.parse(`{"${key}":{"polluted":true}}`)}]});
        assert.throws(()=>parseWorkshopArchive(malicious),/不允许/);
    }
    assert.equal({}.polluted,undefined);
});

test('oversized v2 data is rejected before reference pixels or settings are written',async()=>{
    const style=referenceStyle();style.signature.detailBudget='x'.repeat(2*1024*1024+1);
    assert.throws(()=>parseWorkshopArchive(backup({styles:[style]})),/单项配置过长/);
    let writes=0;
    await assert.rejects(importWorkshopArchive({archive:{settings:{styles:[style]},images:[]},current:{},
        library:{putStyleImages:async()=>{writes++;}},commit:()=>{writes++;}}),/单项配置过长/);
    assert.equal(writes,0);
});
