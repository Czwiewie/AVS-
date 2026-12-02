import {archiveScope} from './identity.js';
import {sourceAt} from './scene.js';

const ALLOWED_GENERATIONS=new Set(['normal','swipe','continue','regenerate']);
const stamp=source=>source ? JSON.stringify([source.key,source.text]) : '';

/** Trusted generation lifecycle only; message rendering never initiates a paid request. */
export function createAutomaticDrawing({host=globalThis,context,settings,onPrepare,onGenerate=()=>{},onError=()=>{},
    sourceFor=ctx=>sourceAt(ctx),isBusy=()=>false,stableMs=3000,pollMs=250}={}) {
    let pending,controller,timer,disposed=false,active=0,wrapper=false,binding=[],serial=0;
    const completed=new Set();
    const setTimer=host.setTimeout?.bind(host) ?? setTimeout,clearTimer=host.clearTimeout?.bind(host) ?? clearTimeout;
    const options=()=>settings()?.automaticDrawing ?? settings() ?? {};
    const enabled=()=>options().prepare===true;
    const current=()=>{
        try {const ctx=context();let source=null;try{source=sourceFor(ctx);}catch{/* A first AI reply has no prior source. */}
            return {scope:archiveScope(ctx),source};} catch{return null;}
    };
    function cancelWork() {
        clearTimer(timer);timer=undefined;controller?.abort();controller=undefined;pending=undefined;
    }
    function reset() {serial++;cancelWork();active=0;wrapper=false;}
    function valid(target) {
        const now=current();
        return !disposed && enabled() && pending===target && now?.source && now.scope===target.scope && stamp(now.source)===target.stamp;
    }
    async function waitForIdle(target,signal) {
        while (valid(target) && (active || wrapper || isBusy())) {
            await new Promise((resolve,reject)=>{
                const stop=()=>{clearTimer(wait);signal.removeEventListener('abort',stop);reject(signal.reason ?? Error('自动画面已取消。'));};
                const wait=setTimer(()=>{signal.removeEventListener('abort',stop);resolve();},pollMs);
                if (signal.aborted) stop();
                else signal.addEventListener('abort',stop,{once:true});
            });
        }
        signal.throwIfAborted();
        return valid(target);
    }
    async function prepare(target) {
        if (!valid(target) || completed.has(target.stamp)) return;
        completed.add(target.stamp);
        while (completed.size>150) completed.delete(completed.values().next().value);
        const local=new AbortController();controller=local;
        try {
            const result=await onPrepare(structuredClone(target.source),local.signal);
            local.signal.throwIfAborted();
            if (!await waitForIdle(target,local.signal)) return;
            if (options().generate===true) await onGenerate(result,structuredClone(target.source),local.signal);
        } catch(error) {
            if (!local.signal.aborted && !disposed) onError(error);
        } finally {
            if (controller===local) controller=undefined;
            if (pending===target) pending=undefined;
        }
    }
    function poll(target) {
        timer=undefined;
        if (!target || disposed || pending!==target || !enabled()) return;
        const now=current();
        if (!now || now.scope!==target.scope) {cancelWork();return;}
        if (!now.source || target.source && now.source.key!==target.source.key) {cancelWork();return;}
        if (active || wrapper || isBusy()) {timer=setTimer(()=>poll(target),pollMs);return;}
        const nextStamp=stamp(now.source), time=Date.now();
        if (nextStamp!==target.stamp) {target.source=structuredClone(now.source);target.stamp=nextStamp;target.changedAt=time;}
        if (target.stamp===target.before || completed.has(target.stamp)) {pending=undefined;return;}
        if (time-target.changedAt>=stableMs) {void prepare(target);return;}
        timer=setTimer(()=>poll(target),Math.min(pollMs,Math.max(1,stableMs-(time-target.changedAt))));
    }
    function schedule() {
        if (!pending || disposed || timer!==undefined || active || wrapper || !enabled()) return;
        const target=pending;
        timer=setTimer(()=>poll(target),pollMs);
    }
    function observeStart(meta={}) {
        if (disposed || meta.dryRun || meta.dry_run) return;
        active++;
        const type=String(meta.type || 'normal').toLowerCase();
        if (!enabled() || !ALLOWED_GENERATIONS.has(type) || meta.quiet || meta.impersonate) return;
        cancelWork();
        const now=current();if (!now?.scope) return;
        pending={id:++serial,scope:now.scope,before:stamp(now.source),source:structuredClone(now.source),stamp:stamp(now.source),changedAt:Date.now()};
    }
    function observeComplete() {
        active=Math.max(0,active-1);
        if (!pending || !enabled()) return;
        const now=current();
        if (!now?.source || now.scope!==pending.scope) {cancelWork();return;}
        if (controller) {
            // A quiet/helper generation may finish while the plan is in flight.
            // Keep the prepared source frozen; never rebind its result to new text.
            if (stamp(now.source)!==pending.stamp) cancelWork();
            return;
        }
        pending.source=structuredClone(now.source);pending.stamp=stamp(now.source);pending.changedAt=Date.now();
        schedule();
    }
    function bind() {
        if (binding.length || disposed) return true;
        const ctx=context(),events=ctx.eventTypes,eventSource=ctx.eventSource;
        if (!events?.GENERATION_STARTED || !events?.GENERATION_ENDED || !eventSource?.on) {
            if (enabled()) onError(Error('当前宿主没有可信的回复完成事件，自动配图未启用；仍可手动出图。'));
            return false;
        }
        const listen=(name,listener)=>{
            const event=events[name];if (!event)return;
            eventSource.on(event,listener);binding.push(()=> (eventSource.off ?? eventSource.removeListener)?.call(eventSource,event,listener));
        };
        listen('GENERATION_STARTED',(type,params={},dryRun=false)=>observeStart({type,quiet:params?.quiet,dryRun}));
        listen('GENERATION_ENDED',observeComplete);
        for(const name of ['GENERATION_STOPPED','CHAT_CHANGED','MESSAGE_EDITED','MESSAGE_DELETED']) listen(name,reset);
        listen('MESSAGE_SWIPED',()=>{if (!active && pending && current()?.source?.key!==pending.source?.key) reset();});
        listen('GROUP_WRAPPER_STARTED',()=>{wrapper=true;});
        listen('GROUP_WRAPPER_FINISHED',()=>{wrapper=false;schedule();});
        return true;
    }
    return {bind,observeStart,observeComplete,reset,settingsChanged:reset,
        dispose(){disposed=true;reset();for(const remove of binding.splice(0))remove();}};
}
