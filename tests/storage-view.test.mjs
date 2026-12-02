import assert from 'node:assert/strict';
import test from 'node:test';
import {createStorageView,storageMarkup} from '../src/storage-view.js';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const archive={format:'avs-workshop-backup',version:1,settings:{styles:[{id:'s',name:'silk',imageId:'picture'}],automaticDrawing:{prepare:true,generate:true},storagePreferences:{retentionDays:7}},images:[{id:'picture',type:'image/png',data:png}]};
function fixture(){
    const fields=new Map(),field=name=>{if(!fields.has(name))fields.set(name,{value:'',hidden:false,textContent:'',disabled:false});return fields.get(name);};
    const calls=[],listeners=new Map();let stored={},accept=true,locked=false;
    const library={getStyleImage:async()=>new Blob([Buffer.from(png,'base64')],{type:'image/png'}),storageSummary:async()=>({images:3,comics:1,bytes:2048,referenceBytes:1024}),putStyleImages:async entries=>calls.push(['pixels',entries]),removeStyleImage:async()=>{},listMetadata:async()=>[{id:'old',kind:'image',date:10,managed:true}],cleanupHistory:async options=>{calls.push(['cleanup',options]);return {images:1,comics:0,bytes:1024};}};
    const host={document:{visibilityState:'visible',addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)},crypto:{randomUUID:()=> 'test'},setInterval:fn=>{calls.push(['interval',fn]);return 8;},clearInterval:id=>calls.push(['clear',id])};
    const view=createStorageView({host,field,library,settings:()=>stored,replaceSettings:value=>{stored=value;},save:()=>calls.push(['save']),
        confirm:async()=>accept,download:(blob,name)=>calls.push(['download',blob,name]),changed:change=>calls.push(['changed',change]),context:()=>({chat:[]}),busy:()=>locked});
    view.bind();
    return {view,field,calls,listeners,get settings(){return stored;},setSettings:value=>{stored=value;},confirm:value=>{accept=value;},lock:value=>{locked=value;}};
}

test('reading a valid backup only previews; confirmation cancellation does not write',async()=>{
    const f=fixture();
    await f.field('storageImport').onchange({target:{files:[{size:100,text:async()=>JSON.stringify(archive)}],value:'x'}});
    assert.equal(f.field('storageImportPreview').hidden,false);
    assert.deepEqual(f.settings,{});assert(!f.calls.some(call=>call[0]==='pixels'));
    f.field('storageImportMode').value='replace';f.confirm(false);
    await f.field('storageApply').onclick();assert.deepEqual(f.settings,{});
    f.confirm(true);await f.field('storageApply').onclick();
    assert.equal(f.settings.styles[0].imageId,'import-test');assert.equal(f.settings.automaticDrawing.generate,false);
    assert.equal(f.settings.storagePreferences.retentionDays,0);assert.equal(f.field('storageRetention').value,'0');
    assert(f.calls.findIndex(call=>call[0]==='pixels')<f.calls.findIndex(call=>call[0]==='save'));
    assert.deepEqual(f.calls.filter(call=>call[0]==='changed').map(call=>call[1]),[{settings:true}]);
    f.view.dispose();
});

test('clear only runs after explicit confirmation and protected body assets are forwarded',async()=>{
    const f=fixture();f.field('storageCleanupBefore').value='2026-12-01';f.field('storageCleanupKind').value='image';
    f.confirm(false);await f.field('storageCleanup').onclick();assert(!f.calls.some(call=>call[0]==='cleanup'));
    f.confirm(true);await f.field('storageCleanup').onclick();assert.equal(f.calls.filter(call=>call[0]==='cleanup').length,1);
    assert.match(f.field('storageStatus').textContent,/已清理 1 张插图/);f.view.dispose();
    assert.deepEqual(f.calls.filter(call=>call[0]==='changed').map(call=>call[1]),[{history:true}]);
});

test('automatic retention is off by default, cancellation keeps old preference and disposal clears listeners',async()=>{
    const f=fixture();await new Promise(resolve=>setImmediate(resolve));assert(!f.calls.some(call=>call[0]==='cleanup'));
    f.field('storageRetention').value='7';f.confirm(false);await f.field('storageRetention').onchange();
    assert.equal(f.settings.storagePreferences,undefined);assert.equal(f.field('storageRetention').value,'0');
    f.field('storageRetention').value='7';f.confirm(true);await f.field('storageRetention').onchange();
    await new Promise(resolve=>setTimeout(resolve,5));assert.equal(f.settings.storagePreferences.retentionDays,7);assert.equal(f.calls.filter(call=>call[0]==='cleanup').length,1);
    f.view.dispose();assert.equal(f.listeners.size,0);assert(f.calls.some(call=>call[0]==='clear'&&call[1]===8));
});

test('busy or disposed storage UI cannot mutate or export',async()=>{
    const f=fixture();f.lock(true);await f.field('storageExport').onclick();assert(!f.calls.some(call=>call[0]==='download'));
    f.lock(false);f.view.dispose();await f.field('storageExport').onclick();assert(!f.calls.some(call=>call[0]==='download'));
    const html=storageMarkup();assert.match(html,/data-field="storageImportPreview" hidden/);assert.match(html,/关闭自动清理/);
});
