const ACTIVE_STATES = new Set(['queued','running']);
const TERMINAL_STATES = new Set(['completed','failed','cancelled']);
const MAX_TASKS = 80;

function clone(value,seen=new Map()) {
    if (typeof value==='function' || typeof value==='symbol') return undefined;
    if (!value || typeof value!=='object') return value;
    if (seen.has(value)) return seen.get(value);
    if (Array.isArray(value)) {const out=[];seen.set(value,out);for(const item of value)out.push(clone(item,seen));return out;}
    if (Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null) return structuredClone(value);
    const out={};seen.set(value,out);
    for (const [key,item] of Object.entries(value)) {
        if (['__proto__','prototype','constructor'].includes(key)) continue;
        const next=clone(item,seen);if(next!==undefined)out[key]=next;
    }
    return out;
}

/** Persist task descriptions only. Live credentials, pixels and callbacks stay in memory. */
export function portableWorkSnapshot(value,path=[],ancestors=new Set()) {
    if (value===null || ['string','boolean','number'].includes(typeof value)) return value;
    if (typeof value!=='object') return undefined;
    if (ancestors.has(value)) return undefined;
    if (Array.isArray(value)) {
        ancestors.add(value);
        const out=value.map((entry,index)=>portableWorkSnapshot(entry,[...path,String(index)],ancestors)).filter(entry=>entry!==undefined);
        ancestors.delete(value);return out;
    }
    if (Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null) return undefined;
    const clean={};
    ancestors.add(value);
    for (const [key,item] of Object.entries(value)) {
        const sourceKey=key==='key' && path.at(-1)==='source';
        if (!sourceKey && /(?:key$|token|secret|authorization|password|cookie|headers|imageData|naiData|preparedNai|preparedVibes|vibeSnapshot)/i.test(key)) continue;
        if (['__proto__','prototype','constructor'].includes(key)) continue;
        const saved=portableWorkSnapshot(item,[...path,key],ancestors);
        if (saved!==undefined) clean[key]=saved;
    }
    ancestors.delete(value);return clean;
}

export function persistedWorkQueue(rows) {
    return rows.filter(row=>row.state!=='completed' && (row.state!=='cancelled' || row.comfyTask || row.submissionUnknown)).slice(-MAX_TASKS).map(row=>({
        id:row.id,label:row.label,createdAt:row.createdAt,state:'held',snapshot:portableWorkSnapshot(row.snapshot),
        error:row.error || '',restored:true,comfyTask:row.comfyTask,submissionUnknown:!!row.submissionUnknown,
        checkpointData:portableWorkSnapshot(row.checkpointData)
    }));
}

export function createWorkQueue({execute,onChange=()=>{},persist=()=>{},initial=[],concurrency=1,uniqueId,now=()=>Date.now()}={}) {
    if (typeof execute!=='function') throw Error('任务队列缺少执行器。');
    const id=uniqueId ?? (()=>globalThis.crypto?.randomUUID?.() ?? 'work-'+now()+'-'+Math.random().toString(36).slice(2));
    const tasks=[],listeners=new Set([onChange]);
    let paused=false,disposed=false,pumping=false,limit=1,persisting=Promise.resolve(),persistenceError='';
    const copy=row=>({id:row.id,label:row.label,state:row.state,snapshot:clone(row.snapshot),createdAt:row.createdAt,
        startedAt:row.startedAt,finishedAt:row.finishedAt,error:row.error,restored:!!row.restored,
        comfyTask:row.comfyTask,submissionUnknown:!!row.submissionUnknown,checkpointData:clone(row.checkpointData)});
    const list=()=>tasks.map(copy);
    const state=()=>({paused,limit,persistenceError,running:tasks.filter(row=>row.state==='running').length,
        queued:tasks.filter(row=>row.state==='queued').length,held:tasks.filter(row=>row.state==='held').length,rows:list()});
    function emit() {
        const view=state();
        for (const listener of listeners) { try {listener(view);} catch {/* A detached view cannot stop generation. */} }
        const stored=persistedWorkQueue(tasks);
        persisting=persisting.catch(()=>{}).then(async()=>{await persist(stored);persistenceError='';}).catch(()=>{
            persistenceError='待画清单尚未保存到本机，请保持当前页面并检查存储空间。';
            for (const listener of listeners) {try {listener(state());}catch{/* Keep live work usable. */}}
        });
    }
    function find(taskId) { const task=tasks.find(row=>row.id===taskId); if (!task) throw Error('找不到这项绘图任务。');return task; }
    function safeError(error,task) {
        // Do not persist service responses that might echo a request or credentials.
        let message=String(error?.message ?? error ?? '绘图失败。');
        for (const [key,value] of Object.entries(task?.snapshot?.connection ?? {})) {
            if (/(?:key|token|secret|password)$/i.test(key) && typeof value==='string' && value) message=message.split(value).join('[已隐藏]');
        }
        return message.replace(/(?:Bearer\s+|sk-)[A-Za-z0-9._-]+/gi,'[已隐藏]').slice(0,500);
    }
    async function run(task) {
        task.state='running';task.startedAt=now();task.controller=new AbortController();emit();
        try {
            const execution={...copy(task),checkpoint(value) {
                if (task.state!=='running') throw Error('任务已停止，无法记录新的进度。');
                const previous=task.checkpointData?.completed ?? 0;
                task.checkpointData=portableWorkSnapshot(value);
                execution.checkpointData=clone(task.checkpointData);
                if (Number.isInteger(task.checkpointData?.completed) && task.checkpointData.completed>previous) {
                    task.comfyTask=undefined;task.submissionUnknown=false;
                    execution.comfyTask=undefined;execution.submissionUnknown=false;
                }
                emit();
                return persisting.then(()=>{
                    if (persistenceError) throw Error('任务进度未能保存，请保持当前页面并检查存储空间后再继续。');
                });
            }};
            await execute(clone(task.snapshot),task.controller.signal,execution);
            if (task.controller.signal.aborted) task.state='cancelled';
            else {task.state='completed';task.error='';task.comfyTask=undefined;task.submissionUnknown=false;}
        } catch(error) {
            task.state=task.controller.signal.aborted?'cancelled':'failed';
            task.error=safeError(error,task);
            task.comfyTask=typeof error?.comfyTask==='string'?error.comfyTask:task.comfyTask;
            task.submissionUnknown=!!error?.comfySubmissionUnknown;
        } finally {
            task.finishedAt=now();delete task.controller;emit();pump();
        }
    }
    function pump() {
        if (disposed || paused || pumping) return;
        pumping=true;
        try {
            let slots=limit-tasks.filter(row=>row.state==='running').length;
            for (const task of tasks) {
                if (slots<=0) break;
                if (task.state!=='queued') continue;
                slots--;void run(task);
            }
        } finally {pumping=false;}
    }
    function trim() {
        while (tasks.length>=MAX_TASKS) {
            const index=tasks.findIndex(row=>TERMINAL_STATES.has(row.state));
            if (index<0) throw Error('待画任务过多，请完成或移除一些任务后再加入。');
            tasks.splice(index,1);
        }
    }
    function enqueue(snapshot,{label='绘图任务',id:taskId,held=false}={}) {
        if (disposed) throw Error('绘图队列已关闭。');
        trim();
        const task={id:taskId || id(),label:String(label).slice(0,160),snapshot:clone(snapshot),state:held?'held':'queued',createdAt:now(),error:''};
        if (tasks.some(row=>row.id===task.id)) throw Error('此绘图任务已经在清单里。');
        tasks.push(task);emit();pump();return task.id;
    }
    function start(taskId,{allowUnknown=false}={}) {
        const task=find(taskId);
        if (ACTIVE_STATES.has(task.state) || task.state==='completed') return false;
        if (task.submissionUnknown && !allowUnknown) throw Error('上次任务是否受理尚不确定，请先检查服务端队列；确认后才能重新提交。');
        task.state='queued';task.error='';emit();pump();return true;
    }
    function cancel(taskId) {
        const task=find(taskId);
        if (!ACTIVE_STATES.has(task.state) && task.state!=='held') return false;
        if (task.controller) task.controller.abort();
        else {task.state='cancelled';task.finishedAt=now();emit();}
        return true;
    }
    function remove(taskId) {
        const index=tasks.findIndex(row=>row.id===taskId);
        if (index<0) return false;
        if (ACTIVE_STATES.has(tasks[index].state)) throw Error('请先取消该任务，等待停止后再移除。');
        tasks.splice(index,1);emit();return true;
    }
    function setConcurrency(value) {
        const number=Number(value);
        limit=Number.isFinite(number)?Math.min(4,Math.max(1,Math.floor(number))):1;
        emit();pump();
    }
    for (const row of Array.isArray(initial)?initial:[]) {
        if (tasks.length>=MAX_TASKS || !row || typeof row.id!=='string' || !row.snapshot || tasks.some(task=>task.id===row.id)) continue;
        tasks.push({id:row.id,label:String(row.label || '恢复的绘图任务').slice(0,160),snapshot:portableWorkSnapshot(row.snapshot),
            state:'held',createdAt:Number(row.createdAt)||now(),restored:true,error:String(row.error || '').slice(0,500),
            comfyTask:typeof row.comfyTask==='string'?row.comfyTask:undefined,submissionUnknown:!!row.submissionUnknown,
            checkpointData:portableWorkSnapshot(row.checkpointData)});
    }
    setConcurrency(concurrency);
    return {enqueue,start,retry:start,cancel,remove,list,state,setConcurrency,
        startHeld(options) {for (const task of tasks.filter(row=>row.state==='held')) start(task.id,options);},
        pause(){paused=true;emit();},resume(){paused=false;emit();pump();},
        subscribe(listener){listeners.add(listener);listener(state());return()=>listeners.delete(listener);},
        whenPersisted:()=>persisting,
        dispose(){disposed=true;for(const task of tasks)task.controller?.abort();listeners.clear();}};
}
