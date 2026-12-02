import assert from 'node:assert/strict';
import test from 'node:test';
import {exportWorkshopArchive,parseWorkshopArchive,importWorkshopArchive} from '../src/workshop-transfer.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const image=new Blob([png],{type:'image/png'});
const fixture=()=>({styles:[{id:'ref',name:'云纱',reference:true,imageId:'pixel',line:'fine lines'}],selectedStyle:'ref',
    artistStrings:[{id:'artist',name:'雪',positive:'1.2::artist:test::',mode:'raw'}],artistByProtocol:{nai:'artist'},
    visionBase:'https://name:secret@example.test/v1?api_key=secret&mode=normal',naiKey:'secret',taskPresets:{illustration:'preserve jewelry'},
    connectionProfiles:[{id:'channel',name:'mine',connection:{visionKey:'hidden',api_key:'hidden',url:'https://test/?token=hidden'}}],
    automaticDrawing:{prepare:true,generate:true},storagePreferences:{retentionDays:7},AVS_CORE:{private:'must never export'}});

test('whole workshop backup includes reference pixels and known settings while removing credentials and archive core',async()=>{
    const original=fixture(),blob=await exportWorkshopArchive(original,{getStyleImage:async()=>image});
    const text=await blob.text(),saved=JSON.parse(text);
    assert.doesNotMatch(text,/secret|hidden|AVS_CORE/);
    assert.equal(saved.settings.visionBase,'https://example.test/v1?mode=normal');
    assert.equal(saved.settings.taskPresets.illustration,'preserve jewelry');
    assert.equal(saved.images[0].data,png.toString('base64'));
    assert.equal(original.automaticDrawing.generate,true);
    const parsed=parseWorkshopArchive(text);
    assert.deepEqual(parsed.summary,{styles:1,artists:1,recipes:0,workflows:0,images:1});
    assert.equal(parsed.settings.automaticDrawing.generate,false);
    assert.equal(parsed.settings.storagePreferences.retentionDays,0);
    assert.deepEqual(Buffer.from(await parsed.images[0].blob.arrayBuffer()),png);
});

test('malformed, unsupported, oversized fields and image payloads fail before writes',()=>{
    const base={format:'avs-workshop-backup',version:1,settings:{},images:[]};
    for(const raw of [undefined,'bad','[]',JSON.stringify({...base,version:9}),
        '{"format":"avs-workshop-backup","version":1,"settings":{"__proto__":{"polluted":true}},"images":[]}',
        JSON.stringify({...base,settings:{styles:{}}}),
        JSON.stringify({...base,settings:{artistStrings:[{name:'x',positive:''}]}}),
        JSON.stringify({...base,images:[{id:'x',type:'image/png',data:'aGVsbG8='}]})])assert.throws(()=>parseWorkshopArchive(raw));
    assert.equal({}.polluted,undefined);
});

test('import prepares new image ids before committing settings and merge keeps existing matching ids',async()=>{
    const archive=parseWorkshopArchive(await (await exportWorkshopArchive(fixture(),{getStyleImage:async()=>image})).text());
    const calls=[],stored=new Map(),current={styles:[{id:'ref',name:'Local',imageId:'old'}],taskPresets:{illustration:'local'},automaticDrawing:{generate:true},storagePreferences:{retentionDays:7}};
    let next,serial=0;
    const library={async putStyleImages(rows){calls.push('pixels');for(const [id,value]of rows)stored.set(id,value);},async removeStyleImage(id){stored.delete(id);}};
    await importWorkshopArchive({archive,current,library,mode:'merge',uniqueId:()=>String(++serial),commit:async value=>{calls.push('commit');next=value;}});
    assert.deepEqual(calls,['pixels','commit']);
    assert.equal(next.styles[0].name,'Local');assert.equal(next.styles[0].imageId,'old');
    assert.equal(stored.size,0,'a skipped duplicate must not leave unused reference pixels');
    assert.equal(next.artistStrings[0].name,'雪');assert.equal(next.taskPresets.illustration,'local');
    assert.equal(next.automaticDrawing.generate,false);assert.equal(next.storagePreferences.retentionDays,0);
    await importWorkshopArchive({archive,current,library,mode:'replace',uniqueId:()=>String(++serial),commit:async value=>{next=value;assert(stored.has(value.styles[0].imageId));}});
    assert.equal(next.styles[0].name,'云纱');assert.notEqual(next.styles[0].imageId,'pixel');
});

test('failed image storage never commits and failed settings commit removes only the newly imported images',async()=>{
    const archive=parseWorkshopArchive(await (await exportWorkshopArchive(fixture(),{getStyleImage:async()=>image})).text());
    let committed=false;
    await assert.rejects(importWorkshopArchive({archive,current:{},library:{putStyleImages:async()=>{throw Error('quota');}},commit:()=>{committed=true;}}),/quota/);
    assert.equal(committed,false);
    const removed=[];
    await assert.rejects(importWorkshopArchive({archive,current:{},uniqueId:()=> 'new',library:{putStyleImages:async()=>{},removeStyleImage:async id=>removed.push(id)},commit:async()=>{throw Error('save');}}),/save/);
    assert.deepEqual(removed,['import-new']);
});

test('missing pixels are reported and receive a new missing-image id rather than borrowing an unrelated local reference',async()=>{
    const archive=parseWorkshopArchive(await (await exportWorkshopArchive(fixture(),{getStyleImage:async()=>undefined})).text());
    assert.equal(archive.warnings.length,1);let next;
    await importWorkshopArchive({archive,current:{},mode:'replace',uniqueId:()=> 'missing',library:{putStyleImages:async entries=>assert.equal(entries.length,0)},commit:value=>{next=value;}});
    assert.equal(next.styles[0].imageId,'import-missing');
});

const profile=id=>({id,name:'default '+id,snapshot:{style:{kind:'default'},connection:{imageProtocol:'openai',imageProvider:'other',imageModel:'test'},draw:{width:832,height:1216}}});
test('profile bindings, active selections and card mappings are validated instead of copied as arbitrary objects',()=>{
    const base={format:'avs-workshop-backup',version:1,settings:{styleProfiles:[profile('p')]},images:[]};
    for(const addition of [{styleBindings:{bad:profile('p').snapshot}},{styleBindings:[]},{styleProfileByCard:{'card:test':7}},
        {styleProfileByCard:{'card:test':'missing'}},{activeStyleProfile:12},{activeStyleProfile:'missing'}]){
        assert.throws(()=>parseWorkshopArchive(JSON.stringify({...base,settings:{...base.settings,...addition}})));
    }
    assert.equal(parseWorkshopArchive(JSON.stringify({...base,settings:{...base.settings,activeStyleProfile:'p',styleProfileByCard:{'card:test':'p'}}})).settings.activeStyleProfile,'p');
});

test('individually valid profile libraries cannot exceed merged limits or commit incompatible active refs',async()=>{
    const workflows=count=>Array.from({length:count},(_,i)=>({id:'c'+i,name:'graph '+i,promptMode:'tags',kind:'custom',workflow:{name:'graph',
        graph:{1:{class_type:'CLIPTextEncode',inputs:{text:'%prompt%'}},2:{class_type:'SaveImage',inputs:{images:['1',0]}}},positive:'markers',negative:'',output:'2',seed:''}}));
    let writes=0;
    const library={putStyleImages:async()=>{writes++;}},commit=()=>{writes++;};
    const make=settings=>parseWorkshopArchive(JSON.stringify({format:'avs-workshop-backup',version:1,settings,images:[]}));
    const incoming=make({styleProfiles:Array.from({length:64},(_,i)=>profile('p'+i))});
    await assert.rejects(importWorkshopArchive({archive:incoming,current:{styleProfiles:Array.from({length:65},(_,i)=>profile('local'+i))},library,commit}),/数量过多/);
    const comfy=make({comfyProfiles:workflows(1).map(row=>({...row,id:'new'}))});
    await assert.rejects(importWorkshopArchive({archive:comfy,current:{comfyProfiles:workflows(50)},library,commit}),/超过 50/);
    assert.equal(writes,0);
});

test('shared batch directions round-trip only the eight bounded text fields and never carry credentials or arbitrary objects',async()=>{
    const directions={works:' 鸣潮 ',characters:'今汐',women:'她穿白色灵丝',men:'深色外套',scene:'画'.repeat(900),focus:'握伞',minor:'远景',omit:'路人'};
    const blob=await exportWorkshopArchive({workBrief:{...directions,api_key:'secret',visionKey:'secret'}},{getStyleImage:async()=>undefined});
    const text=await blob.text(),parsed=parseWorkshopArchive(text);
    assert.doesNotMatch(text,/secret|api_key|visionKey/);
    assert.equal(parsed.settings.workBrief.works,'鸣潮');assert.equal(parsed.settings.workBrief.scene.length,800);
    assert.equal(Object.keys(parsed.settings.workBrief).length,8);
    for(const workBrief of [[],null,'wrong',{focus:{nested:'wrong'}},{unsupported:'no'}])assert.throws(()=>parseWorkshopArchive(JSON.stringify({format:'avs-workshop-backup',version:1,settings:{workBrief},images:[]})),/批次画面要求/);
});
