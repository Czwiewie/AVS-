import assert from 'node:assert/strict';
import test from 'node:test';
import {NAI_REFERENCE_CANVASES_45,NAI_REFERENCE_CANVASES_5,NAI_REFERENCE_PREPROCESS_VERSION,
    preciseReferenceGeometry,prepareNaiReference,prepareNaiPortrait,preciseReferenceParameters} from '../src/nai-reference.js';

const options={strength45:0.6,fidelity45:0.4,strength5:1.25};
test('V5 reference canvas set contains all 97 unique 64-step buckets without exceeding the pixel budget',()=>{
    assert.equal(NAI_REFERENCE_CANVASES_45.length,3);assert.equal(NAI_REFERENCE_CANVASES_5.length,97);
    assert.equal(new Set(NAI_REFERENCE_CANVASES_5.map(x=>x.join('x'))).size,97);
    for(const [width,height]of NAI_REFERENCE_CANVASES_5){
        assert.equal(width%64,0);assert.equal(height%64,0);assert(width*height<=1024**2);
        assert(NAI_REFERENCE_CANVASES_5.some(([w,h])=>w===height && h===width));
    }
    assert(NAI_REFERENCE_CANVASES_5.some(([w,h])=>w===256 && h===4096));
    assert.equal(typeof NAI_REFERENCE_PREPROCESS_VERSION,'string');assert(NAI_REFERENCE_PREPROCESS_VERSION.length>0);
});

test('full-image fit keeps source bounds inside both model canvases, including extreme aspect ratios',()=>{
    for(const v5 of [false,true])for(const [w,h]of [[350,1600],[1600,350],[17,9000],[9000,17],[832,1216],[1536,1536]]){
        const g=preciseReferenceGeometry(w,h,v5,{purpose:'style',fit:'contain'});
        assert(g.left>=0 && g.top>=0);assert(g.drawWidth<=g.width && g.drawHeight<=g.height);
        assert(g.drawWidth>0 && g.drawHeight>0);
        assert(Math.abs(g.drawWidth/w-g.drawHeight/h)<=1/Math.min(w,h),'rounding must preserve aspect ratio');
    }
    const g=preciseReferenceGeometry(350,1600,true,{fit:'contain'});
    assert(g.height>1472,'a tall reference should use a tall bucket instead of the old nine-size list');
    assert.equal(preciseReferenceGeometry(1,100000,true,{fit:'contain'}).drawWidth,1,'a panorama must not round its short side to zero');
});

test('explicit cover may crop while default geometry and legacy portrait retain balanced behavior',()=>{
    const contained=preciseReferenceGeometry(900,1350,true,{fit:'contain'});
    const cover=preciseReferenceGeometry(900,1350,true,{fit:'cover'});
    assert(contained.left>=0 && contained.top>=0);
    assert(cover.left<0 || cover.top<0);assert(cover.drawWidth>=cover.width && cover.drawHeight>=cover.height);
    assert.deepEqual(preciseReferenceGeometry(900,1350,true),cover);
    assert.deepEqual(preciseReferenceGeometry(900,1350,false),
        {width:1024,height:1536,drawWidth:1024,drawHeight:1536,left:0,top:0});
});

test('geometry rejects invalid sizes, model flags, fit modes and purpose instead of guessing',()=>{
    for(const wh of [[0,10],[-1,10],[10,0],[Infinity,10],[10,NaN],[1.5,100],['100',100]]){
        assert.throws(()=>preciseReferenceGeometry(...wh,true),/尺寸|模型/);
    }
    assert.throws(()=>preciseReferenceGeometry(100,100,'false'),/模型/);
    for(const value of [null,[],false,'contain'])assert.throws(()=>preciseReferenceGeometry(100,100,true,value),/设置/);
    assert.throws(()=>preciseReferenceGeometry(100,100,true,{purpose:'outfit'}),/用途/);
    assert.throws(()=>preciseReferenceGeometry(100,100,true,{fit:'stretch'}),/适配/);
    assert.throws(()=>preciseReferenceGeometry(100,100,true,{background:'red'}),/补边/);
});

function fakeHost({width=900,height=1350,decodeError,contextMissing=false,result='data:image/png;base64,ZmFrZQ=='}={}){
    const calls=[];const context={fillRect:(...args)=>calls.push(['fill',...args]),drawImage:(...args)=>calls.push(['draw',...args.slice(1)])};
    const canvas={getContext:(type,args)=>{calls.push(['context',type,args]);return contextMissing?null:context;},toDataURL:type=>{calls.push(['encode',type]);return result;}};
    const host={URL:{createObjectURL:source=>{calls.push(['create',source]);return 'blob:reference';},revokeObjectURL:url=>calls.push(['revoke',url])},
        Image:class {naturalWidth=width;naturalHeight=height;async decode(){if(decodeError)throw decodeError;}},
        document:{createElement:type=>{calls.push(['element',type]);return canvas;}}};
    return {host,calls,canvas,context};
}

test('new style preprocessor defaults to whole-image fit and leaves original pixels and metadata untouched',async()=>{
    const source=new Blob(['original image with metadata'],{type:'image/png'}),before=await source.text();
    const {host,calls,canvas,context}=fakeHost();
    assert.equal(await prepareNaiReference(host,source,true,{purpose:'style'}),'ZmFrZQ==');
    const g=preciseReferenceGeometry(900,1350,true,{fit:'contain'});
    assert.deepEqual(calls.find(x=>x[0]==='draw'),['draw',g.left,g.top,g.drawWidth,g.drawHeight]);
    assert.equal(canvas.width,g.width);assert.equal(canvas.height,g.height);assert.equal(context.fillStyle,'#000');
    assert.deepEqual(calls.find(x=>x[0]==='context'),['context','2d',{alpha:false}]);
    assert.deepEqual(calls.at(-1),['revoke','blob:reference']);assert.equal(await source.text(),before);
});

test('explicit fit and backdrop are respected and portrait wrapper preserves balanced policy',async()=>{
    const source=new Blob(['reference']);const covered=fakeHost();
    await prepareNaiReference(covered.host,source,true,{purpose:'style',fit:'cover',background:'#fff'});
    assert.equal(covered.context.fillStyle,'#fff');assert(covered.calls.find(x=>x[0]==='draw').slice(1,3).some(x=>x<0));
    const legacy=fakeHost();await prepareNaiPortrait(legacy.host,source,true);
    assert.deepEqual(legacy.calls.find(x=>x[0]==='draw'),covered.calls.find(x=>x[0]==='draw'));
});

test('all failure paths release temporary object URLs and do not return empty or invalid PNG data',async()=>{
    const source=new Blob(['reference']);
    for(const settings of [{decodeError:Error('decode failed')},{contextMissing:true},{width:0},
        {result:'data:image/jpeg;base64,ZmFrZQ=='},{result:'data:image/png;base64,'},{result:null}]){
        const {host,calls}=fakeHost(settings);await assert.rejects(prepareNaiReference(host,source,true,{purpose:'style'}));
        assert.deepEqual(calls.at(-1),['revoke','blob:reference']);
    }
    const {host,calls}=fakeHost();await assert.rejects(prepareNaiReference(host,source,true,{fit:'stretch'}),/适配/);
    assert.equal(calls.length,0,'invalid options must fail before image decoding');
});

test('parameter encoding preserves explicit style intent and separate V4.5 fidelity / V5 strength semantics',()=>{
    const v45=preciseReferenceParameters('cG5n',options,false,'style');
    assert.equal(v45.director_reference_descriptions[0].caption.base_caption,'style');
    assert.deepEqual(v45.director_reference_strength_values,[0.6]);assert.deepEqual(v45.director_reference_secondary_strength_values,[0.6]);
    const v5=preciseReferenceParameters('cG5n',{strength5:'5',fidelity45:''},true,'style');
    assert.deepEqual(v5.director_reference_strength_values,[5]);assert.deepEqual(v5.director_reference_secondary_strength_values,[0]);
    assert.equal(preciseReferenceParameters('cG5n',options,false).director_reference_descriptions[0].caption.base_caption,'character');
    assert.equal(preciseReferenceParameters('cG5n',options,true,'costume').director_reference_descriptions[0].caption.base_caption,'costume');
    assert.throws(()=>preciseReferenceParameters('cG5n',options,false,'costume'),/不支持/);
});

test('parameter validation rejects missing, blank, boolean, out-of-range and malformed inputs explicitly',()=>{
    for(const value of [undefined,null,[],false,'options'])assert.throws(()=>preciseReferenceParameters('cG5n',value,true),/参数无效/);
    for(const value of ['',null,true,false,NaN,Infinity,-1,0,5.01])assert.throws(()=>preciseReferenceParameters('cG5n',{...options,strength5:value},true),/参数无效/);
    for(const value of ['',null,true,NaN,-0.01,1.01])assert.throws(()=>preciseReferenceParameters('cG5n',{...options,fidelity45:value},false),/参数无效/);
    for(const value of ['',null,{},'  ',' cG5n','cG5n\n','data:image/png;base64,cG5n'])assert.throws(()=>preciseReferenceParameters(value,options,true),/参数无效/);
    for(const type of ['',{},null,'landscape','style, character'])assert.throws(()=>preciseReferenceParameters('cG5n',options,true,type),/不支持/);
    assert.throws(()=>preciseReferenceParameters('cG5n',options,'false','style'),/参数无效/);
    const frozen=Object.freeze({...options});assert.doesNotThrow(()=>preciseReferenceParameters('cG5n',frozen,true));
});
