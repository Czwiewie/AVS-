import assert from 'node:assert/strict';
import test from 'node:test';
import {createWorkQueue,persistedWorkQueue,portableWorkSnapshot} from '../src/work-queue.js';
import {createWorkQueueView,workQueueMarkup} from '../src/work-queue-view.js';
import {createAutomaticDrawing} from '../src/automatic-drawing.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(condition) {for(let i=0;i<100 && !condition();i++)await delay(3);assert(condition(),'condition timed out');}
const snapshot=(number=1)=>({kind:'illustration',source:{key:'chat-floor-'+number,text:'女角色推开窗。',index:number},
    connection:{imageKey:'secret-key',visionKey:'secret-vision',imageModel:'fixture',imageBase:'https://fixture.test'},
    style:{artist:{positive:'1.2::artist:unchanged::'}},draw:{seed:7},brief:{focus:'窗边人物'}});

test('held tasks keep independent snapshots and start only after explicit confirmation',async()=>{
    const seen=[],queue=createWorkQueue({execute:async input=>seen.push(input)}),input=snapshot();
    const id=queue.enqueue(input,{label:'第 1 楼',held:true});input.style.artist.positive='changed';
    assert.equal(seen.length,0);assert.equal(queue.list()[0].state,'held');
    queue.start(id);await tick();
    assert.equal(seen.length,1);assert.equal(seen[0].style.artist.positive,'1.2::artist:unchanged::');
    assert.equal(queue.list()[0].state,'completed');queue.dispose();
});

test('FIFO is serial by default, a failed item does not block later work, and nothing retries itself',async()=>{
    const first=Promise.withResolvers(),order=[];
    const queue=createWorkQueue({execute:async input=>{order.push(input.source.index);if(input.source.index===1)await first.promise;if(input.source.index===2)throw Error('fixture failure');}});
    queue.enqueue(snapshot(1));const failed=queue.enqueue(snapshot(2));queue.enqueue(snapshot(3));
    assert.deepEqual(order,[1]);first.resolve();await until(()=>queue.list().at(-1).state==='completed');
    assert.deepEqual(order,[1,2,3]);assert.equal(queue.list()[1].state,'failed');
    await tick();assert.deepEqual(order,[1,2,3]);queue.retry(failed);await tick();assert.deepEqual(order,[1,2,3,2]);queue.dispose();
});

test('queued and running cancellation do not run removed work or leak the execution slot',async()=>{
    const order=[];const queue=createWorkQueue({execute:async(input,signal)=>{order.push(input.source.index);if(input.source.index===1)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
    const a=queue.enqueue(snapshot(1)),b=queue.enqueue(snapshot(2)),c=queue.enqueue(snapshot(3));
    queue.cancel(b);queue.cancel(a);await until(()=>queue.list().find(row=>row.id===c).state==='completed');
    assert.deepEqual(order,[1,3]);assert.equal(queue.list().find(row=>row.id===a).state,'cancelled');queue.dispose();
});

test('unknown accepted submissions require a new explicit approval, known task ids survive recovery',async()=>{
    let calls=0;const queue=createWorkQueue({execute:async()=>{calls++;throw Object.assign(Error('maybe accepted'),{comfySubmissionUnknown:true,comfyTask:'accepted-fixture'});}});
    const id=queue.enqueue(snapshot());await tick();
    assert.equal(queue.list()[0].comfyTask,'accepted-fixture');
    assert.throws(()=>queue.start(id),/是否受理尚不确定/);assert.equal(calls,1);
    queue.start(id,{allowUnknown:true});await tick();assert.equal(calls,2);queue.dispose();
});

test('persistence removes credentials, headers, pixels and callbacks and restores only held descriptions',async()=>{
    const saved=[],value={...snapshot(),connection:{...snapshot().connection,key:'generic-secret',api_key:'api-secret',headers:{Authorization:'Bearer another-secret'},
        imageData:'base64pixels',onRequest(){},pixels:new Blob(['pixels'])}};
    const queue=createWorkQueue({execute:async()=>assert.fail('held cannot execute'),persist:rows=>saved.push(rows)});
    queue.enqueue(value,{held:true,id:'portable-fixture'});await queue.whenPersisted();
    const result=saved.at(-1)[0];const serialized=JSON.stringify(result);
    assert.doesNotMatch(serialized,/secret|base64pixels|Authorization|pixels/);
    assert.equal(result.snapshot.source.key,value.source.key);
    const restored=createWorkQueue({execute:async()=>assert.fail('restore cannot auto-execute'),initial:[{...result,state:'running'}]});
    await tick();assert.equal(restored.list()[0].state,'held');assert.equal(restored.list()[0].restored,true);
    assert.equal(restored.list()[0].snapshot.connection.imageBase,'https://fixture.test');
    queue.dispose();restored.dispose();
});

test('completed tasks are omitted from persistence and view listener errors cannot stop the queue',async()=>{
    const queue=createWorkQueue({execute:async()=>{},onChange:()=>{throw Error('detached view');}});
    queue.enqueue(snapshot());await tick();assert.deepEqual(persistedWorkQueue(queue.list()),[]);
    const hostile=JSON.parse('{"__proto__":{"polluted":true},"source":{"key":"safe"},"apiKey":"remove"}');
    assert.deepEqual(portableWorkSnapshot(hostile),{source:{key:'safe'}});assert.equal({}.polluted,undefined);queue.dispose();
});

test('persistence failures stay visible without cancelling in-memory work',async()=>{
    const queue=createWorkQueue({execute:async()=>{},persist:async()=>{throw Error('quota');}});
    const id=queue.enqueue(snapshot(),{held:true});await queue.whenPersisted();
    assert.match(queue.state().persistenceError,/尚未保存/);assert.equal(queue.list()[0].state,'held');
    queue.start(id);await tick();assert.equal(queue.list()[0].state,'completed');queue.dispose();
    const cyclic={source:{key:'safe'}};cyclic.self=cyclic;
    assert.deepEqual(portableWorkSnapshot(cyclic),{source:{key:'safe'}});
});

test('partial batches checkpoint safely and restore without repeating completed images',async()=>{
    let saved=[],firstCalls=[];
    const queue=createWorkQueue({persist:rows=>{saved=structuredClone(rows);},execute:async(_input,_signal,task)=>{
        const start=task.checkpointData?.completed ?? 0;
        for(let index=start;index<3;index++) {
            firstCalls.push(index);
            if(index===1)throw Object.assign(Error('failed current image'),{comfyTask:'accepted-second'});
            await task.checkpoint({completed:index+1,imageKey:'do-not-persist',blob:new Blob(['pixels'])});
        }
    }});
    queue.enqueue(snapshot(),{id:'batch-fixture'});await until(()=>queue.list()[0].state==='failed');await queue.whenPersisted();
    assert.deepEqual(firstCalls,[0,1]);assert.deepEqual(saved[0].checkpointData,{completed:1});
    assert.equal(saved[0].comfyTask,'accepted-second');assert.equal(typeof queue.list()[0].checkpoint,'undefined');
    const finalCalls=[];const restored=createWorkQueue({initial:saved,persist:rows=>{saved=structuredClone(rows);},execute:async(_input,_signal,task)=>{
        assert.equal(task.comfyTask,'accepted-second');
        for(let index=task.checkpointData.completed;index<3;index++) {finalCalls.push(index);await task.checkpoint({completed:index+1});}
    }});
    await tick();assert.deepEqual(finalCalls,[]);assert.equal(restored.list()[0].state,'held');
    restored.start('batch-fixture');await until(()=>restored.list()[0].state==='completed');
    assert.deepEqual(finalCalls,[1,2]);assert.deepEqual(restored.list()[0].checkpointData,{completed:3});
    assert.equal(restored.list()[0].comfyTask,undefined);assert.equal(restored.list()[0].submissionUnknown,false);
    queue.dispose();restored.dispose();
});

test('a failed checkpoint write stops a batch before the next paid request',async()=>{
    let calls=0;const queue=createWorkQueue({persist:async()=>{throw Error('quota');},execute:async(_input,_signal,task)=>{
        calls++;await task.checkpoint({completed:1});calls++;
    }});
    queue.enqueue(snapshot());await until(()=>queue.list()[0].state==='failed');
    assert.equal(calls,1);assert.deepEqual(queue.list()[0].checkpointData,{completed:1});
    assert.match(queue.list()[0].error,/进度未能保存/);queue.dispose();
});

test('advancing a restored batch clears the completed remote id before a later item fails',async()=>{
    const queue=createWorkQueue({initial:[{id:'accepted-batch',snapshot:snapshot(),checkpointData:{completed:1},comfyTask:'accepted-second',submissionUnknown:true}],
        execute:async(_input,_signal,task)=>{
            assert.equal(task.comfyTask,'accepted-second');await task.checkpoint({completed:2});
            assert.equal(task.comfyTask,undefined);assert.deepEqual(task.checkpointData,{completed:2});throw Error('third item failed');
        }});
    queue.start('accepted-batch',{allowUnknown:true});await until(()=>queue.list()[0].state==='failed');
    assert.equal(queue.list()[0].comfyTask,undefined);assert.equal(queue.list()[0].submissionUnknown,false);
    assert.deepEqual(queue.list()[0].checkpointData,{completed:2});queue.dispose();
});

function automaticFixture({prepare=true,generate=false,onPrepare,onGenerate}={}) {
    let source={key:'chat-1-floor-0',index:0,text:'旧回复。'},scope='chat-1';
    const stored={automaticDrawing:{prepare,generate}},prepared=[],generated=[],errors=[];
    const ctx=()=>({chatId:scope,characterId:1});
    const controller=createAutomaticDrawing({host:globalThis,context:ctx,settings:()=>stored,sourceFor:()=>source,
        onPrepare:onPrepare ?? (async value=>{prepared.push(value);return {source:value};}),
        onGenerate:onGenerate ?? (async value=>generated.push(value)),onError:error=>errors.push(error),stableMs:8,pollMs:2});
    return {controller,stored,prepared,generated,errors,get source(){return source;},
        source(value){source=value;},scope(value){scope=value;}};
}

test('automatic drawing requires a trusted new reply and never runs when only opening or rendering history',async()=>{
    const f=automaticFixture();f.controller.observeComplete();await delay(15);assert.equal(f.prepared.length,0);
    f.controller.observeStart({type:'normal'});f.source({key:'chat-1-floor-1',index:1,text:'她走到窗边。'});f.controller.observeComplete();
    await until(()=>f.prepared.length===1);assert.equal(f.generated.length,0);
    f.controller.observeComplete();await delay(15);assert.equal(f.prepared.length,1);f.controller.dispose();
});

test('automatic preparation and generation are separate, default-off flags and quiet/dry run are respected',async()=>{
    for(const meta of [{type:'quiet'},{type:'impersonate'},{type:'normal',dryRun:true}]) {
        const f=automaticFixture({generate:true});f.controller.observeStart(meta);f.source({key:'new',text:'新正文。'});f.controller.observeComplete();
        await delay(15);assert.equal(f.prepared.length,0);assert.equal(f.generated.length,0);f.controller.dispose();
    }
    const off=automaticFixture({prepare:false,generate:true});off.controller.observeStart({type:'normal'});off.source({key:'new',text:'新正文。'});off.controller.observeComplete();
    await delay(15);assert.equal(off.prepared.length,0);off.controller.dispose();
    const on=automaticFixture({generate:true});on.controller.observeStart({type:'normal'});on.source({key:'new',text:'新正文。'});on.controller.observeComplete();
    await until(()=>on.generated.length===1);assert.equal(on.prepared.length,1);on.controller.dispose();
});

test('a first AI reply can auto-prepare, while manual swipe and chat changes invalidate pending work',async()=>{
    const first=automaticFixture();first.source(null);first.controller.observeStart({type:'normal'});first.source({key:'first',index:0,text:'首条 AI 正文。'});first.controller.observeComplete();
    await until(()=>first.prepared.length===1);first.controller.dispose();
    const swipe=automaticFixture();swipe.controller.observeStart({type:'swipe'});swipe.source({key:'new-swipe',text:'新回复。'});swipe.controller.observeComplete();
    swipe.source({key:'manual-other-swipe',text:'手动切换。'});await delay(20);assert.equal(swipe.prepared.length,0);swipe.controller.dispose();
    const changed=automaticFixture();changed.controller.observeStart({type:'normal'});changed.source({key:'new',text:'新回复。'});changed.controller.observeComplete();changed.scope('another-chat');
    await delay(20);assert.equal(changed.prepared.length,0);changed.controller.dispose();
});

test('disabling automation during preparation aborts it and prevents generated results',async()=>{
    let signal,release;const ready=new Promise(resolve=>{release=resolve;});
    const f=automaticFixture({generate:true,onPrepare:async(_source,next)=>{signal=next;await ready;return 'prepared';}});
    f.controller.observeStart({type:'normal'});f.source({key:'new',text:'新正文。'});f.controller.observeComplete();await until(()=>!!signal);
    f.stored.automaticDrawing={prepare:false,generate:false};f.controller.settingsChanged();release();await tick();
    assert.equal(signal.aborted,true);assert.equal(f.generated.length,0);assert.equal(f.errors.length,0);f.controller.dispose();
});

test('a quiet follow-up begun during preparation must finish before auto-generation, without replanning',async()=>{
    const ready=Promise.withResolvers();let planned=0;
    const f=automaticFixture({generate:true,onPrepare:async()=>{planned++;await ready.promise;return 'prepared-once';}});
    f.controller.observeStart({type:'normal'});f.source({key:'new',text:'新正文。'});f.controller.observeComplete();await until(()=>planned===1);
    f.controller.observeStart({type:'quiet'});ready.resolve();await delay(15);
    assert.equal(f.generated.length,0);assert.equal(planned,1);
    f.controller.observeComplete();await until(()=>f.generated.length===1);
    assert.equal(planned,1);assert.deepEqual(f.generated,['prepared-once']);f.controller.dispose();
});

test('a quiet follow-up changing the source discards the old prepared result instead of rebinding or replanning',async()=>{
    const ready=Promise.withResolvers();let planned=0,signal;
    const f=automaticFixture({generate:true,onPrepare:async(_source,next)=>{planned++;signal=next;await ready.promise;return 'old-source-plan';}});
    f.controller.observeStart({type:'normal'});f.source({key:'new',text:'原正文。'});f.controller.observeComplete();await until(()=>planned===1);
    f.controller.observeStart({type:'quiet'});f.source({key:'new',text:'被后续任务改过的正文。'});f.controller.observeComplete();
    ready.resolve();await delay(20);
    assert.equal(signal.aborted,true);assert.equal(f.generated.length,0);assert.equal(planned,1);assert.equal(f.errors.length,0);f.controller.dispose();
});

test('official generation lifecycle binding ignores render events and removes its handlers on dispose',async()=>{
    const handlers=new Map(),eventTypes={GENERATION_STARTED:'started',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',CHAT_CHANGED:'changed'};
    let text='旧正文。';const prepared=[];
    const events={on:(name,fn)=>handlers.set(name,fn),off:(name,fn)=>{if(handlers.get(name)===fn)handlers.delete(name);}};
    const controller=createAutomaticDrawing({context:()=>({chatId:'chat',characterId:1,eventTypes,eventSource:events}),settings:()=>({automaticDrawing:{prepare:true}}),
        sourceFor:()=>({key:'source',text}),onPrepare:async s=>prepared.push(s),stableMs:5,pollMs:2});
    assert.equal(controller.bind(),true);assert.equal(handlers.has('rendered'),false);
    handlers.get('started')('normal',{},false);text='正文已完成。';handlers.get('ended')();await until(()=>prepared.length===1);
    controller.dispose();assert.equal(handlers.size,0);
});

class Element {
    children=[];value='';checked=false;disabled=false;textContent='';dataset={};
    append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}
}
function queueViewFixture({confirm=true}={}) {
    const fields=new Map(),field=name=>{if(!fields.has(name))fields.set(name,new Element());return fields.get(name);};
    const errors=[],executed=[],stored={},captured=snapshot();
    const queue=createWorkQueue({execute:async value=>executed.push(value)});
    let changes=0,saves=0;
    const view=createWorkQueueView({host:{document:{createElement:()=>new Element()}},field,queue,capture:async()=>({snapshot:captured,label:'窗边'}),settings:()=>stored,
        saveSettings:()=>saves++,onAutomaticChange:()=>changes++,onError:error=>errors.push(error),confirm:async()=>confirm});view.bind();
    return {queue,view,field,errors,executed,stored,get changes(){return changes;},get saves(){return saves;}};
}
test('the actual queue view adds a held item, rejects duplicate scenes and submits only on click',async()=>{
    const f=queueViewFixture();await f.field('workAdd').onclick();assert.equal(f.executed.length,0);assert.equal(f.queue.list()[0].state,'held');
    await f.field('workAdd').onclick();assert.match(f.errors[0].message,/已经在待画清单/);assert.equal(f.queue.list().length,1);
    await f.field('workSubmit').onclick();await tick();assert.equal(f.executed.length,1);assert.equal(f.queue.list()[0].state,'completed');
    assert(f.field('workRows').children[0].children[0].textContent.includes('已完成'));f.view.dispose();f.queue.dispose();
});

test('the actual queue view exposes two dependent opt-in flags and persists changes',()=>{
    const f=queueViewFixture();assert.equal(f.field('workAutoPrepare').checked,false);assert.equal(f.field('workAutoGenerate').disabled,true);
    f.field('workAutoPrepare').checked=true;f.field('workAutoPrepare').onchange();assert.equal(f.field('workAutoGenerate').disabled,false);
    f.field('workAutoGenerate').checked=true;f.field('workAutoGenerate').onchange();assert.deepEqual(f.stored.automaticDrawing,{prepare:true,generate:true});
    f.field('workAutoPrepare').checked=false;f.field('workAutoPrepare').onchange();assert.deepEqual(f.stored.automaticDrawing,{prepare:false,generate:false});
    assert.equal(f.changes,3);assert.equal(f.saves,3);assert.doesNotMatch(workQueueMarkup(),/并发|value="4"/);f.view.dispose();f.queue.dispose();
});
