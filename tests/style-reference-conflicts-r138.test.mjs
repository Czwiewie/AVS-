import assert from 'node:assert/strict';
import test from 'node:test';
import {createVibeView,vibeMarkup} from '../src/vibe-view.js';
import {readFileSync} from 'node:fs';
import {makeImageRequest,MODELS} from '../src/api.js';
import {applyNaiVibes,assertNaiVibeCompatible,prepareNaiVibes} from '../src/nai-vibe.js';

// Actual Vibe view/controller with a small DOM and in-memory store. No API calls.
const encoding=btoa('stored paid encoding');
const items=()=>[
    {id:'a',hash:'hash-a',name:'蓝色水彩',enabled:true,strength:0.5,informationExtracted:1,image:null,encodings:{'v4-5full':{'1.00':encoding}}},
    {id:'b',hash:'hash-b',name:'紫色平涂',enabled:false,strength:0.6,informationExtracted:1,image:null,encodings:{'v4-5full':{'1.00':encoding}}}
];
class Element {
    constructor(){this.children=[];this.dataset={};this.style={};this.value='';this.checked=false;this.textContent='';}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
}
const connection={imageProtocol:'nai',imageModel:'nai-diffusion-4-5-full'};
function setup({enabled=false,load}={}) {
    const fields=new Map(),field=name=>{if(!fields.has(name))fields.set(name,new Element());return fields.get(name);};
    let state={enabled,normalize:true,items:items()};
    const host={document:{createElement:()=>new Element(),createTextNode:value=>value},URL:{revokeObjectURL(){}}};
    const events=[],store={load:load ?? (async()=>structuredClone(state)),
        setEnabled:async value=>{state={...state,enabled:value};},setNormalize:async value=>{state={...state,normalize:value};},
        put:async value=>{state={...state,items:state.items.map(item=>item.id===value.id?value:item)};}};
    const view=createVibeView({host,field,store,connection:()=>connection,run:fn=>fn(new AbortController().signal),download(){},
        onChange:(...args)=>events.push({args,summary:view.summary(),rows:field('vibeRows').children.length,enabled:field('vibeEnabled').checked})});
    return {view,field,events,get state(){return state;}};
}

test('Vibe explanation makes the default/text-reference mixing layer and incompatible modes explicit',()=>{
    const html=vibeMarkup();
    assert.match(html,/额外的画风混合层/);assert.match(html,/默认画风或只用文字的参考画风/);
    assert.match(html,/画师串模式不叠加/);assert.match(html,/原图精确参考不能与它同时使用/);
});

test('Vibe summary exposes only selected names after a complete refresh and returns independent copies',async()=>{
    const {view,field,events}=setup({enabled:true});
    assert.equal(view.summary(),null);
    await view.refresh();
    assert.deepEqual(view.summary(),{count:1,names:['蓝色水彩']});
    assert.equal(field('vibeRows').children.length,2);assert.equal(events.length,1);
    assert.deepEqual(events[0],{args:[],summary:{count:1,names:['蓝色水彩']},rows:2,enabled:true});
    assert.equal(JSON.stringify(events).includes(encoding),false);
    const report=view.summary();report.names[0]='changed';report.names.push('injected');report.count=99;
    assert.deepEqual(view.summary(),{count:1,names:['蓝色水彩']});
});

test('Vibe global and per-reference toggles refresh the summary without deleting the user selections or encodings',async()=>{
    const fixture=setup();fixture.view.bind();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(fixture.view.summary(),null);
    fixture.field('vibeEnabled').checked=true;await fixture.field('vibeEnabled').onchange();
    assert.deepEqual(fixture.view.summary(),{count:1,names:['蓝色水彩']});
    const second=fixture.field('vibeRows').children[1].children[0].children[0];
    second.checked=true;await second.onchange();
    assert.deepEqual(fixture.view.summary(),{count:2,names:['蓝色水彩','紫色平涂']});
    fixture.field('vibeEnabled').checked=false;await fixture.field('vibeEnabled').onchange();
    assert.equal(fixture.view.summary(),null);
    assert.equal(fixture.state.items.every(item=>item.enabled),true);
    assert.equal(fixture.state.items[0].encodings['v4-5full']['1.00'],encoding);
    assert.equal(fixture.events.at(-1).enabled,false);assert.equal(fixture.events.at(-1).summary,null);
    assert.equal(fixture.events.every(event=>event.args.length===0),true);
});

test('stale or disposed Vibe refreshes cannot emit an obsolete style summary',async()=>{
    const resolvers=[],fixture=setup({load:()=>new Promise(resolve=>resolvers.push(resolve))});
    const old=fixture.view.refresh(),latest=fixture.view.refresh();
    resolvers[1]({enabled:true,normalize:true,items:[items()[1],{...items()[0],name:'最新混合层'}]});await latest;
    assert.deepEqual(fixture.view.summary(),{count:1,names:['最新混合层']});assert.equal(fixture.events.length,1);
    resolvers[0]({enabled:true,normalize:true,items:items()});await old;
    assert.deepEqual(fixture.view.summary(),{count:1,names:['最新混合层']});assert.equal(fixture.events.length,1);
    const pending=fixture.view.refresh();fixture.view.dispose();
    resolvers[2]({enabled:true,normalize:true,items:items()});await pending;
    assert.equal(fixture.view.summary(),null);assert.equal(fixture.events.length,1);
});


const studioSource=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
function sourceSection(start,end) {const a=studioSource.indexOf(start),b=studioSource.indexOf(end,a+start.length);assert(a>=0&&b>a);return studioSource.slice(a,b);}
const scene={base:'one adult woman standing by a window',characters:[{positive:'adult woman, black hair, ivory silk dress'}]};
const locked={id:'artist-a',name:'画师串 A',mode:'raw',positive:'1.2::artist:fixed_a::, marker ochre brushwork',negative:'A defects'};
const referenceStyle={name:'参考 B',reference:true,line:'fine violet reference contours',rendering:'flat violet fills'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const pixels={type:'image/png',data:png.toString('base64'),blob:new Blob([png],{type:'image/png'})};

test('MiniMax H3 reference style uses its own image capacity even when the connection retains an old artist',()=>{
    const connection={imageProtocol:'minimax',imageModel:'MiniMax-H3-Image',artistString:locked};
    const request=makeImageRequest(connection,scene,referenceStyle,{seed:7},[{subject:1,image:pixels}],{image:pixels});
    assert.equal(request.body.images.length,2);assert.equal(request.referenceUsage.characters,1);assert.equal(request.referenceUsage.style,true);
    assert.match(request.prompt,/fine violet reference contours/);assert.doesNotMatch(request.prompt,/marker ochre brushwork|azur lane/i);
    assert.strictEqual(connection.artistString,locked,'request normalization does not rewrite unrelated saved connection state');
    const artistOnly=makeImageRequest({...connection,artistString:undefined},scene,{name:locked.name,artist:locked},{seed:7});
    assert.equal(artistOnly.body.images,undefined);assert.equal(artistOnly.body.disable_prompt_enhanced,true);
    assert.match(artistOnly.prompt,/1\.2::artist:fixed_a::/);assert.doesNotMatch(artistOnly.prompt,/fine violet reference contours|azur lane/i);
});

const prepareFactory=new Function('deps','state',`
    const {makeImageRequest,MODELS,applyNaiVibes,assertNaiVibeCompatible,prepareNaiVibes}=deps;
    const vibeStore={load:async()=>{state.storeReads++;throw Error('Artist requests must not read a Vibe library');}};
    const vibeView={prepare:async()=>{state.vibeCalls++;throw Error('Artist requests must not prepare a Vibe');}};
    ${sourceSection('    async function prepareImageRequest(','    function sameJobSource(')}
    return prepareImageRequest;
`);
test('actual artist request handler ignores stale reference pixels and Vibe snapshots without requiring an old artist connection',async()=>{
    const state={storeReads:0,vibeCalls:0},prepare=prepareFactory({makeImageRequest,MODELS,applyNaiVibes,assertNaiVibeCompatible,prepareNaiVibes},state);
    const preparedVibes={images:[encoding],strengths:[0.8],informationExtracted:[1],ids:['vibe-a'],normalize:true};
    const connection={imageProtocol:'nai',imageProvider:'official',imageModel:MODELS[0],naiModel:MODELS[0],preparedVibes,
        referenceSettings:{sendOriginal:true},artistString:undefined};
    const style={...referenceStyle,artist:locked};
    const request=await prepare(connection,scene,style,{seed:7,quality:true},[],{naiData:'stale-reference-pixels',options:{strength45:0.8,fidelity45:0.5}},new AbortController().signal);
    assert.match(request.prompt,/1\.2::artist:fixed_a::/);assert.doesNotMatch(request.prompt,/fine violet reference contours|azur lane/i);
    assert.equal(request.body.parameters.director_reference_images,undefined);
    assert.equal(request.body.parameters.reference_image_multiple,undefined);assert.equal(request.body.parameters.qualityToggle,false);
    assert.equal(state.storeReads,0);assert.equal(state.vibeCalls,0);
});

const labelFactory=new Function('state','field','MODELS',`
    const chosenArtStyle=()=>state.style,currentProtocol=()=>state.protocol,selectedNaiModel=()=>state.model;
    const savedArtists=()=>state.style?.artist?[state.style.artist]:[],findArtist=id=>savedArtists().find(row=>row.id===id);
    const artistSourceFor=()=>({href:'https://example.test/artists',name:'reference test'}),DEFAULT_ART_LABEL='默认碧蓝航线画风';
    const Option=function(text,value){this.text=text;this.value=value;},artistTemplateStatus=()=> 'raw',describeReferenceTransport=()=>{};
    const vibeView={summary:()=>state.extra,describe:()=>!state.conflict};
    ${sourceSection('    function syncArtistChoice(','    function setArtistChoice(')}
    return syncArtistChoice;
`);
test('actual style label shows active Vibe mixing and conflicts while excluding artist and unsupported routes',()=>{
    const fields=new Map(),field=name=>{if(!fields.has(name)){const value=new Element();value.setAttribute=()=>{};fields.set(name,value);}return fields.get(name);};
    const state={protocol:'nai',model:MODELS[0],style:referenceStyle,extra:{count:3,names:['氛围 A','氛围 C','氛围 D']},conflict:false};
    const sync=labelFactory(state,field,MODELS);sync();
    assert.match(field('styleStatus').textContent,/参考画风「参考 B」.*氛围参考（混合）.*氛围 A、氛围 C 等 3 条/);
    state.conflict=true;sync();assert.match(field('styleStatus').textContent,/氛围参考组合不可用/);assert.doesNotMatch(field('styleStatus').textContent,/（混合）/);
    state.conflict=false;state.style=null;sync();assert.match(field('styleStatus').textContent,/默认碧蓝航线画风.*氛围参考（混合）/);
    state.style={artist:locked};sync();assert.match(field('styleStatus').textContent,/画师串「画师串 A」/);assert.doesNotMatch(field('styleStatus').textContent,/氛围 A|氛围参考/);
    state.style=referenceStyle;
    for(const [protocol,model]of [['nai',MODELS[1]],['openai',MODELS[0]],['gemini',MODELS[0]],['comfy',MODELS[0]]]) {
        state.protocol=protocol;state.model=model;sync();assert.doesNotMatch(field('styleStatus').textContent,/氛围 A|氛围参考/);
    }
});
