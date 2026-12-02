import {archiveScope} from './identity.js';
import {sourceAt} from './scene.js';

const hidden='pre,code,script,style,template,noscript,details,think,thinking,reasoning,[hidden],[aria-hidden="true"],button,input,textarea,select,.avs-inline-popup,.avs-inline-image-tools';
const actions=[['redraw','重画这张'],['edit','修改画面要求'],['params','查看出图参数'],['versions','查看历史版本'],['remove','移除正文配图']];

function canonical(value,markup=false) {
    const skip=new Uint8Array(value.length), replacements=new Map();
    if (markup) {
        const remove=(start,end)=>skip.fill(1,start,end);
        for (const match of value.matchAll(/<\/?[a-z][^>]*>/gi)) remove(match.index,match.index+match[0].length);
        for (const match of value.matchAll(/!\[[^\]\n]*\]\([^\n)]*\)/g)) remove(match.index,match.index+match[0].length);
        for (const match of value.matchAll(/(?<!!)\[([^\]\n]+)\]\([^\n)]*\)/g)) {
            remove(match.index,match.index+1);remove(match.index+1+match[1].length,match.index+match[0].length);
        }
        for (const pattern of [/(\*\*|__|~~|`)([^\n]+?)\1/g,/(?<!\*)\*([^\n*]+)\*(?!\*)/g]) {
            for (const match of value.matchAll(pattern)) {
                const count=match.length===3?match[1].length:1;
                remove(match.index,match.index+count);remove(match.index+match[0].length-count,match.index+match[0].length);
            }
        }
        const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
        for (const match of value.matchAll(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi)) {
            const raw=match[1].toLowerCase();
            const code=raw.startsWith('#x')?parseInt(raw.slice(2),16):raw.startsWith('#')?Number(raw.slice(1)):null;
            const text=code===null?entities[raw]:code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):null;
            if (text!==null) replacements.set(match.index,{text,end:match.index+match[0].length});
        }
    }
    const map=[];let text='';
    const add=(chars,start,end)=>{
        for (const char of chars) {
            if (/\s/u.test(char)) {
                if (!text || text.endsWith(' ')) {if(text)map[map.length-1].end=end;continue;}
                text+=' ';map.push({start,end});
            } else {
                text+=char;
                for (let j=0;j<char.length;j++) map.push({start,end});
            }
        }
    };
    for (let i=0;i<value.length;) {
        if (skip[i]) {i++;continue;}
        const replacement=replacements.get(i);
        if (replacement) {add(replacement.text,i,replacement.end);i=replacement.end;continue;}
        const char=String.fromCodePoint(value.codePointAt(i));add(char,i,i+char.length);i+=char.length;
    }
    if (text.endsWith(' ')) {text=text.slice(0,-1);map.pop();}
    return {text,map};
}

/** Returns an exact source substring; formatting-only normalization never guesses between repeated passages. */
export function resolveInlineSelection(source,selected) {
    const raw=source?.visualText;
    if (typeof raw!=='string' || typeof selected!=='string') throw Error('无法读取这段剧情，请在视觉工坊内重新选段。');
    const wanted=selected.trim();
    if (!wanted || !/[\p{L}\p{N}]/u.test(wanted)) throw Error('请选择包含正文文字的片段。');
    if (wanted.length>24000) throw Error('所选正文过长，请分段加入待画清单。');
    const locate=(haystack,needle)=>{
        const index=haystack.indexOf(needle);
        if (index<0) return null;
        if (haystack.indexOf(needle,index+1)>=0) throw Error('这段文字在本楼重复出现，无法唯一定位，请多选一点上下文。');
        return index;
    };
    const direct=locate(raw,wanted);
    if (direct!==null) return {start:direct,end:direct+wanted.length,text:raw.slice(direct,direct+wanted.length)};
    const normalized=canonical(raw,true),needle=canonical(wanted).text;
    const at=locate(normalized.text,needle);
    if (at===null || !needle) throw Error('屏幕上的文字与本楼原文无法精确对应，请在视觉工坊内重新选段。');
    const start=normalized.map[at].start,end=normalized.map[at+needle.length-1].end;
    return {start,end,text:raw.slice(start,end)};
}

export function createInlineTools({host,context,onSelect,onImageAction,onError=()=>{}}) {
    const {document}=host;
    const documents=new Map(),frames=new Map(),decorations=new Map();
    let popup,style,observer,scanPending=false,disposed=false,bound=false;
    const fail=error=>{try {onError(error instanceof Error?error:Error(String(error)));}catch{}};
    const close=()=>{popup?.remove();popup=undefined;};
    const insideTools=element=>!!element?.closest?.('.avs-inline-popup,.avs-inline-menu-button');

    function indexFor(element,doc) {
        let root=element?.closest?.('.mes[mesid]') ?? (doc!==document?doc.defaultView?.frameElement?.closest?.('.mes[mesid]'):null);
        const chat=document.querySelector('#chat');
        while(root && root.parentElement!==chat)root=root.parentElement?.closest?.('.mes[mesid]');
        const index=root?.getAttribute?.('mesid');
        if (!/^\d+$/.test(index ?? '')) throw Error('无法确定这段内容所属的 AI 楼层。');
        return Number(index);
    }
    function snapshot(index) {
        const ctx=context(),message=ctx.chat?.[index];
        const source=sourceAt(ctx,index);
        return {source,scope:archiveScope(ctx),index,message,raw:message.mes,display:message.extra?.display_text,swipe:message.swipe_id ?? 0};
    }
    function validate(saved) {
        const ctx=context(),message=ctx.chat?.[saved.index];
        if (archiveScope(ctx)!==saved.scope || message!==saved.message || message?.mes!==saved.raw ||
            message?.extra?.display_text!==saved.display || (message?.swipe_id ?? 0)!==saved.swipe) {
            throw Error('聊天或回复版本已变化，请重新选择。');
        }
        return ctx;
    }
    function place(menu,x=20,y=80) {
        close();popup=menu;
        menu.className='avs-inline-popup';menu.setAttribute('role','menu');
        document.body.append(menu);
        const width=menu.getBoundingClientRect?.().width || 230;
        const height=menu.getBoundingClientRect?.().height || 160;
        menu.style.left=Math.max(8,Math.min(Number(x)||20,(host.innerWidth||360)-width-8))+'px';
        menu.style.top=Math.max(8,Math.min(Number(y)||80,(host.innerHeight||640)-height-8))+'px';
        menu.querySelector?.('button')?.focus({preventScroll:true});
    }
    function button(menu,label,callback) {
        const button=document.createElement('button');button.type='button';button.textContent=label;
        button.setAttribute('role','menuitem');
        button.onclick=async event=>{
            event?.preventDefault();event?.stopPropagation();
            if (button.disabled) return;
            button.disabled=true;
            try {await callback();close();}catch(error){fail(error);close();}
        };
        menu.append(button);return button;
    }
    function selectionMenu(index,text,point={}) {
        const saved=snapshot(index),passage=resolveInlineSelection(saved.source,text);
        const menu=document.createElement('div'),label=document.createElement('p');
        label.textContent='第 '+index+' 楼 · '+text.trim().replace(/\s+/g,' ').slice(0,45);menu.append(label);
        for (const [queue,caption] of [[false,'画这段'],[true,'加入待画清单']]) button(menu,caption,()=>{
            validate(saved);return onSelect?.({index,passage,queue,source:saved.source});
        });
        button(menu,'收起',close);place(menu,point.x,point.y);return {index,passage};
    }
    function imageMenu(image,doc) {
        const index=indexFor(image,doc),saved=snapshot(index);
        const id=image.dataset?.avsArtId;
        const entry=saved.message.extra?.avsInlineArt?.find(row=>row?.id===id);
        if (!entry || !/^\/?user\/images\/AVS\/avs-[\w-]+\.(png|jpg|jpeg|webp)$/.test(entry.path ?? '')) throw Error('这张正文配图的记录已失效，请重新打开图库。');
        const base=host.location?.href ?? 'http://avs.invalid/';
        const src=image.getAttribute?.('src') || image.src;
        let actual;
        try {actual=new URL(src,base);}catch{}
        if(!actual || actual.origin!==new URL(base).origin || actual.pathname!=='/'+entry.path.replace(/^\//,'')) {
            throw Error('正文图片与已保存的配图记录不一致，请重新打开图库。');
        }
        const menu=document.createElement('div'),label=document.createElement('p');
        label.textContent=String(entry.label || '正文配图').slice(0,80);menu.append(label);
        for (const [action,caption] of actions) button(menu,caption,()=>{
            const current=validate(saved),latest=current.chat[index].extra?.avsInlineArt?.find(row=>row.id===entry.id);
            if (!latest || latest.asset!==entry.asset || latest.path!==entry.path) throw Error('配图已变化，请重新打开菜单。');
            return onImageAction?.({action,entry:latest,messageIndex:index,scope:saved.scope});
        });
        button(menu,'收起',close);
        const rect=image.getBoundingClientRect?.() ?? {left:20,top:80};
        const frame=doc!==document?doc.defaultView?.frameElement?.getBoundingClientRect?.():null;
        place(menu,rect.left+(frame?.left||0)+20,rect.top+(frame?.top||0)+20);
    }
    function paragraphText(element) {
        const paragraph=element.closest?.('p,li,blockquote,h1,h2,h3,h4,h5,h6,td,th,dt,dd') ?? element.closest?.('.mes_text');
        if (!paragraph || paragraph.closest?.(hidden)) throw Error('请在 AI 回复的正文段落内选择。');
        const copy=paragraph.cloneNode(true);
        for (const node of copy.querySelectorAll?.(hidden+',img,iframe,.avs-inline-menu-button') ?? []) node.remove();
        return copy.textContent ?? '';
    }
    function attachDocument(doc) {
        if (!doc || documents.has(doc)) return;
        let localStyle,localObserver;
        if(doc!==document && doc.head && style){localStyle=doc.createElement('style');localStyle.textContent=style.textContent;doc.head.append(localStyle);}
        const selected=event=>{
            const element=event.target?.nodeType===1?event.target:event.target?.parentElement;
            if (insideTools(element) || element?.closest?.(hidden)) return;
            if (doc===document && !element?.closest?.('.mes_text')) return;
            const selection=doc.defaultView?.getSelection?.() ?? (doc===document?host.getSelection?.():null);
            const text=selection?.toString?.().trim();
            if (!text || selection.isCollapsed) return;
            try {
                const start=selection.anchorNode?.nodeType===1?selection.anchorNode:selection.anchorNode?.parentElement;
                const end=selection.focusNode?.nodeType===1?selection.focusNode:selection.focusNode?.parentElement;
                const index=indexFor(start,doc);
                if (indexFor(end,doc)!==index) throw Error('一次请选择同一条 AI 回复内的正文。');
                selectionMenu(index,text,{x:event.clientX,y:event.clientY});
            }catch(error){if(element?.closest?.('.mes_text') || doc!==document)fail(error);}
        };
        const double=event=>{
            const element=event.target?.nodeType===1?event.target:event.target?.parentElement;
            if (!element || insideTools(element) || element.closest?.(hidden+',img')) return;
            try {selectionMenu(indexFor(element,doc),paragraphText(element),{x:event.clientX,y:event.clientY});}
            catch(error){if(element.closest?.('.mes_text') || doc!==document)fail(error);}
        };
        const escape=event=>{if(event.key==='Escape')close();};
        const outside=event=>{if(popup&&!popup.contains(event.target)&&!insideTools(event.target))close();};
        doc.addEventListener('pointerup',selected);doc.addEventListener('dblclick',double);
        doc.addEventListener('keydown',escape);doc.addEventListener('pointerdown',outside,true);
        doc.addEventListener('load',schedule,true);
        if(doc!==document && host.MutationObserver){localObserver=new host.MutationObserver(schedule);localObserver.observe(doc.body,{childList:true,subtree:true});}
        documents.set(doc,()=>{
            doc.removeEventListener('pointerup',selected);doc.removeEventListener('dblclick',double);
            doc.removeEventListener('keydown',escape);doc.removeEventListener('pointerdown',outside,true);
            doc.removeEventListener('load',schedule,true);localObserver?.disconnect();localStyle?.remove();
        });
    }
    function decorate(doc) {
        for (const image of doc.querySelectorAll?.('img.avs-chat-inline-art[data-avs-art-id]') ?? []) {
            const known=decorations.get(image);
            if(known?.frame===image.parentNode)continue;
            if(known){known.more.onclick=null;known.frame.remove();decorations.delete(image);}
            const old=image.closest?.('.avs-inline-image-tools');
            if(old?.parentNode){old.parentNode.insertBefore(image,old);old.remove();}
            const frame=doc.createElement('span'),more=doc.createElement('button');
            frame.className='avs-inline-image-tools';
            more.className='avs-inline-menu-button';more.type='button';more.textContent='⋯';
            more.setAttribute('aria-label','正文配图操作');more.title='重画、修改、查看参数或移除';
            image.parentNode?.insertBefore(frame,image);frame.append(image,more);
            more.onclick=event=>{event.preventDefault();event.stopPropagation();try{imageMenu(image,doc);}catch(error){fail(error);}};
            decorations.set(image,{frame,more});
        }
    }
    function scan() {
        scanPending=false;if(disposed)return;
        for(const [image,{more}]of decorations)if(image.isConnected===false){more.onclick=null;decorations.delete(image);}
        decorate(document);
        for (const [frame,record] of frames) {
            let current;try{current=frame.contentDocument;}catch{}
            if(frame.isConnected===false || current!==record.document){documents.get(record.document)?.();documents.delete(record.document);frame.removeEventListener('load',record.load);frames.delete(frame);}
        }
        for (const frame of document.querySelectorAll?.('#chat iframe') ?? []) {
            if (frame.closest?.('[hidden],[aria-hidden="true"]')) continue;
            let child;try{child=frame.contentDocument;if(!child?.body)continue;void child.location?.href;}catch{continue;}
            attachDocument(child);decorate(child);
            if(!frames.has(frame)){
                const load=()=>schedule();frame.addEventListener('load',load);frames.set(frame,{document:child,load});
            }
        }
    }
    function schedule() {
        if(scanPending||disposed)return;scanPending=true;
        (host.queueMicrotask ?? globalThis.queueMicrotask)(scan);
    }
    function bind() {
        if(bound||disposed)return;bound=true;
        style=document.createElement('style');style.textContent=`
.avs-inline-image-tools{display:inline-block;position:relative;max-width:100%;vertical-align:middle}.avs-inline-image-tools>.avs-chat-inline-art{display:block;max-width:100%}.avs-inline-menu-button{position:absolute;top:8px;right:8px;min-width:44px;min-height:44px;border:1px solid #b9deee;border-radius:14px;background:#f5fcffed;color:#194b69;font-size:24px;cursor:pointer}.avs-inline-popup{position:fixed;z-index:2147483645;max-width:min(300px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;border:1px solid #b8dce9;border-radius:16px;background:#f5fcff;color:#153e58;box-shadow:0 8px 36px #153f553d;padding:8px;font:15px/1.4 sans-serif}.avs-inline-popup p{margin:6px 8px 8px;font-size:13px;white-space:normal}.avs-inline-popup button{display:block;width:100%;min-height:44px;text-align:left;border:0;border-radius:10px;background:transparent;color:inherit;padding:8px 12px;font:inherit;cursor:pointer}.avs-inline-popup button:hover,.avs-inline-popup button:focus-visible{background:#d9f0fc;outline:2px solid #70c3e5}`;
        document.head.append(style);attachDocument(document);scan();
        if(host.MutationObserver){observer=new host.MutationObserver(schedule);observer.observe(document.querySelector('#chat')??document.body,{childList:true,subtree:true});}
    }
    return {bind,showSelection(index,text,options={}){try{return selectionMenu(index,text,options);}catch(error){fail(error);return null;}},
        refresh:schedule,close,dispose(){
            disposed=true;observer?.disconnect();close();style?.remove();
            for(const remove of documents.values())remove();documents.clear();
            for(const [frame,{load}]of frames)frame.removeEventListener('load',load);frames.clear();
            for(const [image,{frame,more}]of decorations){more.onclick=null;if(image.parentNode===frame&&frame.parentNode)frame.parentNode.insertBefore(image,frame);frame.remove();}
            decorations.clear();
        }};
}
