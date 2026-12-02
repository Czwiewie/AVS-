import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {endpoint,IMAGE_PATHS,knownNaiModel,makeImageRequest,MODELS,supportsStyleImage,STYLE_FIELDS} from '../src/api.js';
import {createComicHistory} from '../src/comic-history.js';
import {createComicView} from '../src/comic-view.js';
import {comicPanelOptions,comicSourceKey} from '../src/comics.js';
import {adaptedDrawingCard,scopeFandom} from '../src/fandom.js';
import {fingerprintReference} from '../src/reference-image.js';
import {NATIVE_IMAGE_PROVIDERS,geminiImageTransport} from '../src/image-providers.js';
import {sourceAt} from '../src/scene.js';

const noop=()=>{}, png=new Blob(['local image fixture'],{type:'image/png'});
const drawing={fillRect:noop,drawImage:noop,fillText:noop};
class Element {
    value='';children=[];open=false;listeners={};
    replaceChildren(...items){this.children=items;}
    append(...items){this.children.push(...items);}
    getContext(){return drawing;}
    addEventListener(event,callback){this.listeners[event]=callback;}
    showModal(){this.open=true;}
    close(){this.open=false;this.listeners.close?.();}
    toBlob(callback){callback(png);}
}
class Image {naturalWidth=832;naturalHeight=1216;async decode(){}}
const host={document:{createElement:()=>new Element()},Image,URL,
    Option:class {constructor(text,value){this.text=text;this.value=value;}}};
function fields() {
    const elements=new Map();
    return name=>{
        if (!elements.has(name)) elements.set(name,new Element());
        return elements.get(name);
    };
}

const studio=readFileSync(new URL('../src/studio.js',import.meta.url),'utf-8');
const section=(start,end)=>studio.slice(studio.indexOf(start),studio.indexOf(end));
// Use the real drawing, style-attachment, request-detail and replay handlers with a fixture transport.
const makeHandlers=new Function('ports','Image','URL','api','drawTools',`
    const {endpoint,IMAGE_PATHS,knownNaiModel,makeImageRequest,MODELS,supportsStyleImage,STYLE_FIELDS}=api;
    const {comicPanelOptions,adaptedDrawingCard,scopeFandom,NATIVE_IMAGE_PROVIDERS,geminiImageTransport,fingerprintReference}=drawTools;
    const {context,sceneSelection,matches,readConnections,selectedDrawingStyle,prepareArtist,generate,stage,pictures}=ports;
    const nativeProtocols=Object.keys(NATIVE_IMAGE_PROVIDERS), readDraw=()=>({seed:23,count:1});
    const archiveScope=()=> 'test-scope', fandomCardKey=()=> 'test-card', configuredFandomWorks=()=>({works:[]}), fandomSetup=()=>({});
    const prepareImageRequest=async(c,p,s,d,r,ref)=>makeImageRequest(c,p,s,d,r,ref);
    const describeReferenceTransport=()=>{}, referenceBlob=async blob=>blob, identityImages=async()=>[];
    const styleSourceLabel=()=> 'fixture style reference';
    const readNaiStyleOptions=()=>({fit:'contain'}),naiRelayApproved=()=>false,readOpenAIReferenceMode=()=> 'auto',host={crypto:globalThis.crypto};
    ${section('    async function styleImage(','    async function listModels(')}
    ${section('    function redrawConnection(','    async function compileComic(')}
    ${section('    async function comicGenerationOptions(','    async function scanComicPageArt(')}
    ${section('    async function generationDetails(','    async function drawPoster(')}
    return {comicGenerationOptions,drawComicPanel};
`);

const activeChat=()=>({chatId:'origin',characterId:1,chat:[{mes:'start',is_user:true},
    {mes:'An older AI scene.',swipe_id:2},{mes:'The newer AI reply.',swipe_id:0}]});
const styleModes={default:null,reference:{name:'Reference',reference:true,imageId:'style-file',line:'wobbly graphite'},
    artist:{name:'Artist',artist:{name:'Artist',mode:'raw',positive:'1.2::minimal poster ink::'}}};
const panel=(i,extra={})=>({id:'p'+i,letters:[],scene:{base:'scene '+i+' with one woman',negative:'signage',
    sourceQuote:'old quote '+i,shot:{framing:'full body'},characters:[{positive:'silver hair',negative:''}]},...extra});

async function fixture(mode,{record,failAt=-1,beforePrepare}={}) {
    const chat=activeChat(), context=()=>chat, field=fields(), requests=[], inserts=[], art=new Map();
    let source=sourceAt(chat,1), activeStyle=styleModes[mode], serial=0;
    let stored=record ?? {layout:'two',pages:1,revision:1,historyId:'comic-fixture',sourceIndex:1,panels:[panel(1),panel(2)]};
    const library={async getComic(){return structuredClone(stored);},async getComicArt(id){return art.get(id);},
        async getStyleImage(){return png;},async listHistory(){return {rows:[{id:stored.historyId,sourceKey:comicSourceKey(sourceAt(chat,1)),record:stored}]};},
        async commitComic(key,next,revision,pending){
            assert.equal(key,comicSourceKey(sourceAt(chat,1)));
            for (const [id,blob] of pending) art.set(id,blob);
            stored={...structuredClone(next),revision:revision+1};
            return stored;
        }};
    const sceneSelection=()=>source, matches=value=>sourceAt(chat,value.index).key===value.key;
    const connection={imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2',imageKey:'fixture',
        imageBase:'https://fixture.invalid/v1',otherBase:'https://fixture.invalid/v1',otherKey:'fixture'};
    for (const entry of stored.panels) if (entry.imageId) art.set(entry.imageId,png);
    const {comicGenerationOptions,drawComicPanel}=makeHandlers({context,sceneSelection,matches,pictures:library,stage:noop,
        readConnections:()=>({...connection,artistString:activeStyle?.artist}),selectedDrawingStyle:()=>activeStyle,
        prepareArtist:async (_connection,_signal,style)=>{assert.strictEqual(style,activeStyle); await beforePrepare?.();},
        generate:async (_connection,_key,request)=>{
            requests.push(request);
            if (requests.length===failAt) throw Error('fixture image failure');
            return png;
        }},Image,URL,{endpoint,IMAGE_PATHS,knownNaiModel,makeImageRequest,MODELS,supportsStyleImage,STYLE_FIELDS},
        {comicPanelOptions,adaptedDrawingCard,scopeFandom,NATIVE_IMAGE_PROVIDERS,geminiImageTransport,fingerprintReference});
    const view=createComicView({host,field,library,sceneSelection,matches,isActive:()=>true,busy:()=>false,
        generationOptions:comicGenerationOptions,renderImage:drawComicPanel,run:action=>action(new AbortController().signal),
        stage:noop,status:noop,download:noop,autoScan:()=>false,confirm:async()=>true,uniqueId:()=>`art-${++serial}`,
        insert:request=>inserts.push(request)});
    view.bind();await view.refresh();
    return {field,requests,inserts,library,context,get stored(){return stored;},
        chooseStyle:mode=>{activeStyle=styleModes[mode];},chooseFloor:index=>{source=sourceAt(chat,index);}};
}

for (const mode of Object.keys(styleModes)) test(`comic ${mode} sends the style on the selected older floor and freezes it after one success`,async()=>{
    const f=await fixture(mode,{failAt:2});
    assert.equal(f.field('comicInsert').disabled,true);
    await assert.rejects(f.field('comicGenerate').onclick(),/fixture image failure/);
    assert.deepEqual(f.stored.generationBaseline.requestStyle,styleModes[mode]);
    assert.equal(f.field('comicInsert').disabled,true);
    f.chooseStyle(mode==='artist'?'reference':'artist');
    await f.field('comicGenerate').onclick();
    assert.equal(f.requests.length,3);
    assert.deepEqual(f.requests.map(request=>!!request.styleImage),Array(3).fill(mode==='reference'));
    const styleCue={default:/anime facial features/,reference:/wobbly graphite/,artist:/minimal poster ink/}[mode];
    for (const [index,request] of f.requests.entries()) {
        assert.match(request.prompt,styleCue);
        assert.match(request.prompt,new RegExp('scene '+(index===0?1:2)));
        if (mode==='reference') assert.equal(await request.body.get('image[]').text(),'local image fixture');
    }
    assert(f.stored.panels.every(entry=>entry.imageId && entry.generation.styleName===styleModes[mode]?.name));
    assert.equal(f.field('comicInsert').disabled,false);
    f.field('comicInsert').onclick();
    assert.equal(f.inserts.length,1);
    assert.equal(f.inserts[0].floor,1);
    assert.equal((await f.inserts[0].load()).type,'image/png');
});

test('changing the selected floor while the original floor still exists blocks the pending draw',async()=>{
    const prepared=Promise.withResolvers();
    const f=await fixture('artist',{beforePrepare:()=>prepared.promise});
    const job=f.field('comicGenerate').onclick();
    await Promise.resolve();
    f.chooseFloor(2);
    prepared.resolve();
    await assert.rejects(job,/原楼层已变更/);
    assert.equal(f.requests.length,0);
});

test('ordinary single redraw uses the existing panel style and its newly edited scene, with work style preserved after reordering',async()=>{
    const snapshot=style=>({model:'gpt-image-2',imageProtocol:'openai',imageProvider:'other',requestStyle:style,draw:{seed:23}});
    const f=await fixture('reference',{record:{layout:'story',pages:1,revision:1,historyId:'mixed',
        generationBaseline:snapshot(null),panels:[panel(1,{imageId:'first',generation:snapshot(null)}),
            panel(2,{imageId:'second',generation:snapshot(styleModes.artist)}),panel(3)]}});
    f.field('comicPanel').value='p2'; f.field('comicPanel').onchange();
    f.field('comicScene').value='latest manual scene'; f.field('comicScene').onchange();
    f.field('comicEarlier').onclick();
    await f.field('comicSingle').onclick();
    assert.match(f.requests[0].prompt,/minimal poster ink[\s\S]*latest manual scene/);
    await f.field('comicGenerate').onclick();
    assert.match(f.requests[1].prompt,/anime facial features/);
    assert.match(f.requests[1].prompt,/scene 3/);
    assert.equal(f.stored.generationBaseline.requestStyle,null);
});

test('the comic gallery opens insertion at the exact original floor only while chat, swipe and text still match',async()=>{
    const f=await fixture('default');
    await f.field('comicGenerate').onclick();
    f.field('comicInsert').onclick();
    const field=fields(), inserted=[], baseChat=f.context();
    let chat=structuredClone(baseChat);
    const gallery=createComicHistory({host,field,library:f.library,context:()=>chat,
        confirm:async()=>true,download:noop,writeDetails:noop,changed:noop,insert:options=>inserted.push(options)});
    gallery.bind();field('openComicLibrary').onclick();
    await new Promise(resolve=>setImmediate(resolve));
    await field('comicHistoryInsert').onclick();
    assert.equal(inserted[0].floor,1);
    assert.equal(inserted[0].asset,f.inserts[0].asset);
    assert.equal((await inserted[0].load()).type,'image/png');

    for (const update of [c=>{c.chatId='other';},c=>{c.chat[1].swipe_id++;},c=>{c.chat[1].mes+=' edited';}]) {
        chat=structuredClone(baseChat);
        update(chat);
        await field('comicHistoryInsert').onclick();
        assert.equal(inserted.at(-1).floor,undefined);
    }
    f.library.getComicArt=async()=>undefined;
    await assert.rejects(inserted[0].load(),/无法读取已生成的漫画画格/);
});
