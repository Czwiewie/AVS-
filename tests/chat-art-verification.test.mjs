import assert from 'node:assert/strict';
import test from 'node:test';
import {archiveScope} from '../src/identity.js';
import {createChatArtSaveVerifier,createChatArtView,makeChatArtAnchor,persistChatArt,resolveChatArtAnchor} from '../src/chat-art.js';

const blocks=texts=>texts.map(text=>({text}));
function fixture({group=false,fallbackId=false}={}) {
    const message={mes:'月婵走过长廊。',swipe_id:1,extra:{other:'keep'},
        swipe_info:[{extra:{other:'previous'}},{extra:{other:'active'}}]};
    const calls=[], ctx={chatId:fallbackId ? '' : 'chapter-1',getCurrentChatId:()=> 'chapter-1',
        characterId:group ? undefined : 2,groupId:group ? 'group-1' : null,chat:[message],
        characters:{2:{name:'月婵',avatar:'yue.png'}},getRequestHeaders:()=>({'X-CSRF-Token':'fixture'}),
        async saveChat(){calls.push('save');},updateMessageBlock(){calls.push('render');}};
    const target={scope:archiveScope(ctx),index:0,message,raw:message.mes,display:undefined,swipe:1};
    const entry={id:'one',asset:'image:one',path:'/user/images/AVS/avs-one.png',
        anchor:makeChatArtAnchor(blocks([message.mes]),0,0)};
    return {message,ctx,target,entry,calls};
}

test('new anchors retain selected identical paragraphs before edits and follow surrounding context after movement',()=>{
    const old=blocks(['A','相同旁白','X','相同旁白','B']);
    const anchor=makeChatArtAnchor(old,3,2);
    assert.equal(resolveChatArtAnchor(old,anchor),3);
    const changed=blocks(['新增一','新增二',...old.map(row=>row.text)]);
    assert.equal(resolveChatArtAnchor(changed,anchor),5);
    assert.equal(resolveChatArtAnchor(blocks(['A','相同旁白','X','相同旁白','changed']),anchor),-1);
    assert.equal(resolveChatArtAnchor(blocks(['相同旁白']),anchor),0);
    assert.equal(makeChatArtAnchor(blocks(['前😀后']),0,2).offset,1);
    assert.throws(()=>makeChatArtAnchor(old,4,2),/有效的正文位置/);
});

test('ambiguous repeated contexts after an edit are hidden, while old stored anchors keep compatibility',()=>{
    const old=blocks(['A','重复','B','A','重复','B']);
    const anchor=makeChatArtAnchor(old,4,0);
    assert.equal(resolveChatArtAnchor(old,anchor),4);
    assert.equal(resolveChatArtAnchor(blocks(['新增',...old.map(row=>row.text)]),anchor),-1);
    assert.equal(resolveChatArtAnchor(old,{block:4,text:'重复',offset:0}),4);
});

test('private and group chat saves are read back from the original target before reporting success',async()=>{
    for (const options of [{},{group:true},{fallbackId:true}]) {
        const {message,ctx,target,entry,calls}=fixture(options);
        const host={async fetch(url,request){
            calls.push('verify');
            assert.equal(url,options.group ? '/api/chats/group/get' : '/api/chats/get');
            assert.equal(request.method,'POST');
            assert.equal(request.credentials,'same-origin');
            assert.equal(request.cache,'no-store');
            assert.deepEqual(JSON.parse(request.body),options.group ? {id:'chapter-1'} :
                {ch_name:'月婵',file_name:'chapter-1',avatar_url:'yue.png'});
            return Response.json([{chat_metadata:{}},structuredClone(message)]);
        }};
        const verify=createChatArtSaveVerifier(host,ctx,target);
        await persistChatArt(()=>ctx,target,()=>[entry],verify);
        assert.deepEqual(calls,['save','verify','render']);
        assert.deepEqual(message.extra.avsInlineArt,[entry]);
        assert.deepEqual(message.swipe_info[1].extra.avsInlineArt,[entry]);
        assert.deepEqual(message.swipe_info[0].extra,{other:'previous'});
        await persistChatArt(()=>ctx,target,()=>[],verify);
        assert.deepEqual(message.extra.avsInlineArt,[]);
    }
});

test('a swallowed host save failure is detected by read-back and rolls back only this attempted change',async()=>{
    const {message,ctx,target,entry,calls}=fixture();
    const original=structuredClone(message), oldExtra=message.extra,oldSwipe=message.swipe_info[1].extra;
    const verify=createChatArtSaveVerifier({fetch:async()=>Response.json([{chat_metadata:{}},original])},ctx,target);
    await assert.rejects(persistChatArt(()=>ctx,target,()=>[entry],verify),/未成功保存.*已撤回/);
    assert.equal(message.extra,oldExtra);
    assert.equal(message.swipe_info[1].extra,oldSwipe);
    assert.deepEqual(calls,['save']);
});

test('read-back checks active swipe metadata and rejects old or unrelated reply versions',async()=>{
    for (const corrupt of [row=>{row.swipe_id=0;},row=>{row.mes='另一版本';},
        row=>{delete row.swipe_info[1].extra.avsInlineArt;}]) {
        const {message,ctx,target,entry,calls}=fixture();
        const verify=createChatArtSaveVerifier({fetch:async()=>{
            const row=structuredClone(message);corrupt(row);return Response.json([{chat_metadata:{}},row]);
        }},ctx,target);
        await assert.rejects(persistChatArt(()=>ctx,target,()=>[entry],verify),/无法确认|未成功保存/);
        assert.deepEqual(calls,['save']);
    }
});

test('an uncertain read-back keeps the attempted entry and reports uncertainty without rendering success',async()=>{
    for (const response of [()=>{throw TypeError('network lost');},()=>new Response('',{status:503}),()=>Response.json({})]) {
        const {message,ctx,target,entry,calls}=fixture();
        const verify=createChatArtSaveVerifier({fetch:async()=>response()},ctx,target);
        await assert.rejects(persistChatArt(()=>ctx,target,()=>[entry],verify),error=>
            error.chatArtSaveUncertain===true && /无法确认正文配图是否已保存.*重新加载/.test(error.message));
        assert.deepEqual(message.extra.avsInlineArt,[entry]);
        assert.deepEqual(calls,['save']);
    }
});

test('chat save read-back has a bounded timeout and never treats timeout as success',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const {ctx,target,entry}=fixture();
    const verify=createChatArtSaveVerifier({fetch:(_url,request)=>new Promise((_resolve,reject)=>{
        request.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
    })},ctx,target);
    const pending=verify([entry]);
    t.mock.timers.tick(15000);
    await assert.rejects(pending,error=>error.chatArtSaveUncertain===true && /检查超时/.test(error.message));
});

test('save verification snapshots its original archive route and fails safely on unlocatable chats',async()=>{
    const {message,ctx,target,entry}=fixture();
    const urls=[];
    const verify=createChatArtSaveVerifier({fetch:async(url,request)=>{
        urls.push([url,JSON.parse(request.body)]);return Response.json([structuredClone(message)]);
    }},ctx,target);
    message.extra.avsInlineArt=[entry];message.swipe_info[1].extra.avsInlineArt=[entry];
    ctx.chatId='changed';ctx.characterId=9;
    await verify([entry]);
    assert.deepEqual(urls,[['/api/chats/get',{ch_name:'月婵',file_name:'chapter-1',avatar_url:'yue.png'}]]);
    assert.throws(()=>createChatArtSaveVerifier({},ctx,target),/聊天已切换/);
    ctx.chatId='chapter-1';ctx.characterId=2;delete ctx.characters[2].avatar;
    assert.throws(()=>createChatArtSaveVerifier({},ctx,target),/无法定位聊天存档/);
});

function viewFixture(onInserted) {
    class Control {
        value='';children=[];open=false;disabled=false;hidden=false;
        replaceChildren(...children){this.children=children;}
        append(...children){this.children.push(...children);}
        addEventListener(){}
        showModal(){this.open=true;}
        close(){this.open=false;}
    }
    const fields=new Map(),field=name=>{
        if (!fields.has(name)) fields.set(name,new Control());
        return fields.get(name);
    };
    const document={querySelector:()=>null,createElement(tag){
        if(tag!=='template') return new Control();
        const content={nodes:[]};
        return {content,set innerHTML(text){
            content.nodes=text.split('\n').map(data=>{
                const owner={closest:()=>null};
                return {nodeType:3,data,parentElement:{closest:query=>query.includes('blockquote') ? owner : null}};
            });
        }};
    },createTreeWalker(content){const next=content.nodes[Symbol.iterator]();return {nextNode:()=>next.next().value};}};
    const messages=[{name:'AI',mes:'第一段。\n第二段。',extra:{}},{name:'AI',mes:'后来的剧情。',extra:{}}];
    const calls=[];
    let hook,saved=structuredClone(messages),confirmation=true;
    const ctx={chatId:'chapter-1',characterId:2,groupId:null,characters:{2:{name:'月婵',avatar:'yue.png'}},chat:messages,
        getRequestHeaders:()=>({'X-CSRF-Token':'fixture'}),messageFormatter:{stage:{AFTER_MARKDOWN:1},addHook(fn){hook=fn;}},
        messageFormatting(text,_name,_system,_user,index){return hook(text,{messageId:index});},
        async saveChat(){calls.push('save');saved=structuredClone(messages);},updateMessageBlock(index){calls.push('render:'+index);}};
    const host={document,Option:class {constructor(text,value){this.text=text;this.value=value;}},
        FileReader:class {readAsDataURL(){this.result='data:image/png;base64,ZmFrZQ==';queueMicrotask(()=>this.onload());}},
        async fetch(url,options){
            calls.push(url);
            if(url==='/api/images/upload') {
                const {filename,format}=JSON.parse(options.body);
                return Response.json({path:'/user/images/AVS/'+filename+'.'+format});
            }
            if(url==='/api/chats/get') return Response.json([{chat_metadata:{}},...saved]);
            throw Error('Unexpected URL');
        }};
    const view=createChatArtView({host,field,context:()=>ctx,busy:()=>false,uniqueId:()=> 'test-id',
        confirm:async()=>confirmation,onInserted});
    view.bind();
    const asset=(kind='image')=>({label:kind==='comic' ? '漫画 · 第1页' : kind==='poster' ? '月婵海报' : '剧情插图',
        asset:kind+':fixture',floor:0,async load(){calls.push('load');return new Blob(['fake'],{type:'image/png'});}});
    return {view,field,ctx,calls,asset,host,setConfirmation(value){confirmation=value;}};
}
const settle=async()=>{for(let i=0;i<5;i++) await new Promise(resolve=>setImmediate(resolve));};

test('illustration, comic page and poster insertion open a position dialog and write only after explicit confirmation',async()=>{
    for(const kind of ['image','comic','poster']) {
        const f=viewFixture();
        f.view.open(f.asset(kind));
        assert.equal(f.field('chatArtDialog').open,true);
        assert.equal(f.field('chatArtFloor').value,'0');
        assert.deepEqual(f.calls,[]);
        f.field('chatArtBack').onclick();
        assert.deepEqual(f.calls,[]);
        assert.equal(f.ctx.chat[0].extra.avsInlineArt,undefined);
        f.view.open(f.asset(kind));
        f.field('chatArtBlock').value='1';f.field('chatArtBlock').onchange();
        f.field('chatArtPosition').value='before';
        f.field('chatArtInsert').onclick();await settle();
        assert.deepEqual(f.calls,['load','/api/images/upload','save','/api/chats/get','render:0']);
        const [entry]=f.ctx.chat[0].extra.avsInlineArt;
        assert.equal(entry.asset,kind+':fixture');
        assert.equal(entry.anchor.text,'第二段。');
        assert.equal(entry.anchor.offset,0);
        assert.equal(entry.anchor.context.version,1);
        assert.equal(f.ctx.chat[1].extra.avsInlineArt,undefined);
        assert.match(f.field('chatArtStatus').textContent,/已插入第 0 楼/);
        f.field('chatArtInsert').onclick();await settle();
        assert.equal(f.calls.filter(call=>call==='save').length,1);
        assert.match(f.field('chatArtStatus').textContent,/已插入所选位置/);
    }
});

test('the live insertion dialog rejects changed replies before loading or uploading an image',async()=>{
    for(const change of [ctx=>{ctx.chat[0].mes='正文已编辑。';},ctx=>{ctx.chat[0].swipe_id=1;},ctx=>{ctx.chatId='other-chat';}]) {
        const f=viewFixture();f.view.open(f.asset());change(f.ctx);
        f.field('chatArtInsert').onclick();await settle();
        assert.deepEqual(f.calls,[]);
        assert.match(f.field('chatArtStatus').textContent,/楼层或回复版本已变更/);
    }
});

test('opening a first-reply macro captures the version after the host formats and substitutes it',async()=>{
    const f=viewFixture(),format=f.ctx.messageFormatting;
    f.ctx.chat[0].mes='{{user}}走过长廊。';
    f.ctx.messageFormatting=(text,...args)=>{
        const rendered=text.replace('{{user}}','玩家');
        if(args[3]===0) f.ctx.chat[0].mes=rendered;
        return format(rendered,...args);
    };
    f.view.open(f.asset());
    assert.equal(f.field('chatArtText').value,'玩家走过长廊。');
    f.field('chatArtInsert').onclick();await settle();
    assert.match(f.field('chatArtStatus').textContent,/已插入第 0 楼/);
    assert.equal(f.ctx.chat[0].extra.avsInlineArt[0].anchor.text,'玩家走过长廊。');
});

test('removing an inserted picture also requires confirmation and verified saving',async()=>{
    const f=viewFixture();f.view.open(f.asset());
    f.field('chatArtInsert').onclick();await settle();
    const remove=()=>f.field('chatArtAttached').children[0].children[1];
    f.setConfirmation(false);remove().onclick();await settle();
    assert.equal(f.ctx.chat[0].extra.avsInlineArt.length,1);
    assert.equal(f.calls.filter(call=>call==='save').length,1);
    f.setConfirmation(true);remove().onclick();await settle();
    assert.deepEqual(f.ctx.chat[0].extra.avsInlineArt,[]);
    assert.equal(f.calls.filter(call=>call==='save').length,2);
    assert.equal(f.calls.filter(call=>call==='/api/chats/get').length,2);
    assert.match(f.field('chatArtStatus').textContent,/已从正文移除/);
});

test('an unconfirmed dialog write blocks blind resubmission until the chat is reloaded',async()=>{
    const f=viewFixture(),fetch=f.host.fetch;
    f.host.fetch=(url,options)=>url==='/api/chats/get' ? Promise.reject(TypeError('connection lost')) : fetch(url,options);
    f.view.open(f.asset());f.field('chatArtInsert').onclick();await settle();
    assert.match(f.field('chatArtStatus').textContent,/无法确认正文配图是否已保存/);
    assert.equal(f.field('chatArtInsert').disabled,true);
    const calls=f.calls.slice();
    f.field('chatArtInsert').onclick();await settle();
    assert.match(f.field('chatArtStatus').textContent,/尚未确认保存.*重新加载聊天/);
    assert.deepEqual(f.calls,calls);
    f.field('chatArtBack').onclick();f.view.open(f.asset());
    assert.equal(f.field('chatArtInsert').disabled,true);
    assert.match(f.field('chatArtStatus').textContent,/尚未确认保存/);
});

test('gallery insertion protection is marked only after the chat save is verified, with no loader in message metadata',async()=>{
    const marked=[];
    const f=viewFixture((image,entry,target)=>marked.push({image,entry,target,calls:f.calls.slice()}));
    const image=f.asset();f.view.open(image);assert.equal(marked.length,0);
    f.field('chatArtInsert').onclick();await settle();
    assert.equal(marked.length,1);assert.equal(marked[0].image.asset,image.asset);
    assert.equal(typeof marked[0].image.load,'function');assert.equal(marked[0].target.index,0);
    assert.deepEqual(marked[0].calls,['load','/api/images/upload','save','/api/chats/get','render:0']);
    assert.equal(Object.hasOwn(f.ctx.chat[0].extra.avsInlineArt[0],'load'),false);
    const failed=viewFixture(()=>marked.push('unexpected'));
    failed.host.fetch=(url,options)=>url==='/api/chats/get'?Promise.reject(Error('offline')):f.host.fetch(url,options);
    failed.view.open(failed.asset());failed.field('chatArtInsert').onclick();await settle();
    assert.equal(marked.length,1);
});

test('a failed optional gallery marker does not undo an already verified chat insertion',async()=>{
    const f=viewFixture(()=>{throw Error('gallery unavailable');});f.view.open(f.asset());
    f.field('chatArtInsert').onclick();await settle();
    assert.equal(f.ctx.chat[0].extra.avsInlineArt.length,1);
    assert.match(f.field('chatArtStatus').textContent,/已插入.*图库保护标记未能保存/);
});
