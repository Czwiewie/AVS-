import {exportWorkshopArchive,parseWorkshopArchive,importWorkshopArchive,WORKSHOP_BACKUP_LIMIT} from './workshop-transfer.js';

export function storageMarkup(){return `
  <details class="studio-card studio-stack">
    <summary>备份迁移与空间管理</summary>
    <p class="studio-note">只备份视觉工坊配置及画风原图，不包含角色档案、世界书或生成历史；NAI 氛围参考库请在其管理区另行导出。密钥不会导出，导入后自动出图保持关闭。</p>
    <div class="studio-row"><button type="button" data-field="storageExport" data-lock>导出完整工坊配置</button>
      <label class="studio-file">读取备份<input type="file" accept=".json,application/json" data-field="storageImport" data-lock></label></div>
    <div data-field="storageImportPreview" hidden class="studio-stack">
      <p data-field="storageImportSummary" class="studio-note"></p>
      <label>如何导入<select data-field="storageImportMode" data-lock><option value="merge">合并：保留本机同编号内容，加入新条目</option><option value="replace">替换：使用备份中的工坊设置</option></select></label>
      <button type="button" data-field="storageApply" data-lock>确认导入</button>
    </div>
    <p data-field="storageSummary" class="studio-note" role="status"></p>
    <button type="button" data-field="storageRefresh" data-lock>查看图库占用</button>
    <label>自动保留历史<select data-field="storageRetention" data-lock><option value="0">关闭自动清理</option><option value="1">保留最近 1 天</option><option value="3">保留最近 3 天</option><option value="7">保留最近 7 天</option><option value="30">保留最近 30 天</option></select></label>
    <label>清理范围<select data-field="storageCleanupKind" data-lock><option value="all">插图库和漫画库</option><option value="image">仅插图库</option><option value="comic">仅漫画库</option></select></label>
    <label>清理早于<input type="date" data-field="storageCleanupBefore" data-lock></label>
    <p class="studio-note">仅清理本版已管理的历史，保留收藏、已标记插入正文和参考原图。不会删除酒馆正文里的服务器图片；旧版本未知引用的历史保留。</p>
    <button type="button" data-field="storageCleanup" data-lock>预览并确认清理</button>
    <p data-field="storageStatus" class="studio-note" role="status"></p>
  </details>`;}

export function createStorageView({host,field,library,settings,save,replaceSettings,download,confirm,changed=()=>{},context=()=>({}),busy=()=>false}){
    let parsed,operating=false,disposed=false,version=0,timer,channel,lastSweep=0;
    const state=message=>{if(!disposed)field('storageStatus').textContent=message;};
    const format=bytes=>(bytes/1024/1024).toFixed(1)+' MiB';
    async function refresh(){
        const check=++version;
        try{
            const summary=await library.storageSummary();
            if(disposed||check!==version)return;
            const retained=Number(settings().storagePreferences?.retentionDays??0);
            field('storageRetention').value=String([1,3,7,30].includes(retained)?retained:0);
            field('storageSummary').textContent=summary.images+' 张插图 · '+summary.comics+' 部漫画 · 原图约 '+format(summary.bytes)+'（含参考图 '+format(summary.referenceBytes)+'）';
        }catch(error){state('无法读取图库占用：'+error.message);}
    }
    async function run(action){
        if(operating||busy()||disposed)return;
        operating=true;
        const locks=['storageExport','storageImport','storageApply','storageCleanup','storageRefresh','storageImportMode','storageRetention','storageCleanupKind','storageCleanupBefore'];
        for(const name of locks)field(name).disabled=true;
        try{await action();}catch(error){state(error.message);}finally{
            operating=false;
            if(!disposed)for(const name of locks)field(name).disabled=busy();
        }
    }
    function protectedAssets(){
        return (context().chat??[]).flatMap(message=>(message.extra?.avsInlineArt??[]).map(entry=>entry.asset)).filter(value=>typeof value==='string');
    }
    async function autoSweep(){
        const days=Number(settings().storagePreferences?.retentionDays??0);
        if(![1,3,7,30].includes(days)||Date.now()-lastSweep<3600000||operating||busy()||disposed)return;
        lastSweep=Date.now();
        await run(async()=>{
            const result=await library.cleanupHistory({before:Date.now()-days*86400000,protectedAssets:protectedAssets()});
            if(result.images||result.comics){changed({history:true});channel?.postMessage({type:'history-cleaned'});state('按保留期限清理了 '+result.images+' 张插图、'+result.comics+' 部漫画。');await refresh();}
        });
    }
    const visible=()=>{if(host.document.visibilityState!=='hidden')void autoSweep();};
    function bind(){
        const retained=Number(settings().storagePreferences?.retentionDays??0);
        field('storageRetention').value=String([1,3,7,30].includes(retained)?retained:0);
        field('storageRetention').onchange=()=>run(async()=>{
            const previous=settings().storagePreferences,days=Number(field('storageRetention').value);
            if(![0,1,3,7,30].includes(days))throw Error('保留期限无效。');
            if(days&&!await confirm('启用后会立即检查，并定期清理超过 '+days+' 天的已管理历史。收藏、已标记正文配图和参考原图保留。',{title:'启用自动清理',accept:'启用',danger:true})){
                field('storageRetention').value=String(previous?.retentionDays??0);return;
            }
            settings().storagePreferences={...previous,retentionDays:days};
            try{await save();}catch(error){settings().storagePreferences=previous;field('storageRetention').value=String(previous?.retentionDays??0);throw error;}
            state(days?'已启用历史保留期限。':'自动清理已关闭。');lastSweep=0;
            // run releases its UI lock before the scheduled sweep starts.
            if(days)setTimeout(()=>void autoSweep(),0);
        });
        if(host.BroadcastChannel){channel=new host.BroadcastChannel('avs-workshop-storage');channel.onmessage=event=>{if(event.data?.type==='history-cleaned'){changed({history:true});void refresh();}};}
        timer=host.setInterval?.(()=>void autoSweep(),3600000);
        host.document.addEventListener('visibilitychange',visible);
        queueMicrotask(()=>void autoSweep());
        field('storageExport').onclick=()=>run(async()=>{
            state('正在整理工坊配置与参考原图…');
            const blob=await exportWorkshopArchive(settings(),library);
            if(disposed)return;
            download(blob,'AVS-Visual-Workshop-Backup-'+new Date().toISOString().slice(0,10)+'.json');
            state('已生成工坊备份。密钥与生成历史不在其中。');
        });
        field('storageImport').onchange=event=>{
            const file=event.target.files?.[0];event.target.value='';
            if(!file)return;
            return run(async()=>{
                parsed=undefined;field('storageImportPreview').hidden=true;
                if(file.size>WORKSHOP_BACKUP_LIMIT)throw Error('备份超过 128 MiB。');
                const value=parseWorkshopArchive(await file.text());
                if(disposed)return;parsed=value;
                const s=value.summary;
                field('storageImportSummary').textContent='画师串 '+s.artists+' 条 · 参考画风 '+s.styles+' 份 · 配方 '+s.recipes+' 套 · 工作流 '+s.workflows+' 套 · 参考原图 '+s.images+' 张。'+value.warnings.join(' ');
                field('storageImportPreview').hidden=false;state('备份已读取，尚未修改本机配置。');
            });
        };
        field('storageApply').onclick=()=>run(async()=>{
            if(!parsed)throw Error('请先读取备份。');
            const archive=parsed,mode=field('storageImportMode').value;
            if(!await confirm(mode==='replace'?'使用这份备份替换工坊设置？现有生成图片和 V4.2.1 角色档案不变。':'合并这份工坊备份？同编号条目保留本机内容。',{title:'确认导入',accept:'导入',danger:mode==='replace'}))return;
            if(disposed||parsed!==archive)return;
            const previous=settings();
            await importWorkshopArchive({archive,current:previous,library,mode,
                uniqueId:()=>host.crypto?.randomUUID?.()??String(Date.now())+'-'+Math.random().toString(36).slice(2),
                commit:async next=>{try{replaceSettings(next);await save();}catch(error){replaceSettings(previous);throw error;}}});
            parsed=undefined;field('storageImportPreview').hidden=true;changed({settings:true});state('工坊配置已导入，自动出图保持关闭。请核对连接并填写本机密钥。');await refresh();
        });
        field('storageRefresh').onclick=()=>run(refresh);
        field('storageCleanup').onclick=()=>run(async()=>{
            const value=field('storageCleanupBefore').value,before=new Date(value+'T00:00:00').getTime(),kind=field('storageCleanupKind').value;
            if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(before))throw Error('请先选择清理日期。');
            const assets=protectedAssets(),types=kind==='all'?['image','comic']:[kind];
            const rows=(await Promise.all(types.map(type=>library.listMetadata(type)))).flat();
            const selected=rows.filter(row=>row.managed&&row.date>0&&row.date<before&&!row.favorite&&!row.inserted&&
                !assets.some(asset=>asset===row.kind+':'+row.id||asset.startsWith(row.kind+':'+row.id+':')));
            if(!selected.length){state('这个范围没有可清理的历史；收藏、正文配图和旧版未知引用的历史会保留。');return;}
            if(!await confirm('将清理 '+selected.length+' 条早于 '+value+' 的历史。收藏、已标记插入正文和参考原图会保留。',{title:'清理本机历史',accept:'清理',danger:true}))return;
            if(disposed)return;
            const result=await library.cleanupHistory({before,kind,protectedAssets:assets});
            changed({history:true});channel?.postMessage({type:'history-cleaned'});state('已清理 '+result.images+' 张插图、'+result.comics+' 部漫画，释放约 '+format(result.bytes)+'。');await refresh();
        });
    }
    return {bind,refresh,get busy(){return operating;},dispose(){disposed=true;++version;parsed=undefined;if(timer!=null)host.clearInterval?.(timer);host.document.removeEventListener('visibilitychange',visible);channel?.close();}};
}
