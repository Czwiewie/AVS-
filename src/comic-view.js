import {comicSpec, comicSourceKey, drawComicPage, comicPageBlob, comicPageAsset, comicLettering, COMIC_MAX_TEXTS, COMIC_TEXT_TYPES, COMIC_TEXT_ANCHORS} from './comics.js';

const needsComicScan = panel => panel.imageId && panel.letters.some(letter=>letter.anchor!=='margin' && letter.text.trim());
const workGeneration = record => record.generationBaseline ?? record.panels.find(panel=>panel.imageId && panel.generation?.model)?.generation;

function generationBaseline(generation) {
    if (!generation?.model) return;
    const {model,imageProvider,imageProtocol,requestStyle,referenceSettings,referenceImageHash,referenceUsage,referenceTransport,styleReferenceMode,draw,
        nativeOptions,naiModel,naiReference,otherSize,otherReply,comfyWorkflow,comfyPromptMode,
        preparedVibes,vibeSnapshot,vibeReferences,scope,cardKey}=generation;
    return {model,imageProvider,imageProtocol,requestStyle,referenceSettings,referenceImageHash,referenceUsage,referenceTransport,styleReferenceMode,draw,
        nativeOptions,naiModel,naiReference,otherSize,otherReply,comfyWorkflow,comfyPromptMode,
        preparedVibes,vibeSnapshot,vibeReferences,scope,cardKey};
}

function sourceScope(source,fallback) {
    if(typeof fallback==='string' && fallback)return fallback;
    try {
        const key=JSON.parse(source.key);
        if(Array.isArray(key) && key.length>=5)return JSON.stringify(key.slice(0,3));
    }catch{}
    return '';
}

export function createComicView({host,field,library,isActive,busy,sceneSelection,matches,requestPlan,renderImage,
    generationOptions,scanArt,autoScan,run,stage,status,confirm,uniqueId,download,insert,openRevision,
    recoverPhase=(_signal,{attempt})=>attempt()}) {
    const {document,Option} = host;
    let session, readVersion = 0, paintVersion = 0;
    const selected = target => target?.record?.panels.find(panel => panel.id === target.panel);
    const specOf = record => comicSpec(record.layout,record.pages);
    const paneActive = target => isActive() && target === session;
    const readImage = (target,id) => target.pending.get(id) ?? library.getComicArt(id);
    const sourceSelected = target => {
        try { return matches(target.source) && comicSourceKey(sceneSelection())===target.key; }
        catch { return false; }
    };
    const rangeFor = target => {
        const columns = specOf(target.record).cells.length;
        const start = target.page*columns;
        return {start,end:start+columns};
    };

    function availability() {
        const current = selected(session), locked = busy();
        const record = session?.record;
        field('comicPlan').disabled = locked || !session || session.loading;
        if (!record || !current) return;
        const {start,end} = rangeFor(session), index = record.panels.indexOf(current);
        const pageIncomplete=record.panels.slice(start,end).some(panel=>!panel.imageId);
        for (const [name,inactive] of Object.entries({
            comicGenerate:record.panels.every(panel => panel.imageId),
            comicSingle:false, comicUndo:!current.previousImageId,
            comicEarlier:index <= start,comicLater:index >= end-1,
            comicAddLetter:current.letters.length >= COMIC_MAX_TEXTS,
            comicScan:!record.panels.slice(start,end).some(needsComicScan),
            comicExport:pageIncomplete,
            ...(insert && {comicInsert:pageIncomplete})
        })) field(name).disabled = locked || inactive;
    }

    async function paint(target) {
        if (!paneActive(target) || !target.record) return;
        const version = ++paintVersion;
        const page = target.page;
        const canvas = document.createElement('canvas');
        try {
            await drawComicPage(host,canvas,specOf(target.record),page,target.record.panels,id=>readImage(target,id));
            if (version !== paintVersion || !paneActive(target)) return;
            const displayed = field('comicCanvas');
            displayed.width = canvas.width;
            displayed.height = canvas.height;
            displayed.getContext('2d')?.drawImage(canvas,0,0);
        } catch(error) {
            if (version === paintVersion && paneActive(target)) field('comicWorkStatus').textContent = '预览失败 · ' + error.message;
        }
    }

    function rowsForLetters(target,panel) {
        const rows = field('comicLetters');
        rows.replaceChildren(...panel.letters.map((entry,index) => {
            const row = document.createElement('fieldset'), label = document.createElement('legend');
            row.className = 'studio-card studio-grid';
            label.textContent = '文字 ' + (index+1);
            row.append(label);
            for (const [key,choices,name] of [['type',COMIC_TEXT_TYPES,'类型'],['anchor',COMIC_TEXT_ANCHORS,'落字偏好']]) {
                const wrapper = document.createElement('label'), control = document.createElement('select');
                wrapper.textContent = name;
                control.replaceChildren(...Object.entries(choices).map(([id,title])=>new Option(title,id)));
                control.value = entry[key];
                control.dataset.lock = ''; control.disabled = busy();
                control.onchange = () => editLetter(target,panel.id,index,{[key]:control.value});
                wrapper.append(control); row.append(wrapper);
            }
            const input = document.createElement('textarea'), remove = document.createElement('button');
            input.rows = 2; input.maxLength = 60; input.value = entry.text;
            input.setAttribute('aria-label','漫画文字内容');
            input.dataset.lock = ''; input.disabled = busy();
            input.onchange = () => editLetter(target,panel.id,index,{text:input.value});
            remove.type = 'button'; remove.textContent = '移除此条';
            remove.dataset.lock = ''; remove.disabled = busy();
            remove.onclick = () => void editPanel(target,panel.id,row => ({...row,letters:row.letters.filter((_,i)=>i!==index)}),true);
            row.append(input,remove);
            return row;
        }));
    }

    function render(target,updateEditor=true) {
        if (!paneActive(target)) return;
        const record = target.record, current = selected(target);
        field('comicEditor').hidden = !record || !current;
        if (!record || !current) { availability(); return; }
        const done = record.panels.filter(panel=>panel.imageId).length;
        const left = record.panels.length-done;
        field('comicTitle').textContent = record.title || '漫画分镜';
        field('comicWorkStatus').textContent = '已画 ' + done + ' / ' + record.panels.length + ' 格'
            + (target.unsaved ? ' · 本次修改暂存在当前工坊' : '');
        field('comicGenerate').textContent = done ? '继续生成未画分格 · ' + left + ' 张' : '确认分镜并生成 · ' + left + ' 张';
        field('comicGenerate').hidden = !left;
        field('comicSingle').textContent = current.imageId ? '重画这格' : '生成这格';
        if (openRevision) {
            field('comicRepeat').hidden = !current.generation?.requestPlan?.base;
            field('comicAiRevision').hidden = !(current.generation?.requestPlan?.shot ?? current.scene?.shot);
        }
        field('comicUndo').hidden = !current.previousImageId;
        field('comicPage').replaceChildren(...Array.from({length:record.pages},(_,i)=>new Option('第 '+(i+1)+' 页',String(i))));
        field('comicPage').value = String(target.page);
        const {start,end} = rangeFor(target);
        field('comicPanel').replaceChildren(...record.panels.slice(start,end).map((panel,i) =>
            new Option('第 '+(start+i+1)+' 格'+(panel.imageId ? ' · 已画' : ''),panel.id)));
        field('comicPanel').value = target.panel;
        field('comicQuote').textContent = current.scene.sourceQuote;
        if (updateEditor) {
            field('comicScene').value = current.scene.base;
            field('comicFraming').value = current.scene.shot.framing;
            rowsForLetters(target,current);
        }
        availability();
        void paint(target);
    }

    async function refresh(reopen = false) {
        if (!isActive()) return;
        const request = ++readVersion;
        let source;
        try {
            source = sceneSelection();
            if (source.index === null) throw Error('请到「绘图」选择 AI 楼层或正文片段。');
        } catch(error) {
            session = null;
            field('comicSource').textContent = error.message;
            field('comicEditor').hidden = true;
            availability();
            return;
        }
        const key = comicSourceKey(source);
        field('comicSource').textContent = '第 ' + source.index + ' 楼 · ' + (source.passage ? '已指定片段' : '整条回复');
        if (session?.key === key && !(reopen && session.conflict) && !session.loading) {
            render(session,false);
            return;
        }
        const target = {key,source,record:null,revision:0,pending:new Map(),write:Promise.resolve(),page:0,panel:'',loading:true};
        session = target;
        field('comicEditor').hidden = true;
        availability();
        try {
            const stored = await library.getComic(key);
            if (request !== readVersion || !paneActive(target)) return;
            if (stored) {
                target.record = stored;
                target.revision = stored.revision;
                target.panel = stored.panels[0].id;
                field('comicLayout').value = stored.layout;
                field('comicPages').value = String(stored.pages);
            }
        } catch {
            if (request === readVersion && paneActive(target)) status('漫画本机存储暂不可用。本次生成的页面仍可下载。','warning');
        } finally {
            target.loading = false;
            if (request === readVersion) render(target);
        }
    }

    function save(target,update,images=[],updateEditor=true) {
        const advance = async () => {
            if (!matches(target.source)) throw Error('回复已变更，请重新打开漫画。');
            const next = update(target.record);
            for (const [id,blob] of images) target.pending.set(id,blob);
            if (!target.conflict) {
                try {
                    target.record = await library.commitComic(target.key,next,target.revision,target.pending);
                    target.revision = target.record.revision;
                    target.pending.clear();
                    target.unsaved = false;
                    render(target,updateEditor);
                    return;
                } catch(error) {
                    target.conflict = !!error.comicConflict;
                    if (target.conflict) status(error.message,'warning');
                }
            }
            target.record = next;
            target.unsaved = true;
            const retain = new Set(next.panels.flatMap(panel=>[panel.imageId,panel.previousImageId]));
            for (const id of target.pending.keys()) if (!retain.has(id)) target.pending.delete(id);
            render(target,updateEditor);
        };
        const write = target.write.then(advance);
        target.write = write.catch(error=>status(error.message,'warning'));
        return write;
    }

    function editPanel(target,id,edit,updateEditor=false) {
        return save(target,record=>({...record,panels:record.panels.map(panel=>panel.id===id ? edit(panel) : panel)}),[],updateEditor)
            .catch(()=>{});
    }
    function editLetter(target,id,index,changes) {
        return editPanel(target,id,panel=>({...panel,
            letters:comicLettering(panel.letters.map((letter,i)=>i===index ? {...letter,...changes} : letter))}));
    }

    async function createPlan(signal) {
        const target = session;
        if (!target || target.loading) throw Error('请先选择漫画的正文来源。');
        await target.write;
        const spec = comicSpec(field('comicLayout').value,field('comicPages').value);
        if (target.record?.panels.some(panel=>panel.imageId) &&
            !await confirm('将创建一份新分镜。已经生成的作品会保存在漫画库。',{title:'重新规划漫画',accept:'重新规划'})) return;
        const source = sceneSelection();
        if (comicSourceKey(source) !== target.key) throw Error('正文已变更，请重新选择。');
        const prior=target.record, valid=()=>target===session && target.record===prior && sourceSelected(target);
        const finish=async next=>{
            if (!valid()) throw Error('漫画来源已切换，请重新选择。');
            const record = await recoverPhase(next,{attempt:()=>requestPlan(source,spec,next),retry:finish,valid,label:'重试提取漫画分镜'});
            next.throwIfAborted();
            if (!valid()) throw Error('漫画来源已切换，请重新选择。');
            target.page = 0;
            target.panel = record.panels[0].id;
            await save(target,()=>({...record,historyId:uniqueId(),sourceIndex:source.index,
                scope:sourceScope(source,record.scope),retentionManaged:true}));
            if (!target.unsaved) status('分镜已就绪，确认后开始出图。','success');
        };
        return finish(signal);
    }

    async function drawPanels(signal,single,{revised,original,panelId}={}) {
        const target = session;
        if (!target?.record) throw Error('请先生成分镜草稿。');
        await target.write;
        const record = target.record, spec = specOf(record);
        const indices = single ? [record.panels.findIndex(panel=>panel.id===(panelId ?? target.panel))] :
            record.panels.flatMap((panel,index)=>panel.imageId ? [] : [index]);
        if (!indices.length || indices[0]<0) return;
        if (!sourceSelected(target)) throw Error('原楼层已变更，请重新选择。');
        const baseline=workGeneration(record);
        const panelHistory=single ? record.panels[indices[0]].generation : undefined;
        const frozenOptions=original ?? (panelHistory?.model ? panelHistory : baseline);
        const options = await generationOptions(frozenOptions,signal,target.source);
        signal.throwIfAborted();
        if (!sourceSelected(target)) throw Error('原楼层已变更，请重新选择。');
        if (target!==session || record!==target.record) throw Error('原分镜已变更，请重新选择。');
        const lettersAutomatically = autoScan();
        let position=0, expected=target.record, pending;
        const valid=()=>target===session && expected===target.record && sourceSelected(target);
        const finish=async (next,task)=>{
            while (position<indices.length) {
                const index=indices[position];
                next.throwIfAborted();
                if (!sourceSelected(target)) throw Error('原楼层已变更，其余画格已停止。');
                if (!valid()) throw Error('原分镜已变更，其余画格已停止。');
                const panel = record.panels[index];
                const scene = revised ?? original?.requestPlan ?? panel.scene;
                stage(task ? '取回第 '+(index+1)+' 格' : '生成第 '+(index+1)+' 格',position,indices.length);
                pending ??= {original};
                pending.task=task;
                const {blob,generation} = await recoverPhase(next,{valid,retry:finish,label:'按已有分镜重试第 '+(index+1)+' 格',
                    attempt:()=>renderImage({...panel,scene},spec.cells[index%spec.cells.length],index,options,next,pending)});
                if (!sourceSelected(target)) throw Error('原楼层已变更，回图未写入其他楼层。');
                if (!valid()) throw Error('原分镜已变更，回图未写入其他画格。');
                const id = uniqueId();
                await save(target,current=>({...current,
                    scope:current.scope || generation.scope || sourceScope(target.source),
                    cardKey:current.cardKey || generation.cardKey,retentionManaged:true,
                    generationBaseline:current.generationBaseline ?? generationBaseline(baseline ?? generation),
                    panels:current.panels.map(cell=>cell.id===panel.id ?
                    {...cell,...(revised && {scene}),imageId:id,previousImageId:cell.imageId,letterAreas:undefined,previousLetterAreas:cell.letterAreas,
                        generation,previousGeneration:cell.generation} : cell)}),[[id,blob]],!!revised);
                expected=target.record;
                position++;
                pending=undefined;
                task=undefined;
                next.throwIfAborted();
            }
            const pages = new Set(indices.map(index=>Math.floor(index/spec.cells.length)));
            const scanErrors = [];
            if (lettersAutomatically) {
                for (const page of pages) {
                    try { await scanPage(target,page,next); }
                    catch(error) {
                        next.throwIfAborted();
                        scanErrors.push('第 '+(page+1)+' 页 · '+error.message);
                        break;
                    }
                }
            }
            status('已完成 '+indices.length+' 格。'+(target.unsaved ? '本次修改暂存在当前工坊，可下载已完成页面。' : '')+
                (scanErrors.length ? ' 自动落字暂不可用，未识别的画格暂用格外留白。'+scanErrors.join(' · ') : ''),
                scanErrors.length?'warning':'success');
        };
        return finish(signal);
    }

    function revisePanel(manual) {
        const target=session, panel=selected(target);
        if (!panel) return;
        const original=panel.generation?.requestPlan?.base ? panel.generation : undefined;
        const frozen=original ?? (panel.generation?.model ? panel.generation : workGeneration(target.record));
        const valid=()=>session===target && sourceSelected(target) && target.record.panels.includes(panel);
        try {
            openRevision({plan:original?.requestPlan ?? panel.scene,manual,kind:'comic',valid,
                ...(frozen ? {useOriginalStyle:true,artistString:frozen.requestStyle?.artist,imageProtocol:frozen.imageProtocol} : {}),
                label:'第 '+(target.record.panels.indexOf(panel)+1)+' 格',submit:(revised,signal)=>{
                    if (!valid()) throw Error('原画格已切换，请重新选择。');
                    return drawPanels(signal,true,{revised,original,panelId:panel.id});
                }});
        } catch(error) { status(error.message,'warning'); }
    }

    async function scanPage(target,page,signal,force=false) {
        await target.write;
        const cellCount = specOf(target.record).cells.length;
        const panels = target.record.panels.slice(page*cellCount,(page+1)*cellCount)
            .filter(panel=>needsComicScan(panel) && (force || panel.letterAreas===undefined));
        if (!panels.length) return;
        stage('识别第 '+(page+1)+' 页的脸部、道具和落字区');
        const blobs = await Promise.all(panels.map(panel=>readImage(target,panel.imageId)));
        if (blobs.some(blob=>!blob)) throw Error('无法读取部分画格。');
        const regions = await scanArt(blobs,signal);
        signal.throwIfAborted();
        const byImage = new Map(panels.map((panel,i)=>[panel.imageId,regions[i] ?? null]));
        await save(target,record=>({...record,panels:record.panels.map(panel=>byImage.has(panel.imageId) ?
            {...panel,letterAreas:byImage.get(panel.imageId)} : panel)}),[],false);
    }

    async function exportPage(signal) {
        const target = session;
        if (!target?.record) return;
        await target.write;
        stage('排版并导出漫画页');
        const blob=await comicPageBlob(host,specOf(target.record),target.page,target.record.panels,id=>readImage(target,id),true);
        signal.throwIfAborted();
        download(blob,'AVS-comic-'+target.source.index+'-page-'+(target.page+1)+'.png');
        status('已发起漫画页下载。','success');
    }

    function insertPage() {
        const target=session, record=target?.record;
        if (!record || busy()) return;
        const page=target.page, {start,end}=rangeFor(target);
        if (record.panels.slice(start,end).some(panel=>!panel.imageId)) return;
        try {
            insert({label:(record.title || '漫画')+' · 第 '+(page+1)+' 页',
                asset:comicPageAsset(record,page),floor:matches(target.source) ? target.source.index : undefined,
                load:()=>comicPageBlob(host,specOf(record),page,record.panels,id=>readImage(target,id),true)});
        } catch (error) { status(error.message,'warning'); }
    }

    function reorder(offset) {
        const target = session, current = selected(target);
        if (!current) return;
        const {start,end} = rangeFor(target);
        void save(target,record=>{
            const panels = [...record.panels], i = panels.findIndex(panel=>panel.id===current.id), next = i+offset;
            if (next >= start && next < end) [panels[i],panels[next]] = [panels[next],panels[i]];
            return {...record,panels};
        }).catch(()=>{});
    }

    function queueSnapshot() {
        const target=session,record=target?.record;
        if(!record || target.loading)return null;
        if(!sourceSelected(target))throw Error('分镜来源已变化，请重新选择漫画后再加入清单。');
        if(target.unsaved || target.conflict)throw Error('请先保存漫画分镜，再加入待画清单。');
        return structuredClone({comicSource:target.key,comicHistory:record.historyId,
            comicFingerprint:JSON.stringify([record.layout,record.pages,record.panels.map(panel=>[panel.id,panel.scene,panel.letters])]),
            generationBaseline:workGeneration(record),title:record.title || '漫画',source:target.source});
    }

    async function imageForEdit() {
        const target=session;
        if(!target?.record)throw Error('请先打开已有画格的漫画。');
        await target.write;
        if(target!==session || !sourceSelected(target))throw Error('漫画来源已变化，请重新选择。');
        if(target.unsaved || target.conflict)throw Error('这份漫画尚未成功保存，请先处理保存问题。');
        const panel=selected(target),generation=panel?.generation;
        if(!panel?.imageId)throw Error('请先生成或选择需要修图的画格。');
        if(!generation?.model)throw Error('这张旧画格没有完整出图参数，请先重画后再局部修图。');
        const blob=await readImage(target,panel.imageId);
        if(target!==session || !sourceSelected(target) || selected(target)!==panel)throw Error('画格已切换，请重新选择。');
        if(!blob || typeof blob.arrayBuffer!=='function' || !blob.size)throw Error('无法读取这张画格的原图。');
        const scope=sourceScope(target.source,generation.scope || target.record.scope);
        return {...structuredClone(generation),id:panel.imageId,seriesId:generation.seriesId || panel.imageId,
            title:(target.record.title || '漫画')+' · 第 '+(target.record.panels.indexOf(panel)+1)+' 格',
            source:target.source.key,text:target.source.text,index:target.source.index,scope,
            cardKey:generation.cardKey || target.record.cardKey,blob,
            requestPlan:generation.requestPlan ?? structuredClone(panel.scene),
            comicTarget:{key:target.key,historyId:target.record.historyId,panelId:panel.id,imageId:panel.imageId,scope}};
    }

    async function saveImageEdit(target,row) {
        if(!target?.key || !target.historyId || !target.panelId || !target.imageId)throw Error('局部修图的原画格信息不完整。');
        if(!row?.id || row.id===target.imageId || !row.blob || typeof row.blob.arrayBuffer!=='function' || !row.blob.size) {
            throw Error('局部修图未返回有效的新图片。');
        }
        if(session?.key===target.key)await session.write;
        const stored=await library.getComic(target.key);
        const panel=stored?.panels?.find(panel=>panel.id===target.panelId);
        if(!stored || stored.historyId!==target.historyId || panel?.imageId!==target.imageId) {
            throw Error('原漫画或画格已改变，本次局部修图未覆盖已有内容。');
        }
        const scope=sourceScope({key:(()=>{try{return JSON.parse(target.key)[0];}catch{return '';}})()},stored.scope || panel.generation?.scope);
        if(target.scope && scope!==target.scope || row.scope && target.scope && row.scope!==target.scope) {
            throw Error('局部修图所属聊天不一致，未保存到其它漫画。');
        }
        const {blob,comicTarget,...generation}=row;
        const next={...stored,scope:stored.scope || target.scope,cardKey:stored.cardKey || row.cardKey,retentionManaged:true,
            panels:stored.panels.map(entry=>entry.id===target.panelId?{...entry,imageId:row.id,generation,
                previousImageId:entry.imageId,previousGeneration:entry.generation,
                previousLetterAreas:entry.letterAreas,letterAreas:undefined}:entry)};
        const committed=await library.commitComic(target.key,next,stored.revision,[[row.id,blob]]);
        session=null;readVersion++;paintVersion++;
        if(isActive()) {
            await refresh(true);
            if(session?.key===target.key && session.record?.historyId===target.historyId) {
                session.panel=target.panelId;render(session);
            }
        }
        return committed;
    }

    function bind() {
        field('comicPlan').onclick = () => run(createPlan);
        field('comicGenerate').onclick = () => run(signal=>drawPanels(signal,false));
        field('comicSingle').onclick = () => run(signal=>drawPanels(signal,true));
        if (openRevision) {
            field('comicRepeat').onclick=()=>run(signal=>drawPanels(signal,true,{original:selected(session)?.generation}));
            field('comicManualRevision').onclick=()=>revisePanel(true);
            field('comicAiRevision').onclick=()=>revisePanel(false);
        }
        field('comicExport').onclick = () => run(exportPage);
        if (insert) field('comicInsert').onclick=insertPage;
        field('comicScan').onclick = () => run(async signal=>{
            await scanPage(session,session.page,signal,true);
            status('本页落字已更新。拥挤画格的文字放在格外留白。','success');
        });
        field('comicPage').onchange = () => {
            const target = session;
            target.page = Number(field('comicPage').value);
            target.panel = target.record.panels[rangeFor(target).start].id;
            render(target);
        };
        field('comicPanel').onchange = () => { session.panel=field('comicPanel').value; render(session); };
        field('comicScene').onchange = () => {
            const target = session, panel = selected(target), base = field('comicScene').value.trim();
            if (!base) { field('comicScene').value = panel.scene.base; return; }
            void editPanel(target,panel.id,entry=>({...entry,scene:{...entry.scene,base}}));
        };
        field('comicFraming').onchange = () => {
            const target = session, panel = selected(target), framing = field('comicFraming').value.trim();
            if (!framing) { field('comicFraming').value = panel.scene.shot.framing; return; }
            void editPanel(target,panel.id,entry=>({...entry,scene:{...entry.scene,shot:{...entry.scene.shot,framing}}}));
        };
        field('comicAddLetter').onclick = () => {
            const target = session, panel = selected(target);
            void editPanel(target,panel.id,entry=>entry.letters.length >= COMIC_MAX_TEXTS ? entry :
                {...entry,letters:[...entry.letters,{type:'dialogue',anchor:'auto',text:''}]},true);
        };
        field('comicUndo').onclick = () => {
            const target = session, panel = selected(target);
            if (panel.previousImageId) void editPanel(target,panel.id,entry=>({...entry,
                imageId:entry.previousImageId,previousImageId:entry.imageId,
                letterAreas:entry.previousLetterAreas,previousLetterAreas:entry.letterAreas,
                generation:entry.previousGeneration,previousGeneration:entry.generation}),false);
        };
        field('comicEarlier').onclick = () => reorder(-1);
        field('comicLater').onclick = () => reorder(1);
    }
    return {bind,refresh,availability,queueSnapshot,imageForEdit,saveImageEdit,invalidate() { session=null; readVersion++; paintVersion++; }};
}
