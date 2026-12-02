import assert from 'node:assert/strict';
import test from 'node:test';
import {createComicView} from '../src/comic-view.js';
import {createComicHistory} from '../src/comic-history.js';
import {comicSourceKey} from '../src/comics.js';
import {sourceAt} from '../src/scene.js';
import {archiveScope} from '../src/identity.js';
import {historyMatches} from '../src/library.js';

const noop=()=>{},blob=new Blob(['comic image'],{type:'image/png'});
const paint={save:noop,restore:noop,fillRect:noop,drawImage:noop,fillText:noop,strokeText:noop};
class Element {
    value='';children=[];dataset={};open=false;listeners={};
    replaceChildren(...items){this.children=items;}
    append(...items){this.children.push(...items);}
    setAttribute(){}
    getContext(){return paint;}
    addEventListener(name,fn){this.listeners[name]=fn;}
    showModal(){this.open=true;}
    close(){this.open=false;this.listeners.close?.();}
    scrollIntoView(){}
    toBlob(callback){callback(blob);}
}
const host={document:{createElement:()=>new Element()},URL,Image:class{naturalWidth=832;naturalHeight=1216;async decode(){}},
    Option:class{constructor(text,value){this.text=text;this.value=value;}}};
const controls=()=>{const fields=new Map();return name=>{if(!fields.has(name))fields.set(name,new Element());return fields.get(name);};};
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));};
function generation(scope,extra={}) {return {model:'nai-diffusion-4-5-full',imageProtocol:'nai',imageProvider:'official',scope,cardKey:'card:moon.png',
    requestStyle:{name:'moon style'},requestPlan:{base:'moon pavilion',characters:[]},draw:{seed:10},
    preparedVibes:[{encoding:'encoded-reference',strength:0.6}],vibeSnapshot:{ids:['vibe-one']},vibeReferences:['vibe-one'],...extra};}
async function fixture({empty=false,withoutRecord=false}={}) {
    const field=controls(),chat={chatId:'chapter',characterId:1,chat:[{mes:'question',is_user:true},{mes:'她站在亭中。她伸手接茶。',swipe_id:2}]};
    let source=sourceAt(chat,1), serial=0,active=true,imageRead;
    const scope=archiveScope(chat),gen=generation(scope),art=new Map([['image-one',blob],['image-two',blob]]),commits=[],statuses=[];
    const panels=[1,2].map(i=>({id:'panel-'+i,letters:[],scene:{base:'scene '+i,sourceQuote:'正文'+i,characters:[],shot:{framing:'medium shot'}},
        ...(empty?{}:{imageId:i===1?'image-one':'image-two',generation:structuredClone(gen),letterAreas:[{rect:[0.1,0.1,0.3,0.3]}]})}));
    let stored=withoutRecord?undefined:{historyId:'work-one',revision:1,layout:'two',pages:1,title:'月下茶',scope,panels};
    const library={async getComic(key){assert.equal(key,comicSourceKey(source));return structuredClone(stored);},
        async getComicArt(id){if(imageRead)return imageRead(id);return art.get(id);},
        async commitComic(key,next,revision,images){assert.equal(key,comicSourceKey(source));assert.equal(revision,stored?.revision??0);
            for(const [id,image]of images)art.set(id,image);stored={...structuredClone(next),revision:revision+1};commits.push(stored);return stored;}};
    const view=createComicView({host,field,library,isActive:()=>active,busy:()=>false,sceneSelection:()=>source,
        matches:value=>sourceAt(chat,1).key===value.key&&sourceAt(chat,1).text===value.text,
        requestPlan:async()=>({layout:'two',pages:1,title:'新分镜',panels:panels.map(({imageId,generation,letterAreas,...row})=>row)}),
        generationOptions:async()=>({}),renderImage:async()=>({blob,generation:gen}),autoScan:()=>false,scanArt:async()=>[],
        run:fn=>fn(new AbortController().signal),stage:noop,status:(...args)=>statuses.push(args),confirm:async()=>true,
        uniqueId:()=> 'new-image-'+(++serial),download:noop});
    view.bind();await view.refresh();
    return {view,field,library,chat,scope,art,commits,statuses,get stored(){return stored;},set stored(value){stored=value;},
        set imageRead(value){imageRead=value;},set active(value){active=value;},source};
}

test('comic queue snapshots include immutable source, fingerprint, and frozen Vibe settings',async()=>{
    const f=await fixture();const snap=f.view.queueSnapshot();
    assert.equal(snap.comicSource,comicSourceKey(f.source));assert.equal(snap.comicHistory,'work-one');
    assert.equal(snap.generationBaseline.preparedVibes[0].encoding,'encoded-reference');
    assert.deepEqual(snap.generationBaseline.vibeSnapshot,{ids:['vibe-one']});
    const expected=JSON.stringify([f.stored.layout,f.stored.pages,f.stored.panels.map(p=>[p.id,p.scene,p.letters])]);
    assert.equal(snap.comicFingerprint,expected);snap.source.text='changed';snap.generationBaseline.requestStyle.name='changed';
    assert.equal(f.view.queueSnapshot().source.text,f.source.text);assert.equal(f.view.queueSnapshot().generationBaseline.requestStyle.name,'moon style');
    f.chat.chat[1].swipe_id=3;assert.throws(()=>f.view.queueSnapshot(),/分镜来源已变化/);
    const missing=await fixture({withoutRecord:true});assert.equal(missing.view.queueSnapshot(),null);
});

test('comic image editing returns the selected current image, actual blob, origin and generation settings',async()=>{
    const f=await fixture();f.field('comicPanel').value='panel-2';f.field('comicPanel').onchange();
    const row=await f.view.imageForEdit();
    assert.equal(row.id,'image-two');assert.strictEqual(row.blob,blob);assert.equal(row.scope,f.scope);
    assert.deepEqual(row.comicTarget,{key:comicSourceKey(f.source),historyId:'work-one',panelId:'panel-2',imageId:'image-two',scope:f.scope});
    assert.equal(row.requestPlan.base,'moon pavilion');assert.equal(row.cardKey,'card:moon.png');
    row.requestStyle.name='changed';assert.equal((await f.view.imageForEdit()).requestStyle.name,'moon style');
});

test('saving a region edit creates a new comic-art version and preserves previous image, generation and lettering',async()=>{
    const f=await fixture(),old=structuredClone(f.stored.panels[0]),previous=await f.view.imageForEdit();
    const edited={...previous,id:'region-new',blob:new Blob(['edited'],{type:'image/png'}),regionEdit:{instruction:'jade earring'}};
    const committed=await f.view.saveImageEdit(previous.comicTarget,edited);
    const panel=committed.panels[0];
    assert.equal(panel.imageId,'region-new');assert.equal(panel.previousImageId,'image-one');
    assert.deepEqual(panel.previousGeneration,old.generation);assert.deepEqual(panel.previousLetterAreas,old.letterAreas);assert.equal(panel.letterAreas,undefined);
    assert.equal(Object.hasOwn(panel.generation,'blob'),false);assert.equal(Object.hasOwn(panel.generation,'comicTarget'),false);
    assert.strictEqual(f.art.get('region-new'),edited.blob);assert(f.art.has('image-one'));assert.equal(committed.scope,f.scope);
    assert.equal(committed.cardKey,'card:moon.png');assert.equal(committed.retentionManaged,true);
    assert.equal((await f.view.imageForEdit()).id,'region-new');
});

test('region edit rejects changed works, changed image versions, mismatched scope and reused original IDs',async()=>{
    for(const corrupt of [f=>{f.stored.historyId='other';},f=>{f.stored.panels[0].imageId='another';},f=>{f.stored.scope='[null,9,"other"]';}]) {
        const f=await fixture(),previous=await f.view.imageForEdit();corrupt(f);
        await assert.rejects(f.view.saveImageEdit(previous.comicTarget,{...previous,id:'new',blob}),/原漫画或画格已改变|所属聊天不一致/);
        assert.equal(f.commits.length,0);
    }
    const f=await fixture(),previous=await f.view.imageForEdit();
    await assert.rejects(f.view.saveImageEdit(previous.comicTarget,previous),/有效的新图片/);assert.equal(f.commits.length,0);
});

test('switching the selected panel during an asynchronous image read prevents editing the wrong panel',async()=>{
    const f=await fixture();await settle();let done,waiting=true;
    f.imageRead=id=>{if(id!=='image-one'||!waiting)return f.art.get(id);waiting=false;return new Promise(resolve=>{done=resolve;});};
    const opening=f.view.imageForEdit();await settle();f.field('comicPanel').value='panel-2';f.field('comicPanel').onchange();
    done(blob);await assert.rejects(opening,/画格已切换/);
});

test('normal comic generation writes scope/card metadata and keeps prepared Vibes in the reusable work baseline',async()=>{
    const f=await fixture({empty:true});await f.field('comicGenerate').onclick();
    assert.equal(f.stored.scope,f.scope);assert.equal(f.stored.cardKey,'card:moon.png');assert.equal(f.stored.retentionManaged,true);
    assert.equal(f.stored.generationBaseline.preparedVibes[0].encoding,'encoded-reference');
    assert.deepEqual(f.stored.generationBaseline.vibeSnapshot,{ids:['vibe-one']});
});

test('comic gallery filters reset pagination and favorite actions persist then refresh the current result',async()=>{
    const field=controls(),calls=[],favorites=[],changes=[];
    let favorite=false;
    const record=()=>({historyId:'comic-one',revision:1,layout:'two',pages:1,title:'月下茶',favorite,
        scope:'[null,1,"chapter"]',cardKey:'card:moon.png',panels:[{id:'p1',imageId:'a',letters:[],scene:{base:'scene'}},{id:'p2',letters:[],scene:{base:'scene'}}]});
    const library={async listHistory(kind,offset,limit,filter){calls.push({kind,offset,limit,filter});const row={id:'comic-one',record:record()};
        return {rows:historyMatches(row,'comic',filter)?[row]:[],more:true};},async getComicArt(){return blob;},
        async setFavorite(kind,id,value){favorites.push([kind,id,value]);favorite=value;}};
    const historyFilter=()=>({query:field('comicHistorySearch').value,...(field('comicHistoryFavorites').checked?{favorite:true}:{}),
        ...(field('comicHistoryScope').value==='current'?{cardKey:'card:moon.png'}:{})});
    const view=createComicHistory({host,field,library,confirm:async()=>true,download:noop,writeDetails:noop,changed:()=>changes.push(true),insert:noop,historyFilter});
    view.bind();field('openComicLibrary').onclick();await settle();
    field('comicHistoryNext').onclick();await settle();assert.equal(calls.at(-1).offset,24);
    field('comicHistoryScope').value='current';field('comicHistoryScope').onchange();await settle();
    assert.equal(calls.at(-1).offset,0);assert.equal(calls.at(-1).filter.cardKey,'card:moon.png');
    await field('comicFavorite').onclick();assert.deepEqual(favorites,[['comic','comic-one',true]]);assert.equal(changes.length,1);
    assert.equal(field('comicFavorite').textContent,'取消收藏');assert.match(field('comicHistoryStatus').textContent,/已收藏/);
    field('comicHistoryFavorites').checked=true;field('comicHistoryFavorites').onchange();await settle();assert.equal(calls.at(-1).filter.favorite,true);
    await field('comicFavorite').onclick();assert.equal(field('comicHistoryDetail').hidden,true);assert.equal(field('comicFavorite').disabled,true);
    field('comicHistoryFavorites').checked=false;field('comicHistorySearch').value='不存在';field('comicHistorySearch').onchange();await settle();
    assert.equal(calls.at(-1).filter.query,'不存在');assert.equal(calls.at(-1).offset,0);view.close();
});
