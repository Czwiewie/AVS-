import assert from 'node:assert/strict';
import test from 'node:test';
import {archiveScope} from '../src/identity.js';
import {chatArtBlocks,persistChatArt,renderChatArt,resolveChatArtAnchor} from '../src/chat-art.js';
import {workshopPanel} from '../src/panel.js';
import {SAMPLERS} from '../src/api.js';

test('exact paragraph matching rejects lost or ambiguous anchors',()=>{
    const entry={block:1,text:'目标段落',offset:2};
    const block=text=>({text});
    assert.equal(resolveChatArtAnchor([block('别的段落'),block('目标段落')],entry),1);
    assert.equal(resolveChatArtAnchor([block('目标段落'),block('别的段落')],entry),0);
    assert.equal(resolveChatArtAnchor(['目标段落','新增段落','目标段落'].map(block),entry),-1);
    assert.equal(resolveChatArtAnchor([block('编辑过的目标段落')],entry),-1);
    assert.equal(resolveChatArtAnchor([block('目标段落')],{...entry,offset:9}),-1);
});

function chatFixtureDom() {
    const parent={tagName:'P',nodeType:1,children:[],closest(query){return query.includes('blockquote') ? this : null;},
        insertBefore(child,reference){this.children.splice(this.children.indexOf(reference),0,child);}};
    function text(data) {
        return {data,nodeType:3,parentElement:parent,parentNode:parent,splitText(offset){
            const right=text(this.data.slice(offset));
            this.data=this.data.slice(0,offset);
            parent.children.splice(parent.children.indexOf(this)+1,0,right);
            return right;
        }};
    }
    const br={tagName:'BR',nodeType:1,closest:()=>null};
    parent.children.push(text('前😀后'),br,text('下一句'));
    const template={content:{},set innerHTML(_){},get innerHTML(){
        return parent.children.map(x=>x.data ?? (x.tagName==='BR' ? '<br>' : '<img src="'+x.src+'">')).join('');
    }};
    return {createElement(tag){return tag==='template'?template:{};},createTreeWalker(){
        const nodes=[parent,...parent.children],next=nodes[Symbol.iterator]();
        return {nextNode:()=>next.next().value};
    }};
}

test('the render pipeline inserts trusted media mid-paragraph and keeps textual order',()=>{
    const dom=chatFixtureDom();
    assert.deepEqual(chatArtBlocks(dom,'fixture').blocks.map(block=>block.text),['前😀后','下一句']);
    const at=(label,path,offset)=>({label,path,anchor:{block:0,text:'前😀后',offset}});
    const html=renderChatArt(dom,'fixture',[
        at('桥','/user/images/AVS/avs-one.png',2),
        at('月','user/images/AVS/avs-two.webp',4),
        at('非酒馆地址','https://external.test/image.png',0)
    ]);
    assert.equal(html,'前<img src="/user/images/AVS/avs-one.png">😀后<img src="/user/images/AVS/avs-two.webp"><br>下一句');
});

function saveFixture() {
    const message={mes:'原正文。',swipe_id:1,extra:{display_text:'显示文字。',existing:7},swipe_info:[
        {extra:{original:true}},{extra:{existing:7}}
    ]};
    const calls=[];
    const ctx={chatId:'chat',characterId:3,chat:[message],async saveChat(){calls.push('save');},
        updateMessageBlock(i,m){assert.equal(i,0);assert.equal(m,message);calls.push('render');}};
    const target={scope:archiveScope(ctx),index:0,message,raw:message.mes,display:message.extra.display_text,swipe:1};
    const image={id:'one',path:'/user/images/AVS/avs-one.png'};
    return {message,ctx,calls,target,image};
}

test('inserting and removing writes the active swipe and preserves raw text and other swipe metadata',async()=>{
    const {message,ctx,calls,target,image}=saveFixture();
    await persistChatArt(()=>ctx,target,entries=>[...entries,image]);
    assert.deepEqual(calls,['save','render']);
    assert.equal(message.mes,'原正文。');
    assert.equal(message.extra.display_text,'显示文字。');
    assert.deepEqual(message.extra.avsInlineArt,[image]);
    assert.deepEqual(message.swipe_info[1].extra.avsInlineArt,[image]);
    assert.deepEqual(message.swipe_info[0].extra,{original:true});
    await persistChatArt(()=>ctx,target,entries=>entries.filter(row=>row.id!=='one'));
    assert.deepEqual(message.extra.avsInlineArt,[]);
});

test('changed replies and failed writes leave each message version intact',async()=>{
    const {message,ctx,calls,target,image}=saveFixture();
    message.swipe_id=0;
    await assert.rejects(persistChatArt(()=>ctx,target,()=>[image]),/版本已变更/);
    assert.equal(calls.length,0);
    message.swipe_id=1;
    const extra=message.extra,swipe=message.swipe_info[1].extra;
    ctx.saveChat=async ()=>{throw Error('failed');};
    await assert.rejects(persistChatArt(()=>ctx,target,()=>[image]),/failed/);
    assert.equal(message.extra,extra);
    assert.equal(message.swipe_info[1].extra,swipe);
});

test('both galleries expose a user-controlled insertion dialog',()=>{
    const html=workshopPanel(SAMPLERS);
    assert.match(html,/data-field="insertHistoryArt"[^>]*>插入正文/);
    assert.match(html,/data-field="comicHistoryInsert"[^>]*>把本页插入正文/);
    for (const id of ['chatArtFloor','chatArtBlock','chatArtPosition','chatArtText','chatArtInsert','chatArtAttached']) {
        assert(html.includes('data-field="'+id+'"'));
    }
    assert.match(html,/value="cursor">在光标处/);
});
