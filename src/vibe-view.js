import {NAI_VIBE_LIMIT,naiVibeSupport,naiVibeFromImage,importNaiVibes,exportNaiVibes,prepareNaiVibes,naiVibeEncodingReady,prepareNaiVibeImage,clearPendingNaiVibeEncodings} from './nai-vibe.js';

export function vibeMarkup() {
    return `<details class="studio-card studio-stack" data-field="vibePanel">
      <summary>NAI 氛围参考文件库</summary>
      <p class="studio-note" data-field="vibeSupport" role="status"></p>
      <label class="studio-check"><input type="checkbox" data-field="vibeEnabled" data-lock>启用已选氛围参考</label>
      <p class="studio-note">使用支持的 NAI 4.5 Full 线路。首次编码可能额外消耗 Anlas，准备后复用缓存；这是额外的画风混合层：默认画风或只用文字的参考画风会与它一起生效；画师串模式不叠加，原图精确参考不能与它同时使用。参考强度不等于画风相似度。</p>
      <label class="studio-file">添加图片或导入 NAI 参考文件<input type="file" multiple accept="image/png,image/jpeg,image/webp,.naiv4vibe,.naiv4vibebundle,.json" data-field="vibeImport" data-lock></label>
      <label class="studio-check"><input type="checkbox" data-field="vibeNormalize" data-lock checked>参考强度合计较高时归一化</label>
      <div class="studio-stack" data-field="vibeRows"></div>
      <div class="studio-row"><button type="button" data-field="vibePrepare" data-lock>准备所选参考</button>
        <button type="button" data-field="vibeExport" data-lock>导出全部参考合集</button></div>
      <p class="studio-note" data-field="vibeStatus" role="status"></p>
    </details>`;
}

export function createVibeView({host,field,store,connection,run,busy=()=>false,confirm=async()=>false,status=()=>{},download,referenceGuard=()=>{},onChange=()=>{}}) {
    let state={enabled:false,normalize:true,items:[]},version=0,disposed=false;
    const urls=[];
    const message=text=>{field('vibeStatus').textContent=text;};
    const release=()=>{for(const url of urls.splice(0))host.URL.revokeObjectURL(url);};
    function describe(value=connection()) {
        const unsupported=!naiVibeSupport(value),artist=!!value.artistString;
        let conflict='';
        if(!unsupported && !artist && state.items.some(item=>item.enabled))try{referenceGuard(value);}catch(error){conflict=error.message;}
        field('vibeSupport').textContent=artist?'本轮使用画师串，氛围参考不会叠加。':unsupported?
            '当前线路未支持这类氛围编码。本轮不会发送；切回 NAI 4.5 Full 后可继续使用。':conflict ||
            '当前线路支持 NAI 4.5 Full 氛围编码。';
        field('vibePrepare').disabled=busy() || artist || unsupported || !!conflict || !state.items.some(item=>item.enabled);
        field('vibeExport').disabled=busy() || !state.items.length;
        return !unsupported && !artist && !conflict;
    }
    async function update(item,patch) {
        if(busy())return;
        const next={...item,...patch};
        if(!Number.isFinite(next.strength)||next.strength<0.01||next.strength>1||!Number.isFinite(next.informationExtracted)||next.informationExtracted<0.01||next.informationExtracted>1)throw Error('参考强度和信息提取度须为 0.01～1。');
        await store.put(next);await refresh();
    }
    const action=fn=>async()=>{try{await fn();}catch(error){message(error.message);status(error.message,'warning');}};
    function summary() {
        if(disposed || !state.enabled)return null;
        const selected=state.items.filter(item=>item.enabled);
        return selected.length?{count:selected.length,names:selected.map(item=>String(item.name ?? '未命名参考'))}:null;
    }
    async function refresh() {
        const token=++version,next=await store.load();
        if(disposed||token!==version)return;
        state=next;release();
        field('vibeEnabled').checked=state.enabled;field('vibeNormalize').checked=state.normalize;
        const rows=state.items.map(item=>{
            const row=host.document.createElement('fieldset');row.className='studio-card studio-stack';
            const label=host.document.createElement('label'),check=host.document.createElement('input');
            label.className='studio-check';check.type='checkbox';check.checked=item.enabled;check.dataset.lock='';check.disabled=busy();
            label.append(check,host.document.createTextNode(item.name));row.append(label);
            check.onchange=action(()=>update(item,{enabled:check.checked}));
            if(item.image){const image=host.document.createElement('img');image.alt=item.name;image.style.maxHeight='120px';image.style.objectFit='contain';const url=host.URL.createObjectURL(item.image);urls.push(url);image.src=url;row.append(image);}
            for(const [key,title]of[['strength','参考强度'],['informationExtracted','信息提取度']]) {
                const wrap=host.document.createElement('label'),input=host.document.createElement('input');wrap.textContent=title;
                input.type='number';input.min='0.01';input.max='1';input.step='0.01';input.value=String(item[key]);input.dataset.lock='';input.disabled=busy();
                input.onchange=action(()=>update(item,{[key]:Number(input.value)}));wrap.append(input);row.append(wrap);
            }
            const info=host.document.createElement('p');info.className='studio-note';
            info.textContent=naiVibeEncodingReady(item)?'当前提取度已有 NAI 4.5 Full 编码。':'当前提取度需要准备或修复编码；只改强度不会重新编码。';row.append(info);
            const button=host.document.createElement('button');button.type='button';button.textContent='删除参考';button.dataset.lock='';button.disabled=busy();
            button.onclick=action(async()=>{if(await confirm('删除氛围参考「'+item.name+'」？',{title:'删除参考',accept:'删除',danger:true})){await store.remove(item.id);if(!state.items.some(row=>row.id!==item.id && row.hash===item.hash))clearPendingNaiVibeEncodings(item.hash);await refresh();}});row.append(button);
            return row;
        });
        field('vibeRows').replaceChildren(...rows);describe();
        // Notify only after the view is committed, never expose image bytes or
        // paid encodings to a display-state callback.
        onChange();
    }
    function bind() {
        field('vibeEnabled').onchange=action(async()=>{if(busy())return;await store.setEnabled(field('vibeEnabled').checked);await refresh();});
        field('vibeNormalize').onchange=action(async()=>{if(busy())return;await store.setNormalize(field('vibeNormalize').checked);await refresh();});
        field('vibeImport').onchange=async event=>{
            const files=[...(event.target.files??[])];event.target.value='';if(!files.length||busy())return;
            await action(async()=>{
                const incoming=[];
                for(const file of files) {
                    if(file.size>64*1024*1024)throw Error('单个氛围文件超过 64 MiB。');
                    incoming.push(...(/\.(?:naiv4vibe|naiv4vibebundle|json)$/i.test(file.name)?await importNaiVibes(await file.text()):[await naiVibeFromImage(file,file.name)]));
                }
                const current=await store.load();if(current.items.length+incoming.length>NAI_VIBE_LIMIT)throw Error('氛围参考库最多保存 16 条，请先删除不用的参考。');
                await store.replace({...current,items:[...current.items,...incoming]});await refresh();message('已导入 '+incoming.length+' 条氛围参考。');
            })();
        };
        field('vibePrepare').onclick=()=>run(async signal=>{
            try {
                const current=await store.load(),config=connection();
                referenceGuard(config);
                if(!describe(config))throw Error('当前线路不能准备这类氛围参考。');
                const missing=current.items.filter(item=>item.enabled&&!naiVibeEncodingReady(item)).length;
                if(missing && !await confirm('所选参考有 '+missing+' 条需要编码，接口可能额外收取 Anlas。现在准备吗？',{title:'准备氛围参考',accept:'开始编码'}))return;
                const result=await prepareNaiVibes(config,{...current,enabled:true},store,signal,{encodeMissing:true,prepareImage:image=>prepareNaiVibeImage(host,image),onEncoding:item=>message('正在准备「'+item.name+'」…')});
                await refresh();message('已准备所选参考。本次新编码 '+(result?.encoded??0)+' 条。');
            }catch(error){message(error.message);throw error;}
        });
        field('vibeExport').onclick=action(async()=>{const current=await store.load();download(await exportNaiVibes(current.items),'AVS-Nai-Vibes.naiv4vibeBundle');message('已导出参考合集，包含可用原图和编码。');});
        void refresh().catch(error=>message(error.message));
    }
    return {bind,refresh,describe,summary,async prepare(config,signal){const current=await store.load();if(current.enabled && current.items.some(item=>item.enabled) && naiVibeSupport(config) && !config.artistString)referenceGuard(config);if(!describe(config))return null;return prepareNaiVibes(config,current,store,signal);},
        dispose(){disposed=true;++version;release();clearPendingNaiVibeEncodings();store.close?.();}};
}
