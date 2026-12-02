import assert from 'node:assert/strict';
import test from 'node:test';
import {SEEDREAM_PROVIDER,SEEDREAM_PATH,seedreamBody,seedreamOptions,seedreamReferenceCapacity,seedreamSize} from '../src/seedream-provider.js';

const image={type:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII='};
const config=(model,extra={})=>({imageModel:model,seedreamAspect:'2:3',seedreamResolution:'2K',...extra});
const ids={v4:'doubao-seedream-4-0-260415',v45:'seedream-4-5-251128',lite:'seedream-5-0-lite-260128',
    pro:'doubao-seedream-5-0-pro-260628',flash:'dola-seedream-5-0-flash-260915',v55:'doubao-seedream-5-5-261028'};

test('Seedream lists verified China and BytePlus model IDs and uses their shared native endpoint',()=>{
    assert.equal(SEEDREAM_PROVIDER.base,'https://ark.cn-beijing.volces.com/api/v3');
    assert.equal(SEEDREAM_PATH,'/images/generations');
    for (const id of Object.values(ids)) assert(SEEDREAM_PROVIDER.models[id]);
    assert.equal(seedreamOptions(ids.v45).family,'4.5');
    assert.equal(seedreamOptions('doubao-seedream-5-0-260128').family,'5.0-lite');
    assert.equal(seedreamOptions('dola-seedream-5-5-261028').family,'5.5');
});

test('recommendations contain only the 12 currently documented live IDs; deprecated China IDs stay manual',()=>{
    const current=[
        'doubao-seedream-5-5-261028','doubao-seedream-5-0-pro-260628','doubao-seedream-5-0-flash-260915',
        'doubao-seedream-4-0-260415','doubao-seedream-4-0-20260415',
        'dola-seedream-5-5-261028','dola-seedream-5-0-pro-260628','dola-seedream-5-0-flash-260915',
        'seedream-5-0-260128','seedream-5-0-lite-260128','seedream-4-5-251128','seedream-4-0-250828'
    ];
    assert.deepEqual(Object.keys(SEEDREAM_PROVIDER.models).sort(),current.sort());
    for(const id of ['doubao-seedream-5-0-lite-260128','doubao-seedream-5-0-260128','doubao-seedream-4-5-251128','doubao-seedream-4-0-250828']) {
        assert(!Object.hasOwn(SEEDREAM_PROVIDER.models,id));
        assert(seedreamOptions(id).known);
    }
});

test('retired China IDs stop before official submission but remain available on explicit third-party endpoints',()=>{
    const original='  saved artist string :: original scene  ';
    for(const id of ['doubao-seedream-5-0-lite-260128','doubao-seedream-5-0-260128','doubao-seedream-4-5-251128','doubao-seedream-4-0-250828']) {
        for(const field of ['imageBase','seedreamBase']) {
            assert.throws(()=>seedreamBody(config(id,{[field]:'https://ark.cn-beijing.volces.com/api/v3'}),original),/该官方旧型号已下线，请选当前模型，原提示词不改写/);
        }
        const body=seedreamBody(config(id,{imageBase:'https://images.example.com/api/v3',seedreamBase:SEEDREAM_PROVIDER.base}),original);
        assert.equal(body.model,id);assert.equal(body.prompt,original);
    }
    assert.equal(seedreamBody(config(ids.v55,{imageBase:SEEDREAM_PROVIDER.base}),original).model,ids.v55);
});

test('every advertised Seedream resolution and ratio becomes an explicit valid bounded size',()=>{
    for(const id of Object.values(ids)) {
        const options=seedreamOptions(id);
        for(const aspect of options.aspects) for(const resolution of options.resolutions) {
            const [w,h]=seedreamSize(id,aspect,resolution).split('x').map(Number);
            assert(w*h>=options.minPixels && w*h<=options.maxPixels,id+' '+aspect+' '+resolution);
            assert(w<=4096 && h<=4096);
            const [a,b]=aspect.split(':').map(Number);assert(Math.abs(w/h-a/b)<0.025);
        }
    }
    assert.equal(seedreamSize(ids.v55,'2:3','2K'),'1664x2496');
    assert.throws(()=>seedreamSize(ids.pro,'2:3','4K'),/不支持/);
    assert.throws(()=>seedreamSize(ids.v45,'2:3','1K'),/不支持/);
});

test('4.x and Lite request exactly one non-streamed result without GPT or NAI controls',()=>{
    for(const id of [ids.v4,ids.v45,ids.lite]) {
        const body=seedreamBody({...config(id),n:4,scale:9,sampler:'k_euler',seed:22,quality:'high'},'  original artist format :: and scene  ');
        assert.equal(body.prompt,'  original artist format :: and scene  ');
        assert.equal(body.response_format,'b64_json');assert.equal(body.sequential_image_generation,'disabled');assert.equal(body.stream,false);
        for(const field of ['n','quality','sampler','seed','scale','negative_prompt','background','layer_decomposition','tools']) assert(!Object.hasOwn(body,field),field);
        if(id===ids.lite)assert.equal(body.output_format,'png');else assert.equal(body.output_format,undefined);
    }
});

test('5.5 Pro and Flash omit unsupported sequential/stream flags while asking for PNG data',()=>{
    for(const id of [ids.v55,ids.pro,ids.flash]) {
        const body=seedreamBody(config(id),'new scene');
        assert.equal(body.output_format,'png');assert.equal(body.response_format,'b64_json');
        for(const field of ['stream','sequential_image_generation','sequential_image_generation_options','n'])assert(!Object.hasOwn(body,field),field);
    }
});

test('references travel in the same JSON generation call as ordered data URLs',()=>{
    assert.equal(seedreamReferenceCapacity(ids.v55),4);
    const original=[{image:{...image},subject:1},{...image}];
    const body=seedreamBody(config(ids.v55),'subject 1 then style image',original);
    assert.deepEqual(body.image,[`data:image/png;base64,${image.data}`,`data:image/png;base64,${image.data}`]);
    assert.equal(seedreamBody(config(ids.v45),'one image',[image]).image,body.image[0]);
    assert.deepEqual(original,[{image:{...image},subject:1},{...image}]);
    assert.throws(()=>seedreamBody(config(ids.v45),'too many',Array(5).fill(image)),/最多发送四张/);
});

test('unknown deployment IDs allow conservative text generation without claiming reference support',()=>{
    const id='ep-20261201-deployment';
    assert.equal(seedreamOptions(id).known,false);assert.deepEqual(seedreamOptions(id).resolutions,['2K']);
    assert.equal(seedreamReferenceCapacity(id),0);
    assert.deepEqual(seedreamBody(config(id),'new illustration'),{model:id,prompt:'new illustration',size:'1664x2496',response_format:'b64_json'});
    assert.throws(()=>seedreamBody(config(id),'new illustration',[image]),/只发送文字/);
});

test('watermark follows the service default unless explicitly enabled or disabled',()=>{
    assert(!Object.hasOwn(seedreamBody(config(ids.v55),'scene'),'watermark'));
    assert.equal(seedreamBody(config(ids.v55,{seedreamWatermark:'on'}),'scene').watermark,true);
    assert.equal(seedreamBody(config(ids.v55,{seedreamWatermark:'off'}),'scene').watermark,false);
    assert.throws(()=>seedreamBody(config(ids.v55,{seedreamWatermark:'maybe'}),'scene'),/水印/);
});

test('invalid images, sizes and IDs fail before any paid request can be submitted',()=>{
    for(const value of [{type:'image/gif',data:'eA=='},{type:'image/png',data:'<html>'},{type:'image/png',data:''},null]) {
        assert.throws(()=>seedreamBody(config(ids.v55),'scene',[value]),/参考图/);
    }
    assert.throws(()=>seedreamBody(config(''),'scene'),/模型名称/);
    assert.throws(()=>seedreamBody(config('bad\nmodel'),'scene'),/模型名称/);
    assert.throws(()=>seedreamBody(config(ids.v55),' '),/提示词/);
    assert.throws(()=>seedreamBody(config(ids.v55,{seedreamAspect:'auto'}),'scene'),/不支持/);
});
