import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {QWEN_PATH,QWEN_PROVIDER,qwenOptions,qwenBody,qwenReferenceCapacity,qwenFinalImage,qwenPromptBudgetInfo} from '../src/qwen-provider.js';
import {animeProsePlan} from '../src/anime-art.js';

const png64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const pixels=Buffer.from(png64,'base64'),dataURL='data:image/png;base64,'+png64;
const image={type:'image/png',data:png64,blob:new Blob([pixels],{type:'image/png'})};
const config=(imageModel='qwen-image-2.0-pro',extra={})=>({imageModel,qwenAspect:'2:3',qwenResolution:'1K',...extra});
const response=image=>({output:{choices:[{finish_reason:'stop',message:{role:'assistant',content:[{image}]}}]}});

test('Qwen exposes verified synchronous model families separately from legacy asynchronous models',()=>{
    assert.equal(QWEN_PROVIDER.base,'https://dashscope.aliyuncs.com');
    assert.equal(QWEN_PATH,'/api/v1/services/aigc/multimodal-generation/generation');
    for(const model of ['qwen-image-2.0-pro','qwen-image-2.0','qwen-image-2.1-pro','qwen-image-2.1-turbo','qwen-image-3.0-pro','qwen-image-3.0','qwen-image-2.0-pro-2026-06-22']) {
        assert(QWEN_PROVIDER.models[model],model);
        assert.equal(qwenOptions(model).supported,true,model);
        assert.equal(qwenReferenceCapacity(model),3,model);
    }
    const nativeSizes={'1:1':'1328*1328','4:3':'1472*1104','3:4':'1104*1472','16:9':'1664*928','9:16':'928*1664'};
    for(const model of ['qwen-image','qwen-image-max','qwen-image-plus','qwen-image-max-2025-12-30']) {
        const options=qwenOptions(model);
        assert.equal(options.supported,false);assert.equal(options.asynchronous,true);
        assert.deepEqual(options.fixedSizes,nativeSizes);assert.equal(options.referenceCapacity,0);
        assert.throws(()=>qwenBody(config(model),'scene'),/独立异步接口/);
    }
});

test('Qwen sends a single user message and preserves the compiled artist prompt without automatic expansion',()=>{
    const prompt='  1.2::artist:example::, delicate golden linework\n一位女子在窗边。  ';
    for(const model of Object.keys(QWEN_PROVIDER.models)) {
        const body=qwenBody(config(model),prompt);
        assert.equal(body.model,model);assert.deepEqual(body.input,{messages:[{role:'user',content:[{text:prompt}]}]});
        assert.equal(body.parameters.n,1);assert.equal(body.parameters.prompt_extend,false);assert.equal(body.parameters.watermark,false);
        assert.equal(body.parameters.response_format,model.startsWith('qwen-image-3.0')?'b64_json':undefined);
        for(const name of ['prompt','image','messages','response_format','quality','stream','sampler','v4_prompt']) assert(!Object.hasOwn(body,name),name);
        assert.equal(body.parameters.enable_thinking,undefined);
    }
});

test('all advertised Qwen aspects and resolutions obey pixel area and 16-pixel dimensions',()=>{
    const options=qwenOptions('qwen-image-2.0-pro');
    for(const aspect of options.aspects) for(const resolution of options.resolutions) {
        const body=qwenBody(config(undefined,{qwenAspect:aspect,qwenResolution:resolution}),'scene');
        const [width,height]=body.parameters.size.split('*').map(Number);
        const [a,b]=aspect.split(':').map(Number);
        assert.equal(width%16,0);assert.equal(height%16,0);
        assert(width*height>=512*512 && width*height<=2048*2048,aspect+' '+resolution);
        assert(Math.abs(width/height-a/b)<0.035,aspect+' '+resolution);
    }
    assert.equal(qwenBody(config(undefined,{qwenResolution:'2K'}),'scene').parameters.size,'1664*2496');
    for(const bad of [{qwenAspect:'auto'},{qwenAspect:'1:99'},{qwenResolution:'4K'}]) {
        assert.throws(()=>qwenBody(config(undefined,bad),'scene'),/画幅与分辨率/);
    }
});

test('three references travel in stable order before one text without dropping identity or style',()=>{
    const originals=[{subject:1,image:{...image}},image,{style:true,image:{...image}}];
    const snapshot=structuredClone(originals),prompt='image 1 is identity, image 3 is style; new scene';
    const body=qwenBody(config(),prompt,originals);
    assert.deepEqual(body.input.messages[0].content,[{image:dataURL},{image:dataURL},{image:dataURL},{text:prompt}]);
    assert.deepEqual(originals,snapshot);
    assert.throws(()=>qwenBody(config(),prompt,[...originals,image]),/参考图数量/);
    assert.throws(()=>qwenBody(config(),prompt,{image}),/参考图数量/);
});

test('unverified dated aliases allow text-only generation without inventing reference or Base64 capabilities',()=>{
    for(const model of ['qwen-image-2.0-pro-2026-12-01','qwen-image-3.0-pro-2026-12-01']) {
        assert.equal(qwenOptions(model).supported,true);assert.equal(qwenReferenceCapacity(model),0);
        const body=qwenBody(config(model),'scene');assert.equal(body.model,model);assert.equal(body.parameters.response_format,undefined);
        assert.throws(()=>qwenBody(config(model),'scene',[image]),/只发送文字/);
    }
    for(const model of ['',null,'qsen-image','qwen-image-4.0','qwen-image-2.0-pro-2026-02-30',' qwen-image-2.0','qwen-image-2.0\n']) {
        assert.equal(qwenOptions(model).supported,false);
        assert.throws(()=>qwenBody(config(model),'scene'),/模型名/);
    }
});

test('invalid prompts and references fail before an API request could be submitted',()=>{
    for(const prompt of ['', ' ',null,'a'.repeat(64001)])assert.throws(()=>qwenBody(config(),prompt),/提示词/);
    for(const input of [null,{type:'image/gif',data:png64},{type:'image/png',data:'<html>'},{type:'image/png',data:''},
        {type:'image/png',data:'AAAAA'},{type:'image/png',data:png64,blob:{size:10*1024*1024+1}}]) {
        assert.throws(()=>qwenBody(config(),'scene',[input]),/参考图/);
    }
});

test('prompt budgets distinguish the 2.0 truncation limit from known 2.1/3.0 guidance and unknown aliases',()=>{
    for(const model of ['qwen-image-2.0','qwen-image-2.0-pro','qwen-image-2.0-pro-2026-06-22']) {
        const info=qwenPromptBudgetInfo(model,'one woman');
        assert.equal(info.limit,1300);assert.equal(info.limitKind,'documented-maximum');assert.equal(info.approximate,true);
    }
    for(const model of ['qwen-image-2.1-pro','qwen-image-2.1-turbo','qwen-image-3.0','qwen-image-3.0-pro']) {
        const info=qwenPromptBudgetInfo(model,'one woman');assert.equal(info.limit,4500);assert.equal(info.limitKind,'recommended-maximum');
    }
    for(const model of ['qwen-image-3.0-pro-2026-12-01','qwen-image-2.1-pro-2026-12-01']) {
        const info=qwenPromptBudgetInfo(model,'one woman');assert.equal(info.limit,1300);assert.equal(info.limitKind,'conservative-fallback');
    }
    // Ordinary English prose is estimated differently from short tag lists,
    // Chinese characters or emoji. It is never labelled an exact token count.
    const english='soft fabric with pale gold trim and painted highlights. '.repeat(100).slice(0,4700);
    const info=qwenPromptBudgetInfo('qwen-image-2.0-pro',english);
    assert.equal(english.length,4700);assert.equal(info.estimatedTokens,1175);assert.equal(info.exceedsLimit,false);
    assert.equal(qwenBody(config(),english).input.messages[0].content[0].text,english);
    assert(qwenPromptBudgetInfo('qwen-image-2.0-pro','a '.repeat(1400)).exceedsLimit);
    assert(qwenPromptBudgetInfo('qwen-image-2.0-pro','丝'.repeat(1301)).exceedsLimit);
    assert(qwenPromptBudgetInfo('qwen-image-2.0-pro','::'.repeat(1000)).exceedsLimit);
});

test('over-budget locked prompts fail intact before HTTP while the longer-context model can preserve them',async t=>{
    let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('must not submit');});
    const locked='1.2::artist:example::, '+('delicate silk, moon jade, standing woman, '.repeat(180));
    const original=locked,info=qwenPromptBudgetInfo('qwen-image-2.0-pro',locked);
    assert(info.exceedsLimit);
    assert.throws(()=>qwenBody(config(),locked),/仅近似估算.*未提交.*未改写或截短.*3\.0/);
    assert.equal(requests,0);assert.equal(locked,original);
    const request=qwenBody(config('qwen-image-3.0-pro'),locked);
    assert.equal(request.input.messages[0].content[0].text,original);
    assert.throws(()=>qwenBody(config('qwen-image-3.0-pro'),locked.repeat(4)),/建议预算 4500/);
});

test('the full default art direction remains unchanged and detailed scenes can select the longer prompt budget',()=>{
    const scene={base:'one woman by a moonlit window',characters:[{id:'p1',positive:'long black hair and violet eyes',
        outfit:'light spirit-silk dress with fine woven moon motifs, white jade earrings and pale lavender high heels'}],interactions:[]};
    const prompt=animeProsePlan(scene,null,'qwen').base;
    const info=qwenPromptBudgetInfo('qwen-image-3.0-pro',prompt);
    assert.equal(info.exceedsLimit,false);assert.equal(info.limit,4500);
    assert.equal(qwenBody(config('qwen-image-3.0-pro'),prompt).input.messages[0].content[0].text,prompt);
    assert.match(prompt,/contemporary Azur Lane/);assert.match(prompt,/fine tightly|tightly woven fine silk/);
});

test('native synchronous URL and Base64 replies normalize into the common safe image decoder shape',()=>{
    const url='https://example.test/signed.png?signature=public-token';
    assert.deepEqual(qwenFinalImage(response(url)),{url});
    assert.deepEqual(qwenFinalImage(response(dataURL)),{b64_json:png64});
    assert.deepEqual(qwenFinalImage({output:{choices:[{message:{content:[{text:'done'},{image:dataURL}]}}]}}),{b64_json:png64});
    assert.deepEqual(qwenFinalImage({output:{choices:[{finish_reason:'content_filter',message:{content:[]}},{finish_reason:'stop',message:{content:[{image:dataURL}]}}]}}),{b64_json:png64});
});

test('wrong protocols, blocked output and asynchronous task IDs produce explicit errors without a new request',()=>{
    for(const value of ['javascript:alert(1)','file:///tmp/image.png','https://user:password@example.test/a.png','https://example.test/a.png#hash','not a URL']) {
        assert.throws(()=>qwenFinalImage(response(value)),/地址|链接/);
    }
    for(const value of [{},{data:[{b64_json:png64}]},{output:{choices:[]}}])assert.throws(()=>qwenFinalImage(value),/同步图像结果/);
    assert.throws(()=>qwenFinalImage({output:{task_id:'async-123',task_status:'PENDING'}}),/异步任务编号.*未自动重新提交/);
    assert.throws(()=>qwenFinalImage({output:{choices:[{finish_reason:'content_filter',message:{content:[]}}]}}),/content_filter/);
    assert.throws(()=>qwenFinalImage({code:'InvalidParameter',message:'parameter size is invalid'}),/InvalidParameter.*size/);
    assert.throws(()=>qwenFinalImage({error:{code:'Unauthorized',message:'Bearer sk-pretend-secret'}}),error=>{
        assert.match(error.message,/Unauthorized/);assert.doesNotMatch(error.message,/pretend-secret/);return true;
    });
});

test('a real local HTTP exchange uses the native JSON route and normalizes its response without any provider call',async()=>{
    const received=[],server=createServer(async(req,res)=>{
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        received.push({method:req.method,url:req.url,headers:req.headers,body:Buffer.concat(chunks).toString()});
        if(req.url==='/result.png') {res.writeHead(200,{'content-type':'image/png'});res.end(pixels);return;}
        res.writeHead(200,{'content-type':'application/json'});
        res.end(JSON.stringify(response(`http://127.0.0.1:${server.address().port}/result.png`)));
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    try {
        const base=`http://127.0.0.1:${server.address().port}`;
        const body=qwenBody(config(),'keep locked style; one person by the window',[{image}]);
        const output=await fetch(base+QWEN_PATH,{method:'POST',headers:{Authorization:'Bearer localhost-test-only','Content-Type':'application/json'},body:JSON.stringify(body)});
        const final=qwenFinalImage(await output.json());
        assert(final.url);const download=await fetch(final.url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
        assert.deepEqual(Buffer.from(await download.arrayBuffer()),pixels);
        assert.equal(received.length,2);assert.equal(received[0].method,'POST');assert.equal(received[0].url,QWEN_PATH);
        assert.equal(received[0].headers.authorization,'Bearer localhost-test-only');assert.equal(received[0].headers['content-type'],'application/json');
        assert.equal(received[0].headers['x-dashscope-async'],undefined);assert.deepEqual(JSON.parse(received[0].body),body);
        assert.equal(received[1].headers.authorization,undefined);
    } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
