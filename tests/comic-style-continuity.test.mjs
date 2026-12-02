import assert from 'node:assert/strict';
import test from 'node:test';
import {createComicView} from '../src/comic-view.js';

const noop=()=>{};
const ctx={save:noop,restore:noop,fillRect:noop,drawImage:noop,fillText:noop,strokeText:noop};
class Element {
    value='';children=[];dataset={};
    replaceChildren(...children){this.children=children;}
    append(...children){this.children.push(...children);}
    setAttribute(){}
    getContext(){return ctx;}
}
const host={document:{createElement:()=>new Element()},
    Option:class {constructor(text,value){this.text=text;this.value=value;}},
    URL:{createObjectURL:()=> 'blob:comic',revokeObjectURL:noop},
    Image:class {naturalWidth=832;naturalHeight=1216;async decode(){}}};
const generation=name=>({model:'test-model',imageProtocol:'openai',draw:{seed:9},
    requestStyle:{name,artist:{name,positive:'artist:'+name}},requestPlan:{base:'original '+name}});
const panel=(index,extra={})=>({id:'panel-'+index,letters:[],scene:{base:'distinct scene '+index,
    sourceQuote:'line '+index,shot:{framing:'full body'},characters:[]},...extra});

async function fixture(panels,generationOptions) {
    const fields=new Map(),field=name=>{
        if (!fields.has(name)) fields.set(name,new Element());
        return fields.get(name);
    };
    let source={key:'source',index:1,text:'story',visualText:'story'}, renders=[], serial=0, revisionTarget;
    let stored={layout:'story',pages:1,revision:1,panels};
    const view=createComicView({host,field,isActive:()=>true,busy:()=>false,
        sceneSelection:()=>source,matches:value=>value.key===source.key,
        library:{async getComic(){return structuredClone(stored);},async getComicArt(){return new Blob(['image']);},
            async commitComic(_key,record){stored={...structuredClone(record),revision:stored.revision+1};return stored;}},
        requestPlan:noop,generationOptions,autoScan:()=>false,scanArt:noop,openRevision:target=>{revisionTarget=target;},
        renderImage:async (entry,cell,index,options,_signal,pending)=>{
            renders.push({entry,cell,index,options,pending:{...pending}});
            return {blob:new Blob(['new image']),generation:generation('generated')};
        },run:action=>action(new AbortController().signal),stage:noop,status:noop,confirm:async()=>true,
        uniqueId:()=> 'new-'+(++serial),download:noop});
    view.bind();await view.refresh();
    return {view,field,renders,get stored(){return stored;},get revisionTarget(){return revisionTarget;},
        changeSource(){source={...source,key:'other'};}};
}

test('comic continuation awaits frozen settings but keeps each unfinished scene and cell',async()=>{
    const frozen=generation('A'), failed=generation('failed-B');
    let release, captured;
    const ready=new Promise(resolve=>{release=resolve;});
    const f=await fixture([panel(1,{generation:failed}),panel(2,{imageId:'completed',generation:frozen}),panel(3)],
        async (original,signal)=>{captured={original,signal};await ready;return {style:original.requestStyle};});
    const drawing=f.field('comicGenerate').onclick();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(captured.original.requestStyle.name,'A');
    assert(captured.signal instanceof AbortSignal);
    assert.equal(f.renders.length,0);
    release();await drawing;
    assert.deepEqual(f.renders.map(call=>call.entry.scene.base),['distinct scene 1','distinct scene 3']);
    assert.deepEqual(f.renders.map(call=>call.index),[0,2]);
    assert(f.renders.every(call=>call.options.style.name==='A' && call.pending.original===undefined));
    assert.notDeepEqual(f.renders[0].cell,f.renders[1].cell);
});

test('explicit original redraw overrides the first panel frozen settings',async()=>{
    const originals=[];
    const f=await fixture([panel(1,{imageId:'a',generation:generation('A')}),
        panel(2,{imageId:'b',generation:generation('B')}),panel(3)],
        async original=>{originals.push(original);return {style:original.requestStyle};});
    f.field('comicPanel').value='panel-2';f.field('comicPanel').onchange();
    await f.field('comicRepeat').onclick();
    assert.equal(originals[0].requestStyle.name,'B');
    assert.equal(f.renders[0].entry.scene.base,'original B');
    assert.equal(f.renders[0].pending.original.requestStyle.name,'B');
});

test('failed or empty records do not freeze settings before the first completed image',async()=>{
    const originals=[];
    const f=await fixture([panel(1,{generation:generation('failed')}),panel(2,{imageId:'legacy',generation:{}}),panel(3)],
        async original=>{originals.push(original);return {style:{name:'current'}};});
    await f.field('comicGenerate').onclick();
    assert.deepEqual(originals,[undefined]);
    assert(f.renders.every(call=>call.options.style.name==='current'));
});

test('changing the source during asynchronous style preparation prevents all image requests',async()=>{
    let release;
    const ready=new Promise(resolve=>{release=resolve;});
    const f=await fixture([panel(1),panel(2),panel(3)],async()=>{await ready;return {};});
    const drawing=f.field('comicGenerate').onclick();
    await new Promise(resolve=>setImmediate(resolve));
    f.changeSource();release();
    await assert.rejects(drawing,/原楼层已变更/);
    assert.equal(f.renders.length,0);
    assert(f.stored.panels.every(entry=>!entry.imageId));
});

test('comic revisions use the panel or storyboard style without changing the scene source',async()=>{
    const f=await fixture([panel(1,{imageId:'a',generation:generation('A')}),panel(2),panel(3)],async()=>({}));
    f.field('comicAiRevision').onclick();
    assert.equal(f.revisionTarget.useOriginalStyle,true);
    assert.equal(f.revisionTarget.artistString.name,'A');
    assert.equal(f.revisionTarget.imageProtocol,'openai');
    assert.equal(f.revisionTarget.plan.base,'original A');
    f.field('comicPanel').value='panel-2';f.field('comicPanel').onchange();
    f.field('comicAiRevision').onclick();
    assert.equal(f.revisionTarget.useOriginalStyle,true);
    assert.equal(f.revisionTarget.artistString.name,'A');
    assert.equal(f.revisionTarget.plan.base,'distinct scene 2');
});
