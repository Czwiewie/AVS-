import assert from 'node:assert/strict';
import test from 'node:test';
import {pictureLibrary,historyMetadata,historyMatches} from '../src/library.js';

function fixture(){
    const maps=new Map(['images','gallery','identityImages','comics','comicArt','comicHistory'].map(name=>[name,new Map()]));
    const key=value=>JSON.stringify(value);let failPut=false;
    const db={close(){},transaction(names){
        let pending=1,active=true;const snapshot=new Map([...maps].map(([name,map])=>[name,new Map(map)]));
        const tx={objectStore(name){const map=maps.get(name),request=action=>{const r={};pending++;queueMicrotask(()=>{if(!active)return;r.result=action();r.onsuccess?.();finish();});return r;};
            const cursor=sorted=>{let at=0;const r={};function visit(){pending++;queueMicrotask(()=>{if(!active)return;const id=sorted[at];r.result=id===undefined?null:{primaryKey:JSON.parse(id),value:structuredClone(map.get(id)),continue(){at++;visit();},advance(n){at+=n;visit();}};r.onsuccess?.();finish();});}visit();return r;};
            return {get:id=>request(()=>structuredClone(map.get(key(id)))),put(value,id){if(failPut)throw Error('quota');map.set(key(id??value.id),structuredClone(value));},delete:id=>map.delete(key(id)),openCursor:()=>cursor([...map.keys()]),index:()=>({openCursor:()=>cursor([...map.keys()].sort((a,b)=>(map.get(b).date??0)-(map.get(a).date??0)))})};},abort(){active=false;for(const [name,map]of snapshot)maps.set(name,map);queueMicrotask(()=>tx.onabort?.());}};
        function finish(){if(--pending===0&&active)queueMicrotask(()=>{if(!pending&&active)tx.oncomplete?.();});}queueMicrotask(finish);return tx;
    }};
    const host={indexedDB:{open(){const r={};queueMicrotask(()=>{r.result=db;r.onsuccess?.();});return r;}}};
    return {library:pictureLibrary(host,'test'),maps,key,fail(){failPut=true;}};
}
const row=(id,extra={})=>({id,date:10,source:JSON.stringify([null,1,'chat',3,0]),blob:new Blob(['image']),...extra});

test('metadata classifies original story, poster and comic sources and filters without text leakage',()=>{
    assert.equal(historyMetadata(row('x')).cardScope,'[null,1]');
    assert.equal(historyMetadata({id:'p',poster:{scope:'[null,1,"chat"]',name:'月婵'}}).scope,'[null,1,"chat"]');
    const comic={id:'c',sourceKey:JSON.stringify([row('x').source,null,null,'story']),record:{title:'Moon',generationBaseline:{requestStyle:{name:'silk'}}}};
    assert.equal(historyMetadata(comic,'comic').styleName,'silk');
    assert(historyMatches(comic,'comic',{cardScope:'[null,1]',query:'moon',styleName:'silk'}));
    assert(!historyMatches(comic,'comic',{cardScope:'[null,2]'}));
    assert(!historyMatches(row('x'),'image',{cardKey:'card:unknown'}));
});

test('filtered pagination counts matching entries and favorites are actually persisted',async()=>{
    const {library}=fixture();
    for(const [id,scope,date]of [['a',1,1],['b',2,2],['c',1,3],['d',1,4]])await library.add(row(id,{date,source:JSON.stringify([null,scope,'chat',3,0])}));
    const page=await library.listHistory('image',1,1,{cardScope:'[null,1]'});
    assert.deepEqual(page.rows.map(row=>row.id),['c']);assert.equal(page.more,true);
    await library.setFavorite('image','c',true);
    assert.deepEqual((await library.listHistory('image',0,24,{favorite:true})).rows.map(row=>row.id),['c']);
});

test('cleanup protects favorite, inserted, reference, legacy and explicitly referenced assets',async()=>{
    const {library,maps,key}=fixture();
    for(const [id,extra]of [['old',{}],['favorite',{favorite:true}],['inserted',{inserted:true}],['body',{}]])await library.add(row(id,extra));
    maps.get('gallery').set(key('legacy'),row('legacy'));
    await library.putStyleImages([['style',new Blob(['style'])]]);
    const result=await library.cleanupHistory({before:100,protectedAssets:['image:body']});
    assert.equal(result.images,1);assert.equal(await library.getImage('old'),undefined);
    for(const id of ['favorite','inserted','body','legacy'])assert(await library.getImage(id));
    assert.equal(await (await library.getStyleImage('style')).text(),'style');
    assert.equal((await library.storageSummary()).images,4);
});

test('comic cleanup retains art shared by another saved work and clears the active cleaned page',async()=>{
    const {library,maps,key}=fixture();
    const old={historyId:'old',historyAt:10,retentionManaged:true,panels:[{id:'p',imageId:'shared'},{id:'q',imageId:'only-old'}]},keep={historyId:'keep',historyAt:20,favorite:true,panels:[{imageId:'shared'}]};
    maps.get('comics').set(key('source'),old);
    maps.get('comicHistory').set(key('old'),{id:'old',date:10,record:old});maps.get('comicHistory').set(key('keep'),{id:'keep',date:20,record:keep});
    maps.get('comicArt').set(key('shared'),new Blob(['shared']));maps.get('comicArt').set(key('only-old'),new Blob(['old']));
    const result=await library.cleanupHistory({before:100,kind:'comic'});
    assert.equal(result.comics,1);assert(await library.getComicArt('shared'));assert.equal(await library.getComicArt('only-old'),undefined);
    assert((await library.getComic('source')).panels.every(panel=>!panel.imageId));
});

test('style image writes are atomic when storage aborts',async()=>{
    const {library,fail}=fixture();await library.putStyleImages([['old',new Blob(['old'])]]);fail();
    await assert.rejects(library.putStyleImages([['new',new Blob(['new'])]]),/quota/);
    assert.equal(await library.getStyleImage('new'),undefined);assert.equal(await (await library.getStyleImage('old')).text(),'old');
});

test('image and comic history preserve v2 style snapshots through storage and ordinary edits',async()=>{
    const {library}=fixture();
    const requestStyle={id:'v2',name:'参考画风',reference:true,line:'Tinted tapered strokes',
        signature:{medium:'Flat color with selective painted transitions',shapeLanguage:'Rounded simplified forms',lineHierarchy:'Sparse interior lines',
            shadowDesign:'Two clean shadow shapes',highlightDesign:'Small hard highlights',detailBudget:'Quiet cloth; detailed jewelry'},
        techniques:{face:'Simplified features',eyes:'Two-tone iris with one small highlight',hair:'Grouped strands',skin:'Limited soft transitions',
            fabric:'Fine thin silk',accessories:'Compact specular accents'},
        avoid:['Photographic facial planes','Uniform glossy skin'],naiTags:{style:['cel shading'],eyes:['two-tone eyes']}};
    requestStyle.naiTagsSource={line:requestStyle.line,signature:structuredClone(requestStyle.signature),
        techniques:structuredClone(requestStyle.techniques),avoid:[...requestStyle.avoid]};
    const generationBaseline={requestStyle};
    await library.add(row('v2-image',{generationBaseline}));
    await library.renameImage('v2-image','重命名插画');
    await library.setFavorite('image','v2-image',true);
    assert.deepEqual((await library.getImage('v2-image')).generationBaseline.requestStyle,requestStyle);
    assert.deepEqual((await library.listHistory('image',0,24,{favorite:true})).rows[0].generationBaseline.requestStyle,requestStyle);

    await library.commitComic('v2-source',{historyId:'v2-comic',title:'漫画',generationBaseline,
        panels:[{id:'panel',imageId:'v2-panel',generation:{requestStyle}}]},0,[['v2-panel',new Blob(['panel pixels'])]]);
    await library.renameComic('v2-comic','重命名漫画');
    await library.setFavorite('comic','v2-comic',true);
    const comic=await library.getComic('v2-source'),history=(await library.listHistory('comic',0,24,{favorite:true})).rows[0];
    assert.deepEqual(comic.generationBaseline.requestStyle,requestStyle);
    assert.deepEqual(comic.panels[0].generation.requestStyle,requestStyle);
    assert.deepEqual(history.record.generationBaseline.requestStyle,requestStyle);
    assert.deepEqual(history.record.panels[0].generation.requestStyle,requestStyle);
});
