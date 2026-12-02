import {applyComfyProfile,captureCurrentComfyProfile,clearCurrentComfyProfile,migrateComfyProfiles,removeComfyProfile,saveComfyProfile} from './comfy-profiles.js';
import {buildComfySimpleWorkflow,loadComfySimpleCatalog} from './comfy-templates.js';

export function comfyProfilesMarkup() {
    return `<details class="studio-card studio-stack">
      <summary>工作流库与简易出图</summary>
      <label>已保存的工作流<select data-field="comfyProfileChoice" data-lock></select></label>
      <label>工作流名称<input data-field="comfyProfileName" maxlength="100" placeholder="例如 · SDXL 角色海报" data-lock></label>
      <div class="studio-row">
        <button type="button" data-field="comfyProfileSave" data-lock>保存当前工作流</button>
        <button type="button" data-field="comfyProfileCopy" data-lock>另存为新工作流</button>
        <button type="button" data-field="comfyProfileDelete" data-lock>删除这套</button>
      </div>
      <p class="studio-note">每套独立保存提示词入口、种子入口、标签或自然语言模式，以及工作流内的模型和画幅。切换不会改写历史图片。</p>
      <details class="studio-stack">
        <summary>简易模式 · Checkpoint / SDXL</summary>
        <p class="studio-note">连接已经运行的 ComfyUI，选择服务器已有的 SD1.5 / SDXL 系 Checkpoint 模型。FLUX、视频或其它架构请使用专家工作流。这里不会下载或安装模型。</p>
        <button type="button" data-field="comfySimpleLoad" data-lock>读取服务器模型</button>
        <p class="studio-note" data-field="comfySimpleStatus" role="status"></p>
        <label>基础模型<select data-field="comfySimpleModel" data-lock></select></label>
        <label>LoRA（可选）<select data-field="comfySimpleLora" data-lock></select></label>
        <div class="studio-grid">
          <label>LoRA 强度<input type="number" data-field="comfySimpleLoraStrength" value="0.8" min="-2" max="2" step="0.05" data-lock></label>
          <label>步数<input type="number" data-field="comfySimpleSteps" value="28" min="1" max="100" data-lock></label>
          <label>CFG<input type="number" data-field="comfySimpleCfg" value="5" min="0" max="30" step="0.1" data-lock></label>
          <label>采样器<select data-field="comfySimpleSampler" data-lock></select></label>
          <label>调度器<select data-field="comfySimpleScheduler" data-lock></select></label>
          <label>宽度<input type="number" data-field="comfySimpleWidth" value="832" min="64" max="2048" step="64" data-lock></label>
          <label>高度<input type="number" data-field="comfySimpleHeight" value="1216" min="64" max="2048" step="64" data-lock></label>
        </div>
        <button type="button" data-field="comfySimpleCreate" data-lock>创建并使用简易工作流</button>
        <p class="studio-note">这一步只创建客户端工作流，不提交生图任务。首次出图仍由“检查连接与工作流”和实际服务端执行验证。</p>
      </details>
    </details>`;
}

export function createComfyProfilesView({host,field,settings,save,onApply,connection,run,status,uniqueId,confirm}) {
    const Option=host.Option;
    let disposed=false,catalog,loadedConnection='',shownSettings,shownProfile,lastRenderedName='',nameDirty=false;
    const text=name=>String(field(name).value ?? '').trim();
    const currentConnection=()=>{
        const value=connection();
        return {base:value.base ?? value.comfyBase ?? '',key:value.key ?? value.comfyKey ?? ''};
    };
    const connectionKey=value=>JSON.stringify([value.base,value.key]);
    function options(name,rows,value,empty) {
        const select=field(name),items=empty?[new Option(empty,'')]:[];
        select.replaceChildren(...items,...rows.map(row=>new Option(row.slice(0,100),row)));
        select.value=rows.includes(value)?value:empty?'':rows[0] ?? '';
    }
    function refresh() {
        if (disposed) return;
        const stored=settings();
        if (migrateComfyProfiles(stored,uniqueId)) save();
        const active=stored.comfyProfiles.find(row=>row.id===stored.activeComfyProfile);
        const select=field('comfyProfileChoice');
        select.replaceChildren(new Option('请选择工作流',''),...stored.comfyProfiles.map(row=>new Option(row.name,row.id)));
        select.value=active?.id ?? '';
        const name=field('comfyProfileName'),profileId=active?.id ?? '';
        const switched=shownSettings!==stored || shownProfile!==profileId;
        if (!switched && name.value!==lastRenderedName) nameDirty=true;
        if (switched || !nameDirty) {
            name.value=active?.name ?? stored.comfyWorkflow?.name ?? '';
            nameDirty=false;
        }
        lastRenderedName=name.value;
        shownSettings=stored;shownProfile=profileId;
        field('comfyProfileDelete').disabled=!active;
        const ready=catalog && loadedConnection===connectionKey(currentConnection());
        field('comfySimpleCreate').disabled=!ready;
        if (!ready && catalog) field('comfySimpleStatus').textContent='连接已变化，请重新读取模型清单。';
        if (active?.simple) for (const [name,key] of [['Model','model'],['Lora','lora'],['LoraStrength','loraStrength'],['Steps','steps'],['Cfg','cfg'],['Sampler','sampler'],['Scheduler','scheduler'],['Width','width'],['Height','height']]) {
            if (active.simple[key]!=null) field('comfySimple'+name).value=String(active.simple[key]);
        }
    }
    function applied(value) {
        save();
        onApply?.(value);
        refresh();
    }
    function captureCurrent() {
        if (disposed) return;
        const entry=captureCurrentComfyProfile(settings(),uniqueId);
        if (entry) {save();refresh();}
        return entry;
    }
    function clearCurrent() {
        if (disposed) return;
        applied(clearCurrentComfyProfile(settings()));
    }
    const local=action=>async()=>{
        if (disposed) return;
        try {return await action();} catch(error) {status(error.message,'warning');}
    };
    function bind() {
        field('comfyProfileName').oninput=()=>{nameDirty=true;};
        field('comfyProfileChoice').onchange=local(()=>{
            const id=text('comfyProfileChoice');
            if (!id) {refresh();return;}
            applied(applyComfyProfile(settings(),id));
            status('已切换工作流。尺寸、模型及模式随工作流使用。');
        });
        for (const [name,copy] of [['comfyProfileSave',false],['comfyProfileCopy',true]]) field(name).onclick=local(()=>{
            const stored=settings(),active=stored.comfyProfiles?.find(row=>row.id===stored.activeComfyProfile);
            saveComfyProfile(stored,{...active,id:copy?undefined:active?.id,name:text('comfyProfileName'),
                workflow:stored.comfyWorkflow,promptMode:stored.comfyPromptMode},uniqueId);
            applied({workflow:stored.comfyWorkflow,promptMode:stored.comfyPromptMode});
            status(copy?'已另存并使用新工作流。':'已保存当前工作流。');
        });
        field('comfyProfileDelete').onclick=local(async()=>{
            const stored=settings(),id=stored.activeComfyProfile,entry=stored.comfyProfiles.find(row=>row.id===id);
            if (!entry || !await confirm('删除工作流「'+entry.name+'」？历史图片和服务器文件保留。',{title:'删除工作流',accept:'删除',danger:true})) return;
            if (disposed || settings()!==stored || stored.activeComfyProfile!==id) return;
            applied(removeComfyProfile(stored,id));
            status('已删除这套工作流。');
        });
        field('comfySimpleLoad').onclick=()=>run(async signal=>{
            const value=currentConnection(),key=connectionKey(value);
            field('comfySimpleStatus').textContent='正在读取服务器模型…';
            try {
                const result=await loadComfySimpleCatalog(value.base,value.key,signal,host.fetch?.bind(host) ?? globalThis.fetch);
                signal.throwIfAborted();
                if (disposed || key!==connectionKey(currentConnection())) return;
                catalog=result;loadedConnection=key;
                options('comfySimpleModel',catalog.checkpoints,text('comfySimpleModel'));
                options('comfySimpleLora',catalog.loras,text('comfySimpleLora'),'不使用 LoRA');
                options('comfySimpleSampler',catalog.samplers,catalog.samplers.includes('euler')?'euler':catalog.samplers[0]);
                options('comfySimpleScheduler',catalog.schedulers,catalog.schedulers.includes('normal')?'normal':catalog.schedulers[0]);
                field('comfySimpleStatus').textContent='已读取 '+catalog.checkpoints.length+' 个模型、'+catalog.loras.length+' 个 LoRA。请自行选择与模型架构匹配的文件。';
                refresh();
            } catch(error) {
                if (!disposed && key===connectionKey(currentConnection())) {
                    catalog=undefined;loadedConnection='';field('comfySimpleCreate').disabled=true;
                    field('comfySimpleStatus').textContent=signal.aborted?'已取消读取。':'读取失败 · '+error.message;
                }
                throw error;
            }
        });
        field('comfySimpleCreate').onclick=local(()=>{
            if (!catalog || loadedConnection!==connectionKey(currentConnection())) throw Error('请先读取当前服务器的模型清单。');
            const value=Object.fromEntries([['Model','model'],['Lora','lora'],['LoraStrength','loraStrength'],['Steps','steps'],['Cfg','cfg'],['Sampler','sampler'],['Scheduler','scheduler'],['Width','width'],['Height','height']]
                .map(([name,key])=>[key,text('comfySimple'+name)]));
            const name=text('comfyProfileName') || '简易 Checkpoint 工作流';
            const result=buildComfySimpleWorkflow(value,catalog,name);
            const stored=settings();
            saveComfyProfile(stored,{name,...result,kind:'simple',promptMode:stored.comfyPromptMode},uniqueId);
            applied({workflow:stored.comfyWorkflow,promptMode:stored.comfyPromptMode});
            status('简易工作流已创建并保存。尚未提交生图任务。');
        });
        refresh();
    }
    return {bind,refresh,captureCurrent,clearCurrent,dispose(){disposed=true;catalog=undefined;}};
}
