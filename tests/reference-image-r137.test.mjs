import assert from 'node:assert/strict';
import test from 'node:test';
import {webcrypto,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fingerprintReference,REFERENCE_IMAGE_MAX_BYTES} from '../src/reference-image.js';

const blob=()=>new Blob(['unchanged reference PNG bytes'],{type:'image/png'});
const hash=()=>createHash('sha256').update('unchanged reference PNG bytes').digest('hex');
test('unchanged original receives an actual SHA-256 digest and a matching history fingerprint is retained',async()=>{
    const original=blob();
    assert.equal(await fingerprintReference(original,webcrypto),hash());
    assert.equal(await fingerprintReference(original,webcrypto,hash().toUpperCase()),hash());
    assert.equal(await original.text(),'unchanged reference PNG bytes');
});
test('changed original is rejected instead of silently using a same-ID replacement',async()=>{
    await assert.rejects(fingerprintReference(new Blob(['replacement']),webcrypto,hash()),/已被替换/);
});
test('without WebCrypto new work can proceed unhashed but verified historical work explicitly stops',async()=>{
    assert.equal(await fingerprintReference(blob(),undefined),null);
    assert.equal(await fingerprintReference(blob(),{}),null);
    await assert.rejects(fingerprintReference(blob(),{},hash()),/无法核对历史原图/);
});
test('only a nonempty native Blob or File within 16 MiB is accepted',async()=>{
    for(const input of [null,undefined,{},new Uint8Array([1]),{size:8,arrayBuffer:async()=>new ArrayBuffer(8)},new Blob([])])
        await assert.rejects(fingerprintReference(input,webcrypto),/Blob|为空/);
    await assert.rejects(fingerprintReference(new Blob([new Uint8Array(REFERENCE_IMAGE_MAX_BYTES+1)]),webcrypto),/16 MiB/);
    const file=new File(['file content'],'source.png',{type:'image/png'});
    assert.equal((await fingerprintReference(file,webcrypto)).length,64);
});
test('malformed historical fingerprints are rejected before any hash operation',async()=>{
    let calls=0;
    for(const expected of ['',false,123,[],{},'not-a-digest'])
        await assert.rejects(fingerprintReference(blob(),{subtle:{digest:async()=>{calls++;}}},expected),/指纹格式无效/);
    assert.equal(calls,0);
});
test('already aborted or interrupted reads never start a digest operation',async()=>{
    let calls=0;const crypto={subtle:{digest:async()=>{calls++;return new ArrayBuffer(32);}}};
    const before=new AbortController();before.abort();
    await assert.rejects(fingerprintReference(blob(),crypto,undefined,before.signal),{name:'AbortError'});
    const during=new AbortController(),pending=fingerprintReference(blob(),crypto,undefined,during.signal);during.abort();
    await assert.rejects(pending,{name:'AbortError'});
    assert.equal(calls,0);
});
test('abort during hashing is propagated rather than turned into a hash error',async()=>{
    const controller=new AbortController();
    await assert.rejects(fingerprintReference(blob(),{subtle:{digest:async()=>{controller.abort();return new ArrayBuffer(32);}}},undefined,controller.signal),{name:'AbortError'});
});
test('failed or malformed digest output cannot become a fabricated original fingerprint',async()=>{
    await assert.rejects(fingerprintReference(blob(),{subtle:{digest:async()=>{throw Error('unavailable');}}}),/无法计算画风原图指纹/);
    await assert.rejects(fingerprintReference(blob(),{subtle:{digest:async()=>new ArrayBuffer(4)}}),/无法计算有效/);
});
test('comic generation baseline retains original fingerprint, reference role and the native transport snapshot',()=>{
    const source=readFileSync(new URL('../src/comic-view.js',import.meta.url),'utf8');
    const a=source.indexOf('function generationBaseline('),b=source.indexOf('\nfunction sourceScope(',a);
    assert(a>=0&&b>a);
    const baseline=new Function(source.slice(a,b)+';return generationBaseline;')();
    const value={model:'gemini-nano-banana-2.1',imageProtocol:'gemini',requestStyle:{reference:true,imageId:'image-original'},
        referenceSettings:{sendOriginal:true},referenceImageHash:hash(),referenceUsage:{method:'image-input',style:true},
        referenceTransport:{method:'generateContent'},nativeOptions:{transport:'generateContent'},blob:new Blob(['generated'])};
    const saved=baseline(value);
    assert.equal(saved.referenceImageHash,hash());assert.deepEqual(saved.referenceUsage,value.referenceUsage);
    assert.deepEqual(saved.referenceTransport,value.referenceTransport);assert.deepEqual(saved.nativeOptions,{transport:'generateContent'});
    assert.equal(saved.blob,undefined,'the comic baseline stores settings, not generated image bytes');
});
