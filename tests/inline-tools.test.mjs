import assert from 'node:assert/strict';
import test from 'node:test';
import {archiveScope} from '../src/identity.js';
import {guardChatScroll,persistChatArt,renderChatArt} from '../src/chat-art.js';
import {createInlineTools,resolveInlineSelection} from '../src/inline-tools.js';

test('inline selection maps only a unique exact source range, including formatting-only display changes',()=>{
    const source={visualText:'她回头。\n她佩着**银色耳饰**，捧起 &amp; 放下茶杯。\n远处灯火明亮。'};
    const direct=resolveInlineSelection(source,'她回头。');
    assert.deepEqual(direct,{start:0,end:4,text:'她回头。'});
    const displayed=resolveInlineSelection(source,'她佩着银色耳饰，捧起 & 放下茶杯。');
    assert.equal(displayed.text,'她佩着**银色耳饰**，捧起 &amp; 放下茶杯。');
    assert.equal(source.visualText.slice(displayed.start,displayed.end),displayed.text);
    const wide=resolveInlineSelection({visualText:'前😀后\n\n下一行。'},'前😀后 下一行。');
    assert.equal(wide.text,'前😀后\n\n下一行。');
    assert.throws(()=>resolveInlineSelection({visualText:'重复。\n重复。'},'重复。'),/重复.*上下文/);
    assert.throws(()=>resolveInlineSelection({visualText:'**重复**。\n__重复__。'},'重复。'),/重复/);
    assert.throws(()=>resolveInlineSelection(source,'她戴着金色项链。'),/无法精确对应/);
    assert.throws(()=>resolveInlineSelection(source,'……'),/正文文字/);
});

function scrollingHost() {
    let anchorTop=30, disconnected=0,nextTimer=0;
    const events=new Map(),timers=new Map(),frames=new Map();
    const anchor={getAttribute:()=> '7',getBoundingClientRect:()=>({top:anchorTop,bottom:anchorTop+90})};
    const chat={scrollHeight:2000,clientHeight:500,scrollTop:500,isConnected:true,
        getBoundingClientRect:()=>({top:10}),querySelectorAll:()=>[anchor],querySelector:()=>anchor,
        addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:(name,fn)=>{if(events.get(name)===fn)events.delete(name);}};
    const host={document:{querySelector:()=>chat},
        setTimeout:(fn,delay)=>{const id=++nextTimer;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
        requestAnimationFrame:fn=>{const id=++nextTimer;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id),
        ResizeObserver:class{constructor(fn){this.fn=fn;}observe(){}disconnect(){disconnected++;}},
        MutationObserver:class{constructor(fn){this.fn=fn;}observe(){}disconnect(){disconnected++;}}};
    return {host,chat,events,timers,frames,get disconnected(){return disconnected;},move:delta=>{anchorTop+=delta;}};
}
test('chat rebuilding keeps the visible anchor, releases observers after user input, and does not pin the bottom',()=>{
    const f=scrollingHost();
    const stop=guardChatScroll(f.host);f.move(80);
    [...f.frames.values()][0]();assert.equal(f.chat.scrollTop,580);
    assert.equal(f.events.size,5);
    f.events.get('wheel')();assert.equal(f.events.size,0);assert.equal(f.timers.size,0);assert.equal(f.disconnected,2);
    stop();assert.equal(f.disconnected,2);
    const bottom=scrollingHost();bottom.chat.scrollTop=1500;
    guardChatScroll(bottom.host);assert.equal(bottom.timers.size,0);assert.equal(bottom.frames.size,0);
});
test('scroll guards replace old guards and have a bounded lifetime',()=>{
    const f=scrollingHost();
    guardChatScroll(f.host);const previous=f.host.__AVS_CHAT_SCROLL_GUARD__;
    guardChatScroll(f.host);assert.notEqual(f.host.__AVS_CHAT_SCROLL_GUARD__,previous);assert.equal(f.disconnected,2);
    [...f.timers.values()].find(timer=>timer.delay===4500).fn();
    assert.equal(f.host.__AVS_CHAT_SCROLL_GUARD__,undefined);assert.equal(f.disconnected,4);
});
test('verified insertion starts reading-position protection immediately before host rerender',async()=>{
    const f=scrollingHost(),message={mes:'正文。',extra:{},swipe_id:0};
    const ctx={characterId:2,chatId:'chapter',chat:[message],saveChat:async()=>{},updateMessageBlock(){
        assert.equal(typeof f.host.__AVS_CHAT_SCROLL_GUARD__,'function');f.move(60);
    }};
    await persistChatArt(()=>ctx,{index:0,message,scope:archiveScope(ctx),raw:message.mes,swipe:0},()=>[{id:'a'}],async()=>{},f.host);
    [...f.frames.values()][0]();assert.equal(f.chat.scrollTop,560);
});

function matches(element,query) {
    if(query.includes(','))return query.split(',').some(part=>matches(element,part.trim()));
    if(query==='[hidden]')return !!element.hidden;
    if(query==='[aria-hidden="true"]')return element.attributes['aria-hidden']==='true';
    if(query==='.mes[mesid]')return element.className.split(' ').includes('mes')&&Object.hasOwn(element.attributes,'mesid');
    if(query==='img.avs-chat-inline-art[data-avs-art-id]')return element.tagName==='IMG'&&element.className==='avs-chat-inline-art'&&!!element.dataset.avsArtId;
    if(query.startsWith('.'))return element.className.split(' ').includes(query.slice(1));
    return element.tagName===query.toUpperCase();
}
class Element {
    constructor(tag){this.tagName=tag.toUpperCase();this.nodeType=1;this.children=[];this.attributes={};this.dataset={};this.style={};this.className='';this.listeners=new Map();this._text='';}
    get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
    set textContent(value){this._text=String(value);this.children=[];}
    setAttribute(key,value){this.attributes[key]=value;}
    getAttribute(key){return this.attributes[key]??null;}
    addEventListener(key,value){this.listeners.set(key,value);}
    removeEventListener(key,value){if(this.listeners.get(key)===value)this.listeners.delete(key);}
    append(...children){for(const child of children){child.remove?.();child.parentNode=child.parentElement=this;this.children.push(child);}}
    insertBefore(child,before){child.remove?.();const index=this.children.indexOf(before);this.children.splice(index<0?this.children.length:index,0,child);child.parentNode=child.parentElement=this;}
    remove(){const parent=this.parentNode;if(parent){parent.children=parent.children.filter(child=>child!==this);this.parentNode=this.parentElement=null;}}
    closest(query){for(let current=this;current;current=current.parentElement)if(matches(current,query))return current;return null;}
    querySelectorAll(query){return this.children.flatMap(child=>[...(matches(child,query)?[child]:[]),...child.querySelectorAll(query)]);}
    querySelector(query){return this.querySelectorAll(query)[0]??null;}
    contains(node){for(let current=node;current;current=current.parentElement)if(current===this)return true;return false;}
    getBoundingClientRect(){return {left:10,top:20,width:220,height:140};}
    focus(){}
    cloneNode(){const copy=new Element(this.tagName);copy.className=this.className;copy.attributes={...this.attributes};copy._text=this._text;copy.append(...this.children.map(child=>child.cloneNode()));return copy;}
}
function viewFixture({iframe=false}={}) {
    const body=new Element('body'),head=new Element('head'),chat=new Element('div'),messageNode=new Element('div'),story=new Element('div'),paragraph=new Element('p');
    messageNode.className='mes';messageNode.setAttribute('mesid','1');story.className='mes_text';paragraph.textContent='月婵将茶杯放在窗边。';
    body.append(chat);chat.append(messageNode);messageNode.append(story);story.append(paragraph);
    const listeners=new Map();
    const doc={body,head,createElement:tag=>new Element(tag),querySelector:query=>query==='#chat'?chat:body.querySelector(query),
        querySelectorAll:query=>query==='#chat iframe'?body.querySelectorAll('iframe'):body.querySelectorAll(query),
        addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}};
    const message={mes:paragraph.textContent,name:'AI',swipe_id:0,extra:{avsInlineArt:[{id:'photo-one',asset:'image:one',path:'/user/images/AVS/avs-one.png',label:'窗边月婵'}]}};
    const ctx={characterId:1,chatId:'chapter',chat:[{mes:'用户问题',is_user:true},message]};
    const calls=[],errors=[],host={document:doc,innerWidth:360,innerHeight:760,queueMicrotask:queueMicrotask};doc.defaultView=host;
    let selection;host.getSelection=()=>selection;
    const image=new Element('img');image.className='avs-chat-inline-art';image.dataset.avsArtId='photo-one';image.src='/user/images/AVS/avs-one.png';paragraph.append(image);
    const tools=createInlineTools({host,context:()=>ctx,onSelect:value=>calls.push(['select',value]),onImageAction:value=>calls.push(['image',value]),onError:error=>errors.push(error.message)});
    const popup=()=>body.querySelector('.avs-inline-popup');
    const click=async button=>button.onclick({preventDefault(){},stopPropagation(){}});
    return {host,doc,ctx,message,paragraph,image,story,body,head,listeners,tools,calls,errors,popup,click,
        selection(text){selection={isCollapsed:false,anchorNode:paragraph,focusNode:paragraph,toString:()=>text};}};
}
test('selecting story text opens local actions and only an explicit action calls the drawing callback',async()=>{
    const f=viewFixture();f.tools.bind();f.selection('月婵将茶杯放在窗边。');
    f.listeners.get('pointerup')({target:f.paragraph,clientX:60,clientY:120});
    assert(f.popup());assert.equal(f.calls.length,0);
    await f.click(f.popup().children.find(child=>child.textContent==='加入待画清单'));
    assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'select');assert.equal(f.calls[0][1].index,1);assert.equal(f.calls[0][1].queue,true);
    assert.equal(f.calls[0][1].passage.text,'月婵将茶杯放在窗边。');assert.equal(f.popup(),null);
    f.tools.dispose();assert.equal(f.listeners.size,0);assert.equal(f.head.children.length,0);
});
test('a stale selection refuses to dispatch after swipe or chat changes and ambiguous text is never guessed',async()=>{
    const f=viewFixture();f.tools.bind();f.tools.showSelection(1,f.message.mes);
    f.message.swipe_id=1;await f.click(f.popup().children.find(child=>child.textContent==='画这段'));
    assert.equal(f.calls.length,0);assert.match(f.errors.at(-1),/版本已变化/);
    f.message.swipe_id=0;f.tools.showSelection(1,f.message.mes);f.ctx.chatId='another';
    await f.click(f.popup().children.find(child=>child.textContent==='画这段'));assert.equal(f.calls.length,0);
    f.ctx.chatId='chapter';f.message.mes+='\n'+f.message.mes;
    assert.equal(f.tools.showSelection(1,'月婵将茶杯放在窗边。'),null);assert.match(f.errors.at(-1),/重复/);
    f.tools.dispose();
});
test('trusted inline image menus return the current saved entry and reject changes before dispatch',async()=>{
    const f=viewFixture();f.tools.bind();
    const more=f.body.querySelector('.avs-inline-menu-button');assert(more);assert.equal(f.calls.length,0);
    await f.click(more);assert(f.popup());
    await f.click(f.popup().children.find(child=>child.textContent==='查看出图参数'));
    assert.equal(f.calls[0][0],'image');assert.equal(f.calls[0][1].action,'params');assert.strictEqual(f.calls[0][1].entry,f.message.extra.avsInlineArt[0]);
    await f.click(more);f.message.extra.avsInlineArt=[];
    await f.click(f.popup().children.find(child=>child.textContent==='重画这张'));
    assert.equal(f.calls.length,1);assert.match(f.errors.at(-1),/配图已变化/);f.tools.dispose();
});
test('double-click opens paragraph actions without generating or altering the raw message',()=>{
    const f=viewFixture(),raw=f.message.mes;f.tools.bind();
    f.listeners.get('dblclick')({target:f.paragraph,clientX:10,clientY:20});
    assert(f.popup());assert.equal(f.calls.length,0);assert.equal(f.message.mes,raw);
    f.listeners.get('keydown')({key:'Escape'});assert.equal(f.popup(),null);f.tools.dispose();
});
test('a readable same-origin iframe maps back to its actual parent message and releases its listeners',async()=>{
    const f=viewFixture(),owner=f.story.parentElement,frame=new Element('iframe');
    f.story.remove();owner.append(frame);frame.isConnected=true;
    const body=new Element('body'),head=new Element('head'),listeners=new Map();body.append(f.story);
    const child={body,head,location:{href:'about:srcdoc'},createElement:tag=>new Element(tag),
        querySelectorAll:query=>body.querySelectorAll(query),addEventListener:(key,value)=>listeners.set(key,value),
        removeEventListener:(key,value)=>{if(listeners.get(key)===value)listeners.delete(key);}};
    child.defaultView={frameElement:frame,getSelection:()=>f.host.getSelection()};frame.contentDocument=child;
    f.tools.bind();assert.equal(head.children.length,1);
    listeners.get('dblclick')({target:f.paragraph,clientX:20,clientY:30});
    assert(f.popup());assert.equal(f.calls.length,0);
    await f.click(f.popup().children.find(child=>child.textContent==='画这段'));
    assert.equal(f.calls[0][1].index,1);assert.equal(f.calls[0][1].passage.text,f.message.mes);
    f.tools.dispose();assert.equal(head.children.length,0);assert.equal(listeners.size,0);assert.equal(frame.listeners.size,0);
});
test('inaccessible iframe documents are skipped without guessing at private frontend text',()=>{
    const f=viewFixture(),frame=new Element('iframe');
    Object.defineProperty(frame,'contentDocument',{get(){throw Error('cross-origin');}});f.story.append(frame);
    f.tools.bind();assert.equal(f.calls.length,0);assert.deepEqual(f.errors,[]);f.tools.dispose();
});
test('inline image tools do not dispatch for spoofed image URLs and unmount cleanly for an extension update',async()=>{
    const f=viewFixture();f.tools.bind();const more=f.body.querySelector('.avs-inline-menu-button');
    f.image.src='https://other.test/user/images/AVS/avs-one.png';await f.click(more);
    assert.equal(f.popup(),null);assert.match(f.errors.at(-1),/记录不一致/);assert.equal(f.calls.length,0);
    f.tools.dispose();assert.equal(more.onclick,null);assert.strictEqual(f.image.parentElement,f.paragraph);
    assert.equal(f.body.querySelector('.avs-inline-menu-button'),null);
});
