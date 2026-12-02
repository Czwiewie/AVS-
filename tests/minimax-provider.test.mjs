import assert from 'node:assert/strict';
import test from 'node:test';
import {MINIMAX_PROVIDER,MINIMAX_PATH,minimaxOptions,minimaxReferenceCapacity,minimaxImagePath,minimaxBody,minimaxFinalImage,minimaxPromptBudgetInfo} from '../src/minimax-provider.js';

const modern='MiniMax-H3-Image',fast='MiniMax-H3-Image-Highspeed';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const image={type:'image/png',data:png};
const config=(model=modern,extra={})=>({imageModel:model,minimaxAspect:'2:3',minimaxResolution:model.startsWith('MiniMax-')?'2K':'原生',...extra});

test('MiniMax native list and paths keep H3 and legacy protocols separate',()=>{
    assert.equal(MINIMAX_PROVIDER.base,'https://api.minimax.io/v1');assert.equal(MINIMAX_PATH,'/images/generations');
    assert.deepEqual(Object.keys(MINIMAX_PROVIDER.models),[modern,fast,'image-01','image-01-live']);
    for(const model of [modern,fast]){assert.equal(minimaxImagePath(model),MINIMAX_PATH);assert.equal(minimaxImagePath(model,true),'/images/edits');assert.equal(minimaxReferenceCapacity(model),4);}
    for(const model of ['image-01','image-01-live']){assert.equal(minimaxImagePath(model,true),'/image_generation');assert.equal(minimaxReferenceCapacity(model),1);}
    assert.equal(minimaxReferenceCapacity('MiniMax-H3-unknown'),0);assert.throws(()=>minimaxBody(config('MiniMax-H3-unknown'),'scene'),/已支持/);
});

test('H3 text generation preserves exact prompt and disables model-side rewriting',()=>{
    const prompt='  1.3::artist:example::, spirit silk\nnew scene  ';
    for(const model of [modern,fast]){
        const body=minimaxBody(config(model),prompt);
        assert.deepEqual(body,{model,prompt,n:1,aspect_ratio:'2:3',area:'2K',output_format:'png',response_format:'b64_json',stream:false,disable_prompt_enhanced:true});
        for(const key of ['prompt_optimizer','aigc_watermark','watermark','size','seed','sampler','scale'])assert(!Object.hasOwn(body,key));
    }
});

test('all H3 displayed ratios and resolution levels produce valid mutually-exclusive area requests',()=>{
    for(const model of [modern,fast])for(const aspect of minimaxOptions(model).aspects)for(const resolution of minimaxOptions(model).resolutions){
        const body=minimaxBody(config(model,{minimaxAspect:aspect,minimaxResolution:resolution}),'a woman');
        const [w,h]=aspect.split(':').map(Number);assert(w/h>=1/3&&w/h<=3);assert.equal(body.area,resolution);assert(!Object.hasOwn(body,'size'));
    }
    assert.throws(()=>minimaxBody(config(modern,{minimaxAspect:'4:1'}),'scene'),/画幅/);
    assert.throws(()=>minimaxBody(config(modern,{minimaxResolution:'3K'}),'scene'),/分辨率/);
});

test('H3 image inputs preserve order in JSON and omit unsupported prompt enhancement controls',()=>{
    const refs=[{image},{...image,type:'image/webp'}];
    const before=JSON.stringify(refs),body=minimaxBody(config(),'reference 1 subject, reference 2 technique',refs);
    assert.deepEqual(body.images,[{image_url:'data:image/png;base64,'+png},{image_url:'data:image/webp;base64,'+png}]);
    assert(!Object.hasOwn(body,'disable_prompt_enhanced'));assert(!Object.hasOwn(body,'prompt_optimizer'));
    assert.equal(JSON.stringify(refs),before);
    assert.throws(()=>minimaxBody(config(),'scene',Array(5).fill(image)),/四张/);
});

test('legacy requests use the native portrait schema and original response enum without H3 controls',()=>{
    const prompt='artist :: unchanged';
    for(const model of ['image-01','image-01-live']){
        const body=minimaxBody(config(model),prompt,[image]);
        assert.deepEqual(body,{model,prompt,n:1,aspect_ratio:'2:3',response_format:'base64',prompt_optimizer:false,
            subject_reference:[{type:'character',image_file:'data:image/png;base64,'+png}]});
        assert.throws(()=>minimaxBody(config(model),'scene',[image,image]),/一张人物肖像/);
        assert.throws(()=>minimaxBody(config(model),'scene',[{...image,type:'image/webp'}]),/PNG 或 JPEG/);
    }
    assert(!minimaxOptions('image-01-live').aspects.includes('21:9'));
});

test('legacy watermark is explicit while H3 never receives unsupported watermark parameters',()=>{
    assert.equal(minimaxOptions(modern).watermark,false);assert.equal(minimaxOptions('image-01').watermark,true);
    assert.equal(minimaxBody(config('image-01',{minimaxWatermark:'on'}),'scene').aigc_watermark,true);
    assert.equal(minimaxBody(config('image-01',{minimaxWatermark:'off'}),'scene').aigc_watermark,false);
    assert(!Object.hasOwn(minimaxBody(config('image-01'),'scene'),'aigc_watermark'));
    assert.throws(()=>minimaxBody(config(modern,{minimaxWatermark:'off'}),'scene'),/没有水印开关/);
    assert.throws(()=>minimaxBody(config('image-01',{minimaxWatermark:'invalid'}),'scene'),/水印/);
});

test('prompt length and approximate H3 budget stop before submission without modifying text',()=>{
    const legacy='a'.repeat(1501),long='a'.repeat(32001),budget='美'.repeat(4097);
    assert.throws(()=>minimaxBody(config('image-01'),legacy),/1500 字符.*未改写或截短/);
    assert.throws(()=>minimaxBody(config(),long),/32000 字符.*未改写或截短/);
    assert.throws(()=>minimaxBody(config(),budget),/4096 Token.*仅近似估算.*未改写或截短/);
    const info=minimaxPromptBudgetInfo('a'.repeat(4700));assert.equal(info.estimatedTokens,1175);assert.equal(info.approximate,true);
    assert.equal(minimaxBody(config(), 'a'.repeat(4700)).prompt.length,4700);
    assert.equal(minimaxBody(config('image-01'),'😀'.repeat(1500)).prompt.length,3000,'character budget uses Unicode characters');
    // H3 image edits always enhance at the service, so the 4096 raw-text window is not applicable.
    assert.equal(minimaxBody(config(),budget,[image]).prompt,budget);
    assert.throws(()=>minimaxBody(config(),'   '),/提示词为空/);
});

test('reference type, decoded size, dimensions when known and malformed data are rejected',()=>{
    for(const ref of [{...image,data:'@garbage'},{...image,data:'a'},{...image,type:'image/gif'},{...image,blob:{size:10*1024*1024+1}}])assert.throws(()=>minimaxBody(config(),'scene',[ref]),/参考图/);
    assert.throws(()=>minimaxBody(config(),'scene',[{...image,width:100,height:100}]),/128～8192/);
    assert.throws(()=>minimaxBody(config(),'scene',[{...image,width:8192,height:128}]),/4:1/);
    assert(minimaxBody(config(),'scene',[{...image,width:512,height:512}]).images);
});

test('native output supports H3 base64 and signed URLs plus both legacy result arrays',()=>{
    assert.deepEqual(minimaxFinalImage({data:[{b64_json:png}]}),{b64_json:png});
    assert.deepEqual(minimaxFinalImage({data:[{b64_json:'data:image/png;base64,'+png}]}),{b64_json:png});
    assert.deepEqual(minimaxFinalImage({data:[{url:'https://images.test/result.png?signature=temporary',size:'2048x2048',revised_prompt:'service text'}]}),{url:'https://images.test/result.png?signature=temporary'});
    assert.deepEqual(minimaxFinalImage({base_resp:{status_code:0},data:{image_base64:[png]}}),{b64_json:png});
    assert.deepEqual(minimaxFinalImage({base_resp:{status_code:'0'},data:{image_urls:['https://images.test/result.png']}}),{url:'https://images.test/result.png'});
});

test('HTTP-200 errors, per-image failures and identifier-only replies never count as output',()=>{
    assert.throws(()=>minimaxFinalImage({base_resp:{status_code:1008,status_msg:'insufficient balance'},data:{image_urls:['https://images.test/never.png']}}),/1008.*insufficient balance/);
    assert.throws(()=>minimaxFinalImage({error:{code:'InvalidKey',message:'Bearer super-secret'}}),error=>!/super-secret/.test(error.message)&&/Bearer \*\*\*/.test(error.message));
    assert.throws(()=>minimaxFinalImage({data:[{error:{code:'1027',message:'image withheld'}}]}),/image withheld/);
    assert.deepEqual(minimaxFinalImage({data:[{error:{message:'one failed'}},{b64_json:png}]}),{b64_json:png});
    assert.throws(()=>minimaxFinalImage({id:'trace-only'}),/没有成图.*未自动重新提交/);
    assert.throws(()=>minimaxFinalImage(null),/有效结果/);
});

test('untrusted result URLs and malformed base64 cannot reach the common downloader',()=>{
    for(const url of ['data:text/html,evil','https://user:pass@images.test/result','file:///tmp/img.png','https://images.test/img#fragment'])assert.throws(()=>minimaxFinalImage({data:[{url}]}),/图片链接/);
    for(const data of ['@invalid','a','data:image/svg+xml;base64,PHN2Zz4='])assert.throws(()=>minimaxFinalImage({data:[{b64_json:data}]}),/Base64/);
});
