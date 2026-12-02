import {portableWorkSnapshot} from './work-queue.js';

const STATES={held:'待确认',queued:'排队中',running:'绘制中',completed:'已完成',failed:'失败',cancelled:'已取消'};

export function workQueueMarkup() {
    return `<details class="studio-card studio-stack" data-field="workQueueBox">
      <summary>待画清单与任务</summary>
      <p class="studio-note">先把不同楼层或片段加入清单，再一次提交。每项保留加入时的画风和参数。关闭窗口可继续运行；刷新后只恢复待确认记录，不自动补跑。</p>
      <div class="studio-row"><button type="button" data-field="workAdd">将当前画面加入清单</button>
        <button type="button" data-field="workSubmit">提交待画清单</button>
        <button type="button" data-field="workPause">暂停后续任务</button></div>
      <p class="studio-note" role="status" data-field="workStatus"></p>
      <div class="studio-stack" data-field="workRows"></div>
      <details class="studio-card studio-stack"><summary>自动准备与出图</summary>
        <label class="studio-check"><input type="checkbox" data-field="workAutoPrepare">回复完成后自动准备画面</label>
        <label class="studio-check"><input type="checkbox" data-field="workAutoGenerate">准备后自动生成图片</label>
        <p class="studio-note">默认关闭。只处理开启后新完成的 AI 回复，不补跑历史。开启自动生成会消耗生图额度；生成后仍需手动确认插入正文。</p>
      </details>
    </details>`;
}

export function createWorkQueueView({host,field,queue,capture,settings,saveSettings=()=>{},onAutomaticChange=()=>{},
    onError=()=>{},confirm=async()=>false}={}) {
    const {document}=host;
    let capturing=false,unsubscribed,disposed=false;
    const automatic=()=>settings().automaticDrawing ?? {prepare:false,generate:false};
    function render(view=queue.state()) {
        if (disposed) return;
        field('workStatus').textContent=`绘制中 ${view.running} · 排队 ${view.queued} · 待确认 ${view.held}`+
            (view.paused?' · 后续任务已暂停':'')+(view.persistenceError?' · '+view.persistenceError:'');
        field('workPause').textContent=view.paused?'继续后续任务':'暂停后续任务';
        field('workSubmit').disabled=capturing || !view.held;
        field('workAdd').disabled=capturing;
        field('workRows').replaceChildren(...view.rows.slice().reverse().map(row=>{
            const card=document.createElement('div'), title=document.createElement('strong'),description=document.createElement('p'),actions=document.createElement('div');
            card.className='studio-card studio-stack';actions.className='studio-row';
            title.textContent=row.label+' · '+(STATES[row.state] ?? row.state);
            description.className='studio-note';
            description.textContent=(row.restored?'刷新恢复的记录，请核对连接后再开始。 ':'')+(row.error || '');
            const button=(label,fn)=>{const node=document.createElement('button');node.type='button';node.textContent=label;
                node.onclick=async()=>{try{await fn();}catch(error){onError(error);}};actions.append(node);};
            if (['held','failed','cancelled'].includes(row.state)) button(row.comfyTask?'取回原任务':row.state==='held'?'开始':'重试',()=>start(row));
            if (['held','queued','running'].includes(row.state)) button(row.state==='running'?'取消等待':'取消',()=>queue.cancel(row.id));
            else button('移出清单',()=>queue.remove(row.id));
            card.append(title,description,actions);return card;
        }));
    }
    async function start(row) {
        let allowUnknown=false;
        if (row.submissionUnknown) {
            allowUnknown=await confirm('上次提交可能已经受理。请先检查服务端队列和历史；重新提交可能重复生成。仍要提交吗？',
                {title:'确认重新提交',accept:'重新提交'});
            if (!allowUnknown) return;
        }
        queue.start(row.id,{allowUnknown});
    }
    function refreshAutomatic() {
        const value=automatic();
        field('workAutoPrepare').checked=value.prepare===true;
        field('workAutoGenerate').checked=value.prepare===true && value.generate===true;
        field('workAutoGenerate').disabled=value.prepare!==true;
    }
    async function addCurrent() {
        if (capturing || disposed) return;
        capturing=true;render();
        try {
            const value=await capture();
            if (!value || disposed) return;
            const fingerprint=JSON.stringify(portableWorkSnapshot(value.snapshot));
            const duplicate=queue.list().some(row=>['held','queued','running'].includes(row.state) &&
                JSON.stringify(portableWorkSnapshot(row.snapshot))===fingerprint);
            if (duplicate) throw Error('这个画面已经在待画清单里。');
            queue.enqueue(value.snapshot,{label:value.label,held:true});
            field('workQueueBox').open=true;
        } catch(error) {onError(error);}
        finally {capturing=false;render();}
    }
    function bind() {
        field('workAdd').onclick=addCurrent;
        field('workSubmit').onclick=async()=>{
            try {for (const row of queue.list().filter(row=>row.state==='held')) await start(row);}
            catch(error) {onError(error);}
        };
        field('workPause').onclick=()=>queue.state().paused?queue.resume():queue.pause();
        field('workAutoPrepare').onchange=()=>{
            const prepare=field('workAutoPrepare').checked;
            settings().automaticDrawing={prepare,generate:prepare && field('workAutoGenerate').checked};
            saveSettings();refreshAutomatic();onAutomaticChange();
        };
        field('workAutoGenerate').onchange=()=>{
            settings().automaticDrawing={prepare:field('workAutoPrepare').checked,generate:field('workAutoPrepare').checked && field('workAutoGenerate').checked};
            saveSettings();refreshAutomatic();onAutomaticChange();
        };
        refreshAutomatic();unsubscribed=queue.subscribe(render);
    }
    return {bind,render,refresh:()=>{refreshAutomatic();render();},addCurrent,
        add(snapshot,label) {const id=queue.enqueue(snapshot,{label,held:true});field('workQueueBox').open=true;return id;},
        dispose(){disposed=true;unsubscribed?.();}};
}
