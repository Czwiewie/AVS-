import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createWorkQueue} from '../src/work-queue.js';
import {archiveScope} from '../src/identity.js';
import {comicSpec} from '../src/comics.js';

const studio=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
function section(start,end) {
    const first=studio.indexOf(start),last=studio.indexOf(end,first+start.length);
    assert(first>=0 && last>=0);return studio.slice(first,last);
}
const actual=new Function('state','archiveScope','comicSpec',`
    const context=()=>state.ctx, matches=source=>source.key===state.source.key && source.text===state.source.text;
    const keyKinds=['vision','nai','comfy','other'],nativeProtocols=[];
    const readKey=(kind,base)=>{state.keyReads.push([kind,base]);return 'restored-'+kind;};
    const validateImageConnection=connection=>{assertKey(connection);};
    const assertKey=connection=>{if(!connection.imageKey)throw Error('missing image key');};
    const prepareArtist=async()=>{},planPoster=async()=>{throw Error('unexpected poster');};
    const compile=async()=>{state.planCalls++;return {base:'fixed queued scene',characters:[],negative:''};};
    const styleImage=async()=>undefined,identityImages=async()=>[];
    const prepareImageRequest=async(connection,plan,style,draw)=>({connection,plan,style,draw});
    const generate=async(connection,key,request,signal,onRead,task)=>{
        state.requests.push({connection,request,task});return state.generate(request,task,signal);
    };
    const generationDetails=async(blob,request,connection,draw)=>({model:connection.imageModel,draw,seed:request.draw.seed});
    const host={crypto:{getRandomValues(array){array[0]=++state.seed;return array;}}};
    const posterOptions=(connection,draw)=>({connection,draw:{...draw,count:1}});
    const stage=()=>{},notify=message=>state.notices.push(message),uniqueId=()=> 'saved-'+(++state.id);
    const isSelectedFloor=()=>false,paintPreview=()=>{},paintPoster=()=>{};
    const comicView={invalidate(){},async refresh(){}},activePage='draw';
    const temporaryPictures=new Map();let rows=[],posterPreview;
    const pictures={async add(row){state.saved.push(row);},async getComic(){return structuredClone(state.comic);},
        async commitComic(_source,next,revision,images){
            if(state.failComicCommit)throw Error('injected comic save failure');
            if(revision!==state.comic.revision)throw Error('revision conflict');
            state.comic={...structuredClone(next),revision:revision+1};state.committed.push(images);return state.comic;
        }};
    const drawComicPanel=async(panel,cell,index,options,signal,pending)=>{
        state.panelRequests.push({panel:structuredClone(panel),index,draw:structuredClone(options.draw),task:pending.task});
        return state.renderPanel(panel,index,options,signal,pending);
    };
    ${section('    function sameJobSource(snapshot)','    async function captureDrawingJob(')}
    ${section('    async function prepareJobPlan(','    async function prepareAutomaticDrawing(')}
    return {executeDrawingJob,executeComicJob,jobConnection};
`);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate) {for(let i=0;i<100 && !predicate();i++)await tick();assert(predicate(),'queue did not settle');}
function fixture() {
    const source={key:'source-1',index:1,text:'所选楼层正文。',visualText:'所选楼层正文。'};
    const state={source,ctx:{chatId:'chat',characterId:1},keyReads:[],requests:[],panelRequests:[],saved:[],committed:[],notices:[],id:0,seed:100,planCalls:0};
    state.generate=async()=>new Blob(['fixture'],{type:'image/png'});
    state.renderPanel=async()=>({blob:new Blob(['comic'],{type:'image/png'}),generation:{model:'fixture-model',requestPlan:{base:'comic scene'},requestStyle:null}});
    const snapshot={kind:'illustration',scope:archiveScope(state.ctx),card:'card-1',source,draw:{count:3,seed:null},style:null,
        connection:{imageProtocol:'comfy',imageProvider:'comfy',imageModel:'fixture-model',imageBase:'http://comfy.test',comfyBase:'http://comfy.test',
            comfyKey:'live-comfy',imageKey:'live-image',visionBase:'https://vision.test/v1',visionKey:'live-vision'}};
    const executor=actual(state,archiveScope,comicSpec);
    return {state,snapshot,executor};
}

test('actual studio batch resumes the failed image with its frozen seed and plan, without redrawing completed images',async()=>{
    const {state,snapshot,executor}=fixture();let persisted=[];
    state.generate=async()=>{
        if(state.requests.length===2)throw Object.assign(Error('download failed'),{comfyTask:'accepted-second'});
        return new Blob(['image'],{type:'image/png'});
    };
    const queue=createWorkQueue({execute:executor.executeDrawingJob,persist:rows=>{persisted=structuredClone(rows);}});
    queue.enqueue(snapshot,{id:'three-images'});await until(()=>queue.list()[0].state==='failed');await queue.whenPersisted();
    assert.equal(state.saved.length,1);assert.equal(state.planCalls,1);
    assert.deepEqual(state.requests.map(row=>row.request.draw.seed),[101,102]);
    assert.equal(persisted[0].checkpointData.completed,1);
    assert.equal(persisted[0].checkpointData.nextSeed,102);
    assert.equal(persisted[0].checkpointData.plan.base,'fixed queued scene');
    const restored=createWorkQueue({execute:executor.executeDrawingJob,initial:persisted,persist:rows=>{persisted=structuredClone(rows);}});
    await tick();assert.equal(state.requests.length,2);assert.equal(restored.list()[0].state,'held');
    restored.start('three-images');await until(()=>restored.list()[0].state==='completed');
    assert.equal(state.saved.length,3);assert.equal(state.planCalls,1);
    assert.deepEqual(state.requests.map(row=>[row.request.draw.seed,row.task]),[[101,undefined],[102,undefined],[102,'accepted-second'],[103,undefined]]);
    assert(state.keyReads.some(([kind,base])=>kind==='comfy'&&base==='http://comfy.test'));
    assert.equal(restored.list()[0].checkpointData.completed,3);queue.dispose();restored.dispose();
});

test('an already-completed queued batch makes no planner, reference or generation request',async()=>{
    const {state,snapshot,executor}=fixture();
    const queue=createWorkQueue({initial:[{id:'done-batch',snapshot,checkpointData:{completed:3,lastImageId:'saved-last'}}],execute:executor.executeDrawingJob});
    queue.start('done-batch');await until(()=>queue.list()[0].state==='completed');
    assert.equal(state.planCalls,0);assert.equal(state.requests.length,0);assert.equal(state.saved.length,0);queue.dispose();
});

test('a switched chat rejects queued work before planning or a paid generation request',async()=>{
    const {state,snapshot,executor}=fixture();state.ctx.chatId='another-chat';
    await assert.rejects(executor.executeDrawingJob(snapshot,new AbortController().signal,{}),/原聊天和回复版本/);
    assert.equal(state.planCalls,0);assert.equal(state.requests.length,0);
});

test('actual queued comic recovery never reuses an already-completed panel task id on the next missing panel',async()=>{
    const {state,snapshot,executor}=fixture();
    state.comic={layout:'story',pages:1,historyId:'comic-1',revision:1,panels:[
        {id:'p1',imageId:'old-first',scene:{base:'one'},letters:[]},
        {id:'p2',scene:{base:'two'},letters:[]},{id:'p3',scene:{base:'three'},letters:[]}]};
    const value={...snapshot,kind:'comic',comicHistory:'comic-1',comicSource:'comic-source',fandomWorks:[],
        comicFingerprint:JSON.stringify([state.comic.layout,state.comic.pages,state.comic.panels.map(panel=>[panel.id,panel.scene,panel.letters])])};
    state.renderPanel=async(_panel,index)=>{
        if(index===2 && state.panelRequests.length===2)throw Error('third panel failed before acceptance');
        return {blob:new Blob(['panel']),generation:{model:'fixture',requestStyle:null,requestPlan:{base:'scene'}}};
    };
    const queue=createWorkQueue({initial:[{id:'comic-recovery',snapshot:value,checkpointData:{completed:1},comfyTask:'accepted-second-panel'}],execute:executor.executeDrawingJob});
    queue.start('comic-recovery');await until(()=>queue.list()[0].state==='failed');
    assert.equal(state.comic.panels[1].imageId,'saved-1');assert.equal(state.comic.panels[2].imageId,undefined);
    assert.equal(queue.list()[0].comfyTask,undefined,'the second panel remote job is complete');
    assert.equal(queue.list()[0].checkpointData.completed,2);
    queue.retry('comic-recovery');await until(()=>queue.list()[0].state==='completed');
    assert.deepEqual(state.panelRequests.map(row=>[row.index,row.task]),[[1,'accepted-second-panel'],[2,undefined],[2,undefined]]);
    queue.dispose();
});

test('a stored remote comic job cannot be reassigned after an earlier completed panel is cleared',async()=>{
    const {state,snapshot,executor}=fixture();
    state.comic={layout:'story',pages:1,historyId:'comic-1',revision:2,panels:[
        {id:'p1',scene:{base:'one'},letters:[]},{id:'p2',scene:{base:'two'},letters:[]},{id:'p3',scene:{base:'three'},letters:[]}]};
    const value={...snapshot,kind:'comic',comicHistory:'comic-1',comicSource:'comic-source',fandomWorks:[],
        comicFingerprint:JSON.stringify([state.comic.layout,state.comic.pages,state.comic.panels.map(panel=>[panel.id,panel.scene,panel.letters])])};
    await assert.rejects(executor.executeDrawingJob(value,new AbortController().signal,
        {comfyTask:'accepted-p2',checkpointData:{completed:1,panelId:'p2',panelSeed:123}}),/画格.*变更|重新加入清单/);
    assert.equal(state.panelRequests.length,0);assert.equal(state.committed.length,0);
});

test('a returned comic image survives a storyboard commit failure in the illustration gallery',async()=>{
    const {state,snapshot,executor}=fixture();state.failComicCommit=true;
    state.comic={layout:'story',pages:1,historyId:'comic-1',revision:1,panels:[
        {id:'p1',scene:{base:'one'},letters:[]},{id:'p2',scene:{base:'two'},letters:[]},{id:'p3',scene:{base:'three'},letters:[]}]};
    const value={...snapshot,kind:'comic',comicHistory:'comic-1',comicSource:'comic-source',fandomWorks:[],
        comicFingerprint:JSON.stringify([state.comic.layout,state.comic.pages,state.comic.panels.map(panel=>[panel.id,panel.scene,panel.letters])])};
    await assert.rejects(executor.executeDrawingJob(value,new AbortController().signal,{}),/原图已保留在插图库/);
    assert.equal(state.panelRequests.length,1);assert.equal(state.saved.length,1);
    assert.equal(state.saved[0].comicRecovery.panelId,'p1');assert.equal(state.saved[0].scope,value.scope);
    assert.equal(await state.saved[0].blob.text(),'comic');assert.equal(state.comic.panels[0].imageId,undefined);
});
