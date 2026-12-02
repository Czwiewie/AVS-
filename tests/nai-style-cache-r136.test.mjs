import assert from 'node:assert/strict';
import test from 'node:test';
import {webcrypto} from 'node:crypto';
import {createNaiStyleCache} from '../src/nai-style-cache.js';
import {NAI_REFERENCE_PREPROCESS_VERSION} from '../src/nai-reference.js';

const encoded=value=>Buffer.from(value).toString('base64');
function setup(overrides={}) {
    const sources=new Map([['a',new Blob(['original-a'],{type:'image/png'})],['b',new Blob(['original-b'],{type:'image/png'})],['c',new Blob(['original-c'],{type:'image/png'})]]);
    const reads=[],calls=[];
    const cache=createNaiStyleCache({readImage:async id=>{reads.push(id);return sources.get(id);},
        prepare:async(blob,v5,options)=>{calls.push({blob,v5,options});return encoded(await blob.text()+':'+v5+':'+options.fit+':'+options.background);},
        crypto:webcrypto,...overrides});
    return {sources,reads,calls,cache};
}
const opts={v5:false};

test('identical source bytes reuse local PNG work after rereading storage, without changing the original',async()=>{
    const {sources,reads,calls,cache}=setup();const original=sources.get('a');
    const a=await cache.prepare('a',opts),b=await cache.prepare('a',opts);
    assert.equal(a.cached,false);assert.equal(b.cached,true);assert.equal(a.sourceHash,b.sourceHash);assert.equal(a.sourceHash.length,64);
    assert.equal(a.preprocessVersion,NAI_REFERENCE_PREPROCESS_VERSION);assert.equal(a.naiData,b.naiData);
    assert.equal(calls.length,1);assert.deepEqual(reads,['a','a']);assert.equal(calls[0].blob,original);
    assert.equal(await original.text(),'original-a');assert.equal(original.type,'image/png');
    assert.deepEqual(calls[0].options,{purpose:'style',fit:'contain',background:'#000000'});
});

test('replacing or deleting an image id cannot return its old cached derivative',async()=>{
    const {cache,sources,calls}=setup();const old=await cache.prepare('a',opts);
    sources.set('a',new Blob(['replacement-a'],{type:'image/png'}));const changed=await cache.prepare('a',opts);
    assert.equal(changed.cached,false);assert.notEqual(changed.sourceHash,old.sourceHash);assert.notEqual(changed.naiData,old.naiData);
    sources.delete('a');await assert.rejects(cache.prepare('a',opts),/原图不存在/);assert.equal(calls.length,2);
});

test('equal bytes under different ids share a derivative, while model, fit and background remain isolated',async()=>{
    const {cache,sources,calls}=setup();sources.set('alias',new Blob(['original-a'],{type:'image/png'}));
    await cache.prepare('a',opts);assert.equal((await cache.prepare('alias',opts)).cached,true);
    for(const options of [{v5:true},{v5:true,fit:'cover'},{v5:true,fit:'cover',background:'#fff'}]){
        assert.equal((await cache.prepare('a',options)).cached,false);
    }
    assert.equal(calls.length,4);
    assert.equal((await cache.prepare('a',{v5:true,fit:'cover',background:'#ffffff'})).cached,true,'equivalent background spelling must share work');
    await assert.rejects(cache.prepare('a',{v5:true,purpose:'character'}),/仅用于/);
});

test('version is part of the derivative contract and cache reset invalidates prepared data',async()=>{
    const a=setup({version:'before'}),b=setup({version:'after'});
    assert.equal((await a.cache.prepare('a',opts)).preprocessVersion,'before');
    assert.equal((await b.cache.prepare('a',opts)).preprocessVersion,'after');
    a.cache.clear();assert.equal((await a.cache.prepare('a',opts)).cached,false);assert.equal(a.calls.length,2);
});

test('LRU refresh and count limits evict the least recently used derivative',async()=>{
    const {cache,calls}=setup({limit:2});
    await cache.prepare('a',opts);await cache.prepare('b',opts);await cache.prepare('a',opts);await cache.prepare('c',opts);
    assert.equal((await cache.prepare('a',opts)).cached,true);
    assert.equal((await cache.prepare('b',opts)).cached,false);assert.equal(calls.length,4);
});

test('byte budget evicts entries and oversized derivatives are returned without retention',async()=>{
    const data=encoded('some PNG bytes');let calls=0;
    const {cache}=setup({maxBytes:data.length*2,prepare:async()=>{calls++;return data;}});
    await cache.prepare('a',opts);await cache.prepare('b',opts);assert.equal((await cache.prepare('a',opts)).cached,false);assert.equal(calls,3);
    const huge=setup({maxBytes:2});await huge.cache.prepare('a',opts);await huge.cache.prepare('a',opts);assert.equal(huge.calls.length,2);
});

test('missing WebCrypto disables retention but still requires the original on every request',async()=>{
    const {cache,sources,calls,reads}=setup({crypto:null});
    const a=await cache.prepare('a',opts),b=await cache.prepare('a',opts);
    assert.equal(a.sourceHash,null);assert.equal(a.cached,false);assert.equal(b.cached,false);assert.equal(calls.length,2);
    sources.delete('a');await assert.rejects(cache.prepare('a',opts),/原图不存在/);assert.equal(reads.length,3);
});

test('read and processing failures are explicit and cannot populate the cache',async()=>{
    let fail=true,calls=0;const {cache}=setup({prepare:async()=>{calls++;if(fail)throw Error('decoder failed');return encoded('png');}});
    await assert.rejects(cache.prepare('a',opts),/decoder failed/);fail=false;assert.equal((await cache.prepare('a',opts)).cached,false);assert.equal(calls,2);
    const bad=setup({prepare:async()=> 'data:image/png;base64,AAAA'});await assert.rejects(bad.cache.prepare('a',opts),/有效的图片编码/);
    const lost=setup({readImage:async()=>{throw Error('storage failed');}});await assert.rejects(lost.cache.prepare('a',opts),/storage failed/);
});

test('aborted requests before or during work never return or retain a derivative',async()=>{
    const first=setup(),stopped=new AbortController();stopped.abort(Error('stop early'));
    await assert.rejects(first.cache.prepare('a',opts,stopped.signal),/stop early/);assert.equal(first.reads.length,0);
    let release,started,calls=0;const ready=new Promise(resolve=>{started=resolve;});
    const state=setup({prepare:async()=>{calls++;if(calls>1)return encoded('next PNG');started();return new Promise(resolve=>{release=resolve;});}}),ctl=new AbortController();
    const pending=state.cache.prepare('a',opts,ctl.signal);await ready;ctl.abort(Error('stop decoding'));release(encoded('png'));
    await assert.rejects(pending,/stop decoding/);
    assert.equal((await state.cache.prepare('a',opts)).cached,false);
    assert.equal(calls,2,'cancelled derivative was not cached');
});

test('one cancelled concurrent caller cannot poison another caller or its cached result',async()=>{
    const waiters=[];let arrivals=0,notify;const all=new Promise(resolve=>{notify=resolve;});
    const {cache}=setup({prepare:async()=>{arrivals++;const result=new Promise(resolve=>waiters.push(resolve));if(arrivals===2)notify();return result;}});
    const ctl=new AbortController(),a=cache.prepare('a',opts,ctl.signal),b=cache.prepare('a',opts);
    await all;ctl.abort(Error('cancel one'));waiters[0](encoded('cancelled'));waiters[1](encoded('accepted'));
    await assert.rejects(a,/cancel one/);assert.equal((await b).naiData,encoded('accepted'));
    assert.equal((await cache.prepare('a',opts)).naiData,encoded('accepted'));
});

test('clearing in-flight work prevents it from repopulating the cache, and close rejects future use',async()=>{
    let release,notify;const started=new Promise(resolve=>{notify=resolve;});let calls=0;
    const {cache}=setup({prepare:async()=>{calls++;if(calls>1)return encoded('second');notify();return new Promise(resolve=>{release=resolve;});}});
    const pending=cache.prepare('a',opts);await started;cache.clear();release(encoded('first'));
    assert.equal((await pending).naiData,encoded('first'));
    assert.equal((await cache.prepare('a',opts)).cached,false);assert.equal(calls,2);
    cache.close();await assert.rejects(cache.prepare('a',opts),/已关闭/);
});

test('invalid configuration, source and preparation options fail before image generation',async()=>{
    for(const config of [{},{readImage:()=>{},prepare:()=>{},limit:-1},{readImage:()=>{},prepare:()=>{},maxBytes:NaN},{readImage:()=>{},prepare:()=>{},version:''}]){
        assert.throws(()=>createNaiStyleCache(config),/缺少|设置/);
    }
    const {cache,sources}=setup();
    for(const options of [undefined,null,[],{v5:'true'},{v5:true,fit:'stretch'},{v5:true,background:'red'}])await assert.rejects(cache.prepare('a',options),/设置/);
    await assert.rejects(cache.prepare('',opts),/已保存/);sources.set('empty',new Blob([]));await assert.rejects(cache.prepare('empty',opts),/为空/);
});
