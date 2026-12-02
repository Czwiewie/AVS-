import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {makeImageRequest,knownNaiModel,MODELS} from '../src/api.js';
import {persistedWorkQueue} from '../src/work-queue.js';
import {NAI_REFERENCE_DEFAULTS} from '../src/nai-reference.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>{
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert(a>=0 && b>a,start);return source.slice(a,b);
};
const graph=(name,marker)=>({name,graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:marker+', {{positive}}'}},
    '2':{class_type:'SaveImage',inputs:{images:['1',0]}}},positive:'markers',output:'2'});
const oldGraph=graph('archived ink workflow','archived_ink_signature');
const currentGraph=graph('current watercolor workflow','current_watercolor_signature');
const plan={base:'one woman by a window',negative:'',characters:[{positive:'adult woman, black hair, white silk robe'}]};
const reference={name:'archived ink',reference:true,line:'delicate ink contours'};
const loadBuild=new Function('state','deps',`
    const {knownNaiModel,MODELS,NAI_REFERENCE_DEFAULTS}=deps;
    const field=key=>state.fields[key]??={value:'',checked:false},detail=state.record;
    const settings=()=>state.saved,save=()=>state.writes++;
    const nativeProtocols=[],defaults={},naiRefInputs={};
    const openHistorySource=()=>({index:4}),syncImageFields=()=>{},setDraw=()=>{},saveDraw=()=>{};
    const isGptImageModel=()=>false,historyDraftReference=()=>undefined,setNaiStyleOptions=()=>{};
    const setDraft=(...args)=>{state.draft=args;},go=()=>{},setStatus=value=>state.status=value;
    const showComfyWorkflow=value=>state.shown=value,comfyProfiles={refresh(){}};
    ${section('    function loadHistory(','    async function removeHistory(')}
    return loadHistory;
`);

test('loading a historical Comfy illustration for editing restores its workflow instead of mixing the current workflow style',()=>{
    const record={model:'archived ink workflow',imageProvider:'comfy',imageProtocol:'comfy',plan,requestPlan:plan,
        requestStyle:reference,draw:{seed:2},comfyWorkflow:oldGraph,comfyPromptMode:'prose'};
    const state={record,saved:{comfyWorkflow:currentGraph,comfyPromptMode:'tags'},fields:{},writes:0};
    loadBuild(state,{knownNaiModel,MODELS,NAI_REFERENCE_DEFAULTS})();
    const request=makeImageRequest({imageProtocol:'comfy',comfyWorkflow:state.saved.comfyWorkflow,
        comfyPromptMode:state.saved.comfyPromptMode},plan,state.draft[3],{seed:2});
    assert.match(request.comfy.positive,/archived_ink_signature/);
    assert.doesNotMatch(request.comfy.positive,/current_watercolor_signature/);
    assert.equal(state.saved.comfyPromptMode,'prose');
    assert.notStrictEqual(state.saved.comfyWorkflow,record.comfyWorkflow,'editing state must not mutate historical workflow');
    assert.deepEqual(record.comfyWorkflow,oldGraph);
});

const queueBuild=new Function('state',`
    const sameJobSource=()=>true,jobConnection=snapshot=>structuredClone(snapshot.connection);
    const validateImageConnection=()=>{},executeComicJob=()=>{throw Error('Unexpected comic');},posterOptions=(connection,draw)=>({connection,draw});
    const prepareJobPlan=async snapshot=>({plan:snapshot.plan,style:snapshot.style});
    const styleImage=async(_style,connection)=>{
        state.expected.push(connection.referenceImageHash);
        if(connection.referenceImageHash && connection.referenceImageHash!==state.originalHash)throw Error('历史原图已被替换');
        connection.preparedStyleImageHash=state.originalHash;
        return {sourceHash:state.originalHash,image:{data:state.originalHash}};
    };
    const identityImages=async()=>[],prepareImageRequest=async(_connection,_plan,_style,_draw,_refs,reference)=>({reference});
    const generate=async()=>{state.posts++;if(state.posts===2)throw Error('Interrupted second picture');return new Blob(['picture']);};
    const generationDetails=async(_blob,request)=>({referenceImageHash:request.reference.sourceHash});
    const pictures={add:async row=>state.saved.push(row)},uniqueId=()=> 'picture-'+state.posts;
    const host={crypto:globalThis.crypto},stage=()=>{},notify=()=>{},paintPoster=()=>{},paintPreview=()=>{},isSelectedFloor=()=>false;
    const archiveScope=()=> 'chat',context=()=>({}),temporaryPictures=new Map();let posterPreview,rows=[];
    ${section('    async function executeDrawingJob(','    async function executeComicJob(')}
    return executeDrawingJob;
`);

test('resuming a partially generated reference-style queue keeps the first successful original fingerprint',async()=>{
    const first='a'.repeat(64),second='b'.repeat(64);
    const state={expected:[],originalHash:first,posts:0,saved:[]};
    const execute=queueBuild(state),snapshot={kind:'illustration',scope:'chat',card:'card',source:{key:'reply',text:'story',index:4},
        connection:{imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2',referenceSettings:{sendOriginal:true}},
        draw:{count:2,seed:9},plan,style:{...reference,imageId:'same-image-id'}};
    const task={checkpointData:{},async checkpoint(value){this.checkpointData=structuredClone(value);}};
    await assert.rejects(execute(snapshot,new AbortController().signal,task),/Interrupted second picture/);
    assert.equal(state.saved.length,1);assert.equal(task.checkpointData.completed,1);
    state.originalHash=second;
    await assert.rejects(execute(snapshot,new AbortController().signal,task),/原图已被替换/);
    assert.equal(state.posts,2,'a resumed request must stop before sending the changed style');
    assert.equal(state.expected.at(-1),first);
});


test('an unchanged reference original resumes after queue persistence without restarting saved pictures',async()=>{
    const originalHash='c'.repeat(64),state={expected:[],originalHash,posts:0,saved:[]};
    const execute=queueBuild(state),snapshot={kind:'illustration',scope:'chat',card:'card',source:{key:'reply',text:'story',index:4},
        connection:{imageProtocol:'openai',imageProvider:'other',imageModel:'gpt-image-2',referenceSettings:{sendOriginal:true}},
        draw:{count:2,seed:9},plan,style:{...reference,imageId:'same-image-id'}};
    const task={checkpointData:{},async checkpoint(value){this.checkpointData=structuredClone(value);}};
    await assert.rejects(execute(snapshot,new AbortController().signal,task),/Interrupted second picture/);
    const [persisted]=persistedWorkQueue([{id:'job',label:'two pictures',state:'failed',snapshot,checkpointData:task.checkpointData}]);
    assert.equal(persisted.checkpointData.referenceImageHash,originalHash);
    assert.equal(persisted.checkpointData.completed,1);
    task.checkpointData=persisted.checkpointData;
    const completed=await execute(persisted.snapshot,new AbortController().signal,task);
    assert.equal(state.saved.length,2);assert.equal(state.posts,3,'the first saved image is not submitted again');
    assert.equal(state.expected.at(-1),originalHash);assert.equal(task.checkpointData.referenceImageHash,originalHash);
    assert.equal(task.checkpointData.completed,2);assert.equal(completed.imageId,state.saved[1].id);
});
