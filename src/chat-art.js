import {archiveScope} from './identity.js';

const chatArtKey = 'avsInlineArt';
const chatArtSlot = '__AVS_CHAT_ART_RENDERER__';
const chatArtPath = /^\/?user\/images\/AVS\/avs-[\w-]+\.(?:png|jpg|jpeg|webp)$/;
const artBlockTags = 'p,li,blockquote,div,section,article,h1,h2,h3,h4,h5,h6,td,th,dt,dd';
const artHiddenTags = 'pre,code,script,style,textarea,template,noscript,iframe,svg,details,think,thinking,reasoning,summary,[hidden],[aria-hidden=true]';

export function chatArtBlocks(document,html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const walker=document.createTreeWalker(template.content,5);
    const blocks=[];
    let lineBreak=false;
    for (let node=walker.nextNode();node;node=walker.nextNode()) {
        if (node.nodeType===1) {
            if (['BR','HR'].includes(node.tagName) && !node.closest(artHiddenTags)) lineBreak=true;
            continue;
        }
        if (node.parentElement?.closest(artHiddenTags)) continue;
        const owner=node.parentElement?.closest(artBlockTags) ?? template.content;
        let block=blocks.at(-1);
        if (!block || block.owner!==owner || lineBreak) {
            if (!node.data.trim()) continue;
            block={owner,text:'',parts:[]};
            blocks.push(block);
        }
        lineBreak=false;
        block.parts.push({node,start:block.text.length});
        block.text+=node.data;
    }
    return {template,blocks};
}

export function resolveChatArtAnchor(blocks,anchor) {
    if (typeof anchor?.text!=='string' || !anchor.text || !Number.isInteger(anchor.offset) ||
        anchor.offset<0 || anchor.offset>anchor.text.length) return -1;
    const matches=blocks.map((block,i)=>block.text===anchor.text ? i : -1).filter(i=>i>=0);
    if (anchor.context?.version===1) {
        if (anchor.context.document===chatArtDocumentKey(blocks) && blocks[anchor.block]?.text===anchor.text) return anchor.block;
        const contextual=matches.filter(i=>(blocks[i-1]?.text ?? null)===anchor.context.previous &&
            (blocks[i+1]?.text ?? null)===anchor.context.next);
        return contextual.length===1 ? contextual[0] : matches.length===1 ? matches[0] : -1;
    }
    // Old saved images did not record context. Preserve their original-index behavior.
    if (blocks[anchor.block]?.text===anchor.text) return anchor.block;
    return matches.length===1 ? matches[0] : -1;
}

function chatArtDocumentKey(blocks) {
    let left=2166136261, right=5381;
    for (const block of blocks) {
        const text=block.text.length+':'+block.text;
        for (let i=0;i<text.length;i++) {
            left=Math.imul(left^text.charCodeAt(i),16777619);
            right=Math.imul(right,33)^text.charCodeAt(i);
        }
    }
    return (left>>>0).toString(16)+':'+(right>>>0).toString(16);
}

export function makeChatArtAnchor(blocks,block,offset) {
    const text=blocks[block]?.text;
    if (typeof text!=='string' || !Number.isInteger(offset) || offset<0 || offset>text.length) {
        throw Error('请重新选择有效的正文位置。');
    }
    return {block,text,offset:chatArtCaret(text,offset),context:{version:1,document:chatArtDocumentKey(blocks),
        previous:blocks[block-1]?.text ?? null,next:blocks[block+1]?.text ?? null}};
}

function chatArtCaret(text,offset) {
    // A click must not split a UTF-16 surrogate pair.
    return /[\udc00-\udfff]/.test(text[offset] ?? '') ? offset-1 : offset;
}

export function renderChatArt(document,html,entries) {
    if (!entries.length) return html;
    const {template,blocks}=chatArtBlocks(document,html);
    const renderable=entries.map((entry,index)=>({entry,index,block:resolveChatArtAnchor(blocks,entry?.anchor)}))
        .filter(item=>item.block>=0 && typeof item.entry?.path==='string' && chatArtPath.test(item.entry.path));
    if (!renderable.length) return html;
    renderable.sort((a,b)=>b.block-a.block || b.entry.anchor.offset-a.entry.anchor.offset || b.index-a.index);
    for (const {entry,block} of renderable) {
        const section=blocks[block], offset=chatArtCaret(section.text,entry.anchor.offset);
        const part=section.parts.findLast(({start})=>start<offset) ?? section.parts[0];
        const image=document.createElement('img');
        image.className='avs-chat-inline-art';
        image.alt=String(entry.label || 'AVS 配图').slice(0,100);
        image.loading='lazy';
        image.src='/'+entry.path.replace(/^\//,'');
        if (typeof entry.id==='string' && /^[\w:-]{1,180}$/.test(entry.id)) {
            (image.dataset ??= {}).avsArtId=entry.id;
        }
        const after=part.node.splitText(offset-part.start);
        after.parentNode.insertBefore(image,after);
    }
    return template.innerHTML;
}

function readChatArt(message) {
    return Array.isArray(message?.extra?.[chatArtKey]) ? message.extra[chatArtKey].filter(entry=>entry && typeof entry.id==='string') : [];
}

export function createChatArtSaveVerifier(host,ctx,target) {
    if (archiveScope(ctx)!==target.scope) throw Error('聊天已切换，请重新打开插入窗口。');
    const chatId=ctx.chatId || ctx.getCurrentChatId?.();
    const group=!!ctx.groupId;
    const character=ctx.characters?.[ctx.characterId];
    if (!chatId || !group && !character?.avatar) throw Error('无法定位聊天存档，请重新打开聊天后再插入。');
    const path=group ? '/api/chats/group/get' : '/api/chats/get';
    const body=JSON.stringify(group ? {id:chatId} : {ch_name:character.name,file_name:chatId,avatar_url:character.avatar});
    const headers=ctx.getRequestHeaders();
    return async entries=>{
        const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),15000);
        let rows;
        try {
            const response=await host.fetch(path,{method:'POST',headers,body,credentials:'same-origin',cache:'no-store',
                redirect:'error',signal:controller.signal});
            if (!response.ok) throw Error('HTTP '+response.status);
            rows=await response.json();
            if (!Array.isArray(rows)) throw Error('聊天存档格式无效');
        } catch(error) {
            const uncertain=Error('无法确认正文配图是否已保存，请重新加载聊天核对后再重试。'+
                (controller.signal.aborted ? '（检查超时）' : '（'+error.message+'）'));
            uncertain.chatArtSaveUncertain=true;
            throw uncertain;
        } finally {clearTimeout(timeout);}
        const saved=rows[target.index+(Object.hasOwn(rows[0] ?? {},'chat_metadata') ? 1 : 0)];
        if (!saved || saved.mes!==target.raw || (saved.swipe_id ?? 0)!==target.swipe ||
            saved.extra?.display_text!==target.display) {
            const uncertain=Error('聊天存档中的楼层或回复版本已变化，无法确认配图是否保存，请重新加载聊天核对。');
            uncertain.chatArtSaveUncertain=true;
            throw uncertain;
        }
        const equal=value=>JSON.stringify(value)===JSON.stringify(entries);
        if (!equal(saved.extra?.[chatArtKey]) || target.message.swipe_info?.[target.swipe] &&
            !equal(saved.swipe_info?.[target.swipe]?.extra?.[chatArtKey])) {
            throw Error('正文配图未成功保存到聊天存档，本次修改已撤回，请检查酒馆存储后再试。');
        }
    };
}

/** Keep the same visible story paragraph while ST rebuilds a message and its iframes. */
export function guardChatScroll(host) {
    const noop=()=>{};
    const chat=host?.document?.querySelector?.('#chat');
    if (!chat?.getBoundingClientRect || !chat.querySelectorAll ||
        chat.scrollHeight-chat.scrollTop-chat.clientHeight<24) return noop;
    const top=chat.getBoundingClientRect().top;
    const anchor=[...chat.querySelectorAll(':scope > .mes')].find(node=>node.getBoundingClientRect().bottom>top+8);
    const id=anchor?.getAttribute?.('mesid');
    if (!/^\d+$/.test(id ?? '')) return noop;
    const offset=anchor.getBoundingClientRect().top-top;
    host.__AVS_CHAT_SCROLL_GUARD__?.();
    let stopped=false,resize,mutation,frame;
    const timers=[], later=host.setTimeout?.bind(host) ?? setTimeout,clear=host.clearTimeout?.bind(host) ?? clearTimeout;
    const stop=()=>{
        if (stopped) return;
        stopped=true;
        for (const timer of timers) clear(timer);
        if (frame!==undefined) host.cancelAnimationFrame?.(frame);
        resize?.disconnect();mutation?.disconnect();
        for (const name of ['wheel','touchmove','pointerdown','keydown']) chat.removeEventListener?.(name,stop);
        chat.removeEventListener?.('load',fix,true);
        if (host.__AVS_CHAT_SCROLL_GUARD__===stop) delete host.__AVS_CHAT_SCROLL_GUARD__;
    };
    const fix=()=>{
        if (stopped || chat.isConnected===false) return stop();
        const current=chat.querySelector?.(':scope > .mes[mesid="'+id+'"]');
        if (!current) return stop();
        const delta=current.getBoundingClientRect().top-chat.getBoundingClientRect().top-offset;
        if (Number.isFinite(delta) && Math.abs(delta)>1) chat.scrollTop+=delta;
    };
    host.__AVS_CHAT_SCROLL_GUARD__=stop;
    for (const name of ['wheel','touchmove','pointerdown','keydown']) chat.addEventListener?.(name,stop,{passive:true});
    chat.addEventListener?.('load',fix,true);
    if (host.requestAnimationFrame) frame=host.requestAnimationFrame(fix);
    else timers.push(later(fix,0));
    for (const delay of [60,300,800,1600,3000]) timers.push(later(fix,delay));
    try {
        if (host.ResizeObserver) {
            resize=new host.ResizeObserver(fix);
            for (const node of chat.querySelectorAll(':scope > .mes')) resize.observe(node);
        }
        if (host.MutationObserver) {
            mutation=new host.MutationObserver(()=>{
                fix();
                for (const node of chat.querySelectorAll(':scope > .mes')) resize?.observe(node);
            });
            mutation.observe(chat,{childList:true,subtree:true});
        }
    } catch { /* Observers are optional; bounded retries still protect ordinary rebuilds. */ }
    timers.push(later(stop,4500));
    return stop;
}

export async function persistChatArt(context,target,update,verifySaved,host) {
    const current=context();
    const {message,index,scope,swipe,raw,display}=target;
    if (archiveScope(current)!==scope || current.chat[index]!==message || message.mes!==raw ||
        (message.swipe_id ?? 0)!==swipe || message.extra?.display_text!==display) {
        throw Error('楼层或回复版本已变更，请重新定位。');
    }
    const old=message.extra, swipeInfo=message.swipe_info?.[swipe], oldSwipe=swipeInfo?.extra;
    const next=update(readChatArt(message));
    message.extra={...old,[chatArtKey]:next};
    if (swipeInfo) swipeInfo.extra={...oldSwipe,[chatArtKey]:next};
    try {
        await current.saveChat();
        if (verifySaved) await verifySaved(next);
    }
    catch(error) {
        if (!error.chatArtSaveUncertain) {
            if (message.extra?.[chatArtKey]===next) message.extra=old;
            if (swipeInfo?.extra?.[chatArtKey]===next) swipeInfo.extra=oldSwipe;
        }
        throw error;
    }
    const latest=context();
    if (archiveScope(latest)===scope && latest.chat[index]===message &&
        message.mes===raw && (message.swipe_id ?? 0)===swipe) {
        guardChatScroll(host);
        latest.updateMessageBlock(index,message);
    }
}

async function uploadChatArt(host,ctx,blob,id) {
    const format=({'image/png':'png','image/jpeg':'jpg','image/webp':'webp'})[blob?.type];
    if (!format) throw Error('所选图片须为 PNG、JPEG 或 WebP。');
    const image=await new Promise((resolve,reject)=>{
        const reader=new host.FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=()=>reject(Error('无法读取图库图片。'));
        reader.readAsDataURL(blob);
    });
    const filename='avs-'+id;
    const response=await host.fetch('/api/images/upload',{
        method:'POST',headers:ctx.getRequestHeaders(),credentials:'same-origin',redirect:'error',
        body:JSON.stringify({image,format,ch_name:'AVS',filename})
    });
    if (!response.ok) throw Error('酒馆保存图片失败 · HTTP '+response.status);
    const {path}=await response.json();
    if (typeof path!=='string' || path.replace(/^\//,'')!=='user/images/AVS/'+filename+'.'+format) {
        throw Error('酒馆未返回有效的图片路径。');
    }
    return path;
}

export function createChatArtView({host,field,context,busy,uniqueId,confirm,onInserted}) {
    const {document,Option}=host;
    let capture, request, target, blocks=[], operating=false, registration;
    const uncertainTargets=new WeakMap();
    const modal=()=>field('chatArtDialog');
    const status=text=>{field('chatArtStatus').textContent=text;};
    const isStory=message=>!!message?.mes?.trim() && !message.is_system && !message.extra?.isSmallSys;
    const unconfirmed=()=>{
        const pending=target?.message && uncertainTargets.get(target.message);
        return pending && pending.scope===target.scope && pending.swipe===target.swipe && pending.raw===target.raw &&
            pending.display===target.display;
    };
    const uncertainNotice='上一轮正文配图尚未确认保存，请先重新加载聊天核对，再进行插入或移除。';
    async function saveEntries(update) {
        if (unconfirmed()) throw Error(uncertainNotice);
        const attempted=target;
        try {
            await persistChatArt(context,attempted,update,createChatArtSaveVerifier(host,context(),attempted),host);
            uncertainTargets.delete(attempted.message);
        } catch(error) {
            if (error.chatArtSaveUncertain) uncertainTargets.set(attempted.message,attempted);
            throw error;
        }
    }

    function attach() {
        const ctx=context(), formatter=ctx.messageFormatter;
        if (!formatter?.addHook || !ctx.messageFormatting || !ctx.updateMessageBlock || !ctx.saveChat || !ctx.getRequestHeaders) {
            throw Error('插入正文需要 SillyTavern 1.19.0 的消息排版接口。');
        }
        const binding=host[chatArtSlot] ??= {formatters:new WeakSet()};
        registration=binding;
        binding.apply=(html,meta)=>{
            if (meta.isSystem || meta.isReasoning || !/^\d+$/.test(String(meta.messageId))) return html;
            const index=Number(meta.messageId);
            if (capture?.index===index) {capture.html=html;return html;}
            const entries=readChatArt(context().chat[index]);
            return entries.length ? renderChatArt(document,html,entries) : html;
        };
        if (!binding.formatters.has(formatter)) {
            formatter.addHook((html,meta)=>binding.apply?.(html,meta) ?? html,{stage:formatter.stage.AFTER_MARKDOWN,order:100});
            binding.formatters.add(formatter);
            for (const [index,message] of ctx.chat.entries()) {
                if (!readChatArt(message).length) continue;
                const element=document.querySelector('#chat .mes[mesid="'+index+'"]');
                if (element && !element.querySelector('#curEditTextarea')) {
                    guardChatScroll(host);
                    ctx.updateMessageBlock(index,message);
                }
            }
        }
    }
    function selectFloor() {
        const ctx=context(), index=Number(field('chatArtFloor').value), message=ctx.chat[index];
        if (!isStory(message)) throw Error('请选择有正文的楼层。');
        const display=message.extra?.display_text, raw=message.mes;
        capture={index,html:''};
        try {
            ctx.messageFormatting(display ?? raw,message.name,false,message.is_user,index,{},false);
            blocks=chatArtBlocks(document,capture.html).blocks;
        } finally {capture=undefined;}
        // Formatting the first reply can resolve macros and update message.mes in ST.
        target={scope:archiveScope(ctx),index,message,raw:message.mes,display:message.extra?.display_text,swipe:message.swipe_id ?? 0};
        const block=field('chatArtBlock');
        block.replaceChildren(...blocks.map(({text},i)=>new Option('第 '+(i+1)+' 段 · '+text.trim().replace(/\s+/g,' ').slice(0,40),String(i))));
        block.value='0';
        selectBlock();
        refreshAttached();
    }
    function selectBlock() {
        const text=blocks[Number(field('chatArtBlock').value)]?.text ?? '';
        field('chatArtText').value=text;
        field('chatArtPosition').value='after';
        field('chatArtInsert').disabled=operating || !text || !!unconfirmed();
        field('chatArtPlace').hidden=!text;
        status(unconfirmed() ? uncertainNotice : text ? '' : '此楼没有可定位的正文。');
    }
    function refreshAttached() {
        const list=field('chatArtAttached');
        list.replaceChildren(...readChatArt(target?.message).map(entry=>{
            const row=document.createElement('div'), label=document.createElement('span'), button=document.createElement('button');
            row.className='studio-row';
            label.textContent=String(entry.label || 'AVS 配图');
            button.type='button';
            button.disabled=operating || !!unconfirmed();
            button.textContent='移除';
            button.onclick=()=>void perform(async ()=>{
                if (!await confirm('从正文移除这张配图？',{title:'移除正文配图',accept:'移除',danger:true})) return;
                await saveEntries(entries=>entries.filter(item=>item.id!==entry.id));
                status('已从正文移除。');
            });
            row.append(label,button);
            return row;
        }));
        field('chatArtManage').hidden=!list.children.length;
    }
    async function perform(action) {
        if (operating || busy()) return;
        operating=true;
        field('chatArtInsert').disabled=true;
        for (const name of ['chatArtFloor','chatArtBlock','chatArtPosition','chatArtBack']) field(name).disabled=true;
        refreshAttached();
        try {await action();}
        catch(error) {status(error.message);}
        finally {
            operating=false;
            for (const name of ['chatArtFloor','chatArtBlock','chatArtPosition','chatArtBack']) field(name).disabled=false;
            field('chatArtInsert').disabled=!blocks[Number(field('chatArtBlock').value)]?.text || !!unconfirmed();
            refreshAttached();
        }
    }
    function validateTarget() {
        const ctx=context(), current=target?.message;
        if (!current || request.scope!==archiveScope(ctx) || ctx.chat[target.index]!==current || current.mes!==target.raw ||
            (current.swipe_id ?? 0)!==target.swipe || current.extra?.display_text!==target.display) {
            throw Error('楼层或回复版本已变更，请重新打开插入窗口。');
        }
        return ctx;
    }
    function open(image) {
        if (busy() || operating || modal().open) return;
        attach();
        const ctx=context(), scope=archiveScope(ctx);
        if (!scope) throw Error('请先打开目标聊天。');
        const choices=ctx.chat.flatMap((msg,index)=>isStory(msg) ? [new Option('第 '+index+' 楼 · '+(msg.name || (msg.is_user?'用户':'AI')),String(index))] : []);
        if (!choices.length) throw Error('当前聊天里没有可插图的正文。');
        request={...image,scope};
        field('chatArtTitle').textContent=image.label;
        field('chatArtFloor').replaceChildren(...choices.slice().reverse());
        field('chatArtFloor').value=choices.some(option=>option.value===String(image.floor)) ? String(image.floor) : choices.at(-1).value;
        selectFloor();
        modal().showModal();
    }
    function bind() {
        field('chatArtBack').onclick=()=>modal().close();
        modal().addEventListener('cancel',event=>{if (operating) event.preventDefault();});
        field('chatArtFloor').onchange=()=>{
            try {
                if (archiveScope(context())!==request.scope) throw Error('聊天已切换，请重新打开插入窗口。');
                selectFloor();
            } catch(error) {
                target=undefined; blocks=[]; selectBlock(); refreshAttached(); status(error.message);
            }
        };
        field('chatArtBlock').onchange=selectBlock;
        field('chatArtText').onpointerup=()=>{if (!operating) field('chatArtPosition').value='cursor';};
        field('chatArtInsert').onclick=()=>void perform(async ()=>{
            const ctx=validateTarget();
            if (unconfirmed()) throw Error(uncertainNotice);
            const block=Number(field('chatArtBlock').value), text=blocks[block]?.text;
            if (!text) throw Error('请先选择想插入的正文位置。');
            const position=field('chatArtPosition').value;
            const offset=position==='before' ? 0 : position==='after' ? text.length :
                chatArtCaret(text,field('chatArtText').selectionEnd);
            const anchor=makeChatArtAnchor(blocks,block,offset);
            const existing=readChatArt(target.message);
            if (existing.some(entry=>entry.asset===request.asset && entry.anchor?.text===text &&
                entry.anchor?.block===block && entry.anchor?.offset===offset)) throw Error('这张图已插入所选位置。');
            status('保存图片并写入聊天…');
            const id=uniqueId(), blob=await request.load();
            validateTarget();
            const path=await uploadChatArt(host,ctx,blob,id);
            const entry={id,asset:request.asset,path,label:request.label,anchor};
            await saveEntries(entries=>[...entries,entry]);
            try { await onInserted?.(request,entry,target); }
            catch(error) {
                status('已插入第 '+target.index+' 楼，但图库保护标记未能保存：'+error.message);
                return;
            }
            status('已插入第 '+target.index+' 楼。');
        });
    }
    return {attach,bind,open,close(){if (modal()?.open) modal().close();},
        dispose(){if (registration) registration.apply=undefined;}};
}
