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
    if (blocks[anchor.block]?.text===anchor.text) return anchor.block;
    const matches=blocks.map((block,i)=>block.text===anchor.text ? i : -1).filter(i=>i>=0);
    return matches.length===1 ? matches[0] : -1;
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
        const after=part.node.splitText(offset-part.start);
        after.parentNode.insertBefore(image,after);
    }
    return template.innerHTML;
}

function readChatArt(message) {
    return Array.isArray(message?.extra?.[chatArtKey]) ? message.extra[chatArtKey].filter(entry=>entry && typeof entry.id==='string') : [];
}

export async function persistChatArt(context,target,update) {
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
    try { await current.saveChat(); }
    catch(error) {
        if (message.extra?.[chatArtKey]===next) message.extra=old;
        if (swipeInfo?.extra?.[chatArtKey]===next) swipeInfo.extra=oldSwipe;
        throw error;
    }
    const latest=context();
    if (archiveScope(latest)===scope && latest.chat[index]===message &&
        message.mes===raw && (message.swipe_id ?? 0)===swipe) latest.updateMessageBlock(index,message);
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

export function createChatArtView({host,field,context,busy,uniqueId,confirm}) {
    const {document,Option}=host;
    let capture, request, target, blocks=[], operating=false, registration;
    const modal=()=>field('chatArtDialog');
    const status=text=>{field('chatArtStatus').textContent=text;};
    const isStory=message=>!!message?.mes?.trim() && !message.is_system && !message.extra?.isSmallSys;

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
                if (element && !element.querySelector('#curEditTextarea')) ctx.updateMessageBlock(index,message);
            }
        }
    }
    function selectFloor() {
        const ctx=context(), index=Number(field('chatArtFloor').value), message=ctx.chat[index];
        if (!isStory(message)) throw Error('请选择有正文的楼层。');
        const display=message.extra?.display_text, raw=message.mes;
        target={scope:archiveScope(ctx),index,message,raw,display,swipe:message.swipe_id ?? 0};
        capture={index,html:''};
        try {
            ctx.messageFormatting(display ?? raw,message.name,false,message.is_user,index,{},false);
            blocks=chatArtBlocks(document,capture.html).blocks;
        } finally {capture=undefined;}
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
        field('chatArtInsert').disabled=operating || !text;
        field('chatArtPlace').hidden=!text;
        status(text ? '' : '此楼没有可定位的正文。');
    }
    function refreshAttached() {
        const list=field('chatArtAttached');
        list.replaceChildren(...readChatArt(target?.message).map(entry=>{
            const row=document.createElement('div'), label=document.createElement('span'), button=document.createElement('button');
            row.className='studio-row';
            label.textContent=String(entry.label || 'AVS 配图');
            button.type='button';
            button.disabled=operating;
            button.textContent='移除';
            button.onclick=()=>void perform(async ()=>{
                if (!await confirm('从正文移除这张配图？',{title:'移除正文配图',accept:'移除',danger:true})) return;
                await persistChatArt(context,target,entries=>entries.filter(item=>item.id!==entry.id));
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
            field('chatArtInsert').disabled=!blocks[Number(field('chatArtBlock').value)]?.text;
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
            const block=Number(field('chatArtBlock').value), text=blocks[block]?.text;
            if (!text) throw Error('请先选择想插入的正文位置。');
            const position=field('chatArtPosition').value;
            const offset=position==='before' ? 0 : position==='after' ? text.length :
                chatArtCaret(text,field('chatArtText').selectionEnd);
            const anchor={block,text,offset};
            const existing=readChatArt(target.message);
            if (existing.some(entry=>entry.asset===request.asset && entry.anchor?.text===text &&
                entry.anchor?.block===block && entry.anchor?.offset===offset)) throw Error('这张图已插入所选位置。');
            status('保存图片并写入聊天…');
            const id=uniqueId(), blob=await request.load();
            validateTarget();
            const path=await uploadChatArt(host,ctx,blob,id);
            await persistChatArt(context,target,entries=>[...entries,{id,asset:request.asset,path,label:request.label,anchor}]);
            status('已插入第 '+target.index+' 楼。');
        });
    }
    return {attach,bind,open,close(){if (modal()?.open) modal().close();},
        dispose(){if (registration) registration.apply=undefined;}};
}
