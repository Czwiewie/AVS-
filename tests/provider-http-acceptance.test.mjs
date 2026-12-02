import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {generate,makeImageRequest,MODELS,planComic,planPoster,planScene} from '../src/api.js';
import {comicPanelOptions,comicSpec} from '../src/comics.js';
import {posterOptions} from '../src/poster.js';

// Real HTTP serialization and response-body reads against a local protocol
// fixture. The fixture returns known PNG bytes; it is not an inference service.
// No fetch stubs, provider accounts, paid requests or image-quality claims.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const image64=png.toString('base64');
const attachment={image:{type:'image/png',data:image64,blob:new Blob([png],{type:'image/png'})},
    naiData:'fixture-nai-style-data',options:{enabled:true,strength45:0.8,fidelity45:0.2,strength5:2}};
const source={key:'http-story-7',index:7,visualText:'月婵站在窗边。她接过一杯清茶。',speaker:'叙述者'};
const scene={sourceQuote:'月婵站在窗边。',base:'quiet palace window',negative:'extra cups',
    shot:{framing:'full body',camera:'eye level',layout:'one woman',focus:'face and earrings',lighting:'warm window light'},
    characters:[{id:'p1',positive:'adult woman, long black hair, violet eyes',outfit:'white spirit silk gown, silver moon earrings, violet high heels',pose:'standing',expression:'calm'}],interactions:[]};
const styles={default:null,reference:{name:'HTTP reference',reference:true,line:'cobalt contour hatching',rendering:'cobalt contour hatching'},
    artist:{name:'HTTP locked artist',artist:{name:'HTTP locked artist',mode:'raw',positive:'1.2::artist:http_fixture::, delicate ink',negative:'muddy shadows'}}};
const draw={seed:17,width:832,height:1216,steps:28,sampler:'k_euler_ancestral',scale:5,rescale:0,count:1};
const graph={name:'HTTP workflow',graph:{'1':{class_type:'CLIPTextEncode',inputs:{text:'positive'}},
    '2':{class_type:'CLIPTextEncode',inputs:{text:'negative'}},'3':{class_type:'SaveImage',inputs:{images:['1',0]}}},
    positive:'["1","text"]',negative:'["2","text"]',output:'3'};
const routes=[...MODELS.map(imageModel=>({id:imageModel,imageProtocol:'nai',imageProvider:'official',imageModel,naiModel:imageModel})),
    {id:'gpt',imageProtocol:'openai',imageModel:'gpt-image-2'},
    {id:'gemini',imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1'},
    {id:'grok',imageProtocol:'grok',imageModel:'grok-imagine-image-2.0'},
    {id:'seedream',imageProtocol:'seedream',imageModel:'doubao-seedream-5-5-261028',seedreamAspect:'2:3',seedreamResolution:'2K',seedreamWatermark:'default'},
    {id:'qwen',imageProtocol:'qwen',imageModel:'qwen-image-3.0-pro',qwenAspect:'2:3',qwenResolution:'2K'},
    {id:'minimax',imageProtocol:'minimax',imageModel:'MiniMax-H3-Image',minimaxAspect:'2:3',minimaxResolution:'2K',minimaxWatermark:'default'},
    ...['tags','prose'].map(comfyPromptMode=>({id:'comfy-'+comfyPromptMode,imageProtocol:'comfy',imageModel:graph.name,comfyPromptMode,comfyWorkflow:graph}))];

function json(response,payload,status=200){response.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(payload));}
async function serve(t,handle){
    const errors=[];
    const server=createServer((request,response)=>{Promise.resolve(handle(request,response)).catch(error=>{
        errors.push(error);if(!response.headersSent)json(response,{error:{message:error.message}},500);else response.destroy();
    });}).listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
    return {base:'http://127.0.0.1:'+server.address().port,errors};
}
async function readBody(request){
    const chunks=[];for await(const chunk of request)chunks.push(chunk);
    const bytes=Buffer.concat(chunks);
    if(request.headers['content-type']?.startsWith('multipart/form-data')){
        return new Request('http://local.test',{method:'POST',headers:{'Content-Type':request.headers['content-type']},body:bytes}).formData();
    }
    return JSON.parse(bytes.toString());
}
function connection(route,base,kind){return {...route,imageProvider:route.imageProvider??'other',imageBase:base+'/native',
    visionBase:base+'/planner/v1',visionModel:'http-planner',visionKey:'planner-fixture-key',imageKey:'image-fixture-key',
    referenceStyle:kind==='reference',...(kind==='artist'?{artistString:styles.artist.artist}:{})};}

for(const route of routes)test('real HTTP image transport: '+route.id,async t=>{
    let planned,expectedStyle,expectedMode,plannerCalls=0,imagePosts=0,downloadCalls=0,job=0;
    const server=await serve(t,async(request,response)=>{
        const url=new URL(request.url,'http://local.test'),path=url.pathname;
        if(path==='/pixels/result.png'){
            downloadCalls++;assert.equal(request.headers.authorization,undefined);assert.equal(request.headers.cookie,undefined);
            return response.writeHead(200,{'Content-Type':'image/png'}).end(png);
        }
        if(path.endsWith('/history/http-job-'+job))return json(response,{['http-job-'+job]:{status:{completed:true,status_str:'success'},outputs:{'3':{images:[{filename:'plot.png',type:'output'}]}}}});
        if(path.endsWith('/view')){
            assert.equal(request.headers.authorization,'Bearer image-fixture-key');
            return response.writeHead(200,{'Content-Type':'image/png'}).end(png);
        }
        assert.equal(request.method,'POST');
        const body=await readBody(request);
        if(path==='/planner/v1/chat/completions'){
            plannerCalls++;assert.equal(request.headers.authorization,'Bearer planner-fixture-key');
            const input=JSON.parse(body.messages[1].content);
            if(expectedMode==='poster')assert.equal(input.character.name,'月婵');else assert.equal(input.selectedReply,source.visualText);
            return json(response,{choices:[{message:{content:JSON.stringify(planned)}}]});
        }
        imagePosts++;
        assert(path.startsWith('/native/'));
        if(route.imageProtocol==='gemini'){
            assert.equal(request.headers['x-goog-api-key'],'image-fixture-key');assert.equal(request.headers.authorization,undefined);
        }else assert.equal(request.headers.authorization,'Bearer image-fixture-key');
        const positive=body instanceof FormData?body.get('prompt'):route.imageProtocol==='nai'?body.input:
            route.imageProtocol==='qwen'?body.input.messages[0].content.find(x=>x.text)?.text:
            route.imageProtocol==='gemini'?(Array.isArray(body.input)?body.input.find(x=>x.type==='text')?.text:body.input):
            route.imageProtocol==='comfy'?body.prompt['1'].inputs.text:body.prompt;
        const transmitted=String(positive)+' '+(body.parameters?.characterPrompts?.map(x=>x.prompt).join(' ')??'');
        for(const word of ['long black hair','white spirit silk gown','silver moon earrings','violet high heels'])assert(transmitted.includes(word),route.id+'/'+expectedMode+'/'+expectedStyle+': '+word);
        assert.doesNotMatch(transmitted,/undefined|\[object Object\]/);
        if(expectedStyle==='default')assert.match(transmitted,/azur lane/i);
        else if(expectedStyle==='artist'){assert.match(transmitted,/1\.2::artist:http_fixture::/);assert.doesNotMatch(transmitted,/azur lane/i);}
        else {assert.match(transmitted,/cobalt contour hatching/);assert.doesNotMatch(transmitted,/azur lane/i);}
        if(body instanceof FormData){
            assert.equal(expectedStyle,'reference');const file=body.get('image[]');
            assert(file instanceof Blob);assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
        }
        const imageURL=server.base+'/pixels/result.png?signature=fixture';
        switch(route.imageProtocol){
            case 'nai':
                assert(path.endsWith('/ai/generate-image-stream'));assert.equal(body.parameters.stream,'msgpack');
                response.writeHead(200,{'Content-Type':'text/event-stream'});
                response.write('event: final\ndata: {"image":"data:image/png;base64,');
                return response.end(image64+'"}\n\n');
            case 'gemini':return json(response,{status:'completed',steps:[{type:'model_output',content:[{type:'image',data:image64}]}]});
            case 'qwen':return json(response,{output:{choices:[{message:{content:[{image:'data:image/png;base64,'+image64}]}}]}});
            case 'minimax':
                assert.equal(body.disable_prompt_enhanced,expectedStyle==='reference'?undefined:true);
                assert(path.endsWith(expectedStyle==='reference'?'/images/edits':'/images/generations'));
                return json(response,{data:[{url:imageURL,revised_prompt:'service fixture direction'}]});
            case 'comfy':assert(path.endsWith('/prompt'));return json(response,{prompt_id:'http-job-'+(++job)});
            default:return json(response,{data:[{url:imageURL}]});
        }
    });
    const spec=comicSpec('two',1);
    for(const mode of ['illustration','comic','poster'])for(const [kind,style] of Object.entries(styles)){
        expectedStyle=kind;expectedMode=mode;
        let config=connection(route,server.base,kind),plan,options=draw;
        if(mode==='poster'){
            planned={appearance:scene.characters[0].positive,outfit:scene.characters[0].outfit,pose:'standing',expression:'calm',background:'quiet palace window'};
            plan=await planPoster(config,config.visionKey,{name:'月婵',facts:{}},'');
            ({connection:config,draw:options}=posterOptions(config,draw));
        }else if(mode==='comic'){
            planned={title:'晨窗',panels:[{scene,letters:[]},{scene:{...scene,sourceQuote:'她接过一杯清茶。'},letters:[]}]};
            const comic=await planComic(config,config.visionKey,source,[],spec);plan=comic.panels[0].scene;
            ({connection:config,draw:options}=comicPanelOptions(config,draw,spec.cells[0],0));
        }else{planned=scene;plan=await planScene(config,config.visionKey,source,[]);}
        const outgoing=makeImageRequest(config,plan,style,options,[],kind==='reference' && config.imageProtocol!=='comfy'?attachment:undefined);
        const blob=await generate(config,config.imageKey,outgoing,AbortSignal.timeout(5000),()=>{});
        assert.equal(blob.type,'image/png');assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);
    }
    assert.equal(plannerCalls,9);assert.equal(imagePosts,9);assert.deepEqual(server.errors,[]);
    if(['openai','grok','seedream','minimax'].includes(route.imageProtocol))assert.equal(downloadCalls,9);
});

test('real HTTP rejects a broken signed download without repeating a generation POST',async t=>{
    let posts=0,gets=0;
    const server=await serve(t,(request,response)=>{
        if(request.method==='POST'){posts++;request.resume();return json(response,{data:[{url:server.base+'/missing.png'}]});}
        gets++;return json(response,{message:'expired'},403);
    });
    const config=connection(routes.find(x=>x.id==='gpt'),server.base,'default');
    await assert.rejects(generate(config,config.imageKey,makeImageRequest(config,scene,null,draw),AbortSignal.timeout(5000),()=>{}),/HTTP 403/);
    assert.deepEqual({posts,gets},{posts:1,gets:1});assert.deepEqual(server.errors,[]);
});

test('real HTTP malformed or interrupted image responses cannot be treated as completed pictures',async t=>{
    let posts=0;
    const server=await serve(t,async(request,response)=>{
        posts++;request.resume();
        response.writeHead(200,{'Content-Type':'application/json'});
        if(posts===1)return response.end('{"data":[{"b64_json":"'+image64.slice(0,15));
        response.write('{"data":[{"b64_json":"');
        await new Promise(resolve=>setTimeout(resolve,15));response.destroy();
    });
    const config=connection(routes.find(x=>x.id==='gpt'),server.base,'default'),request=makeImageRequest(config,scene,null,draw);
    await assert.rejects(generate(config,config.imageKey,request,AbortSignal.timeout(5000),()=>{}),/不完整的 JSON/);
    await assert.rejects(generate(config,config.imageKey,request,AbortSignal.timeout(5000),()=>{}),/连接中断|未取得/);
    assert.equal(posts,2);assert.deepEqual(server.errors,[]);
});

test('real HTTP cancellation stops waiting for an accepted generation without a second POST',async t=>{
    let posts=0,accepted;
    const received=new Promise(resolve=>{accepted=resolve;});
    const server=await serve(t,(request,response)=>{posts++;request.resume();response.writeHead(200,{'Content-Type':'application/json'});response.write(' ');accepted();});
    const config=connection(routes.find(x=>x.id==='gpt'),server.base,'default'),request=makeImageRequest(config,scene,null,draw);
    const controller=new AbortController();
    const running=generate(config,config.imageKey,request,controller.signal,()=>{});
    await received;controller.abort('user');await assert.rejects(running,/已取消/);
    assert.equal(posts,1);assert.deepEqual(server.errors,[]);
});

test('Gemini browser-compatible request omits the obsolete migration header and still decodes the current steps result',async t=>{
    let posts=0,headers;
    const server=await serve(t,async(request,response)=>{
        posts++;headers=request.headers;await readBody(request);
        // Google removed the default revision header after a reported browser
        // CORS failure (googleapis/js-genai #1723, fix #1752). This is a local
        // HTTP contract regression; it does not claim to run browser preflight.
        if(headers['api-revision']!==undefined)return json(response,{error:{message:'obsolete api-revision is outside the browser header contract'}},400);
        return json(response,{status:'completed',steps:[{type:'model_output',content:[{type:'image',data:image64}]}]});
    });
    const config=connection(routes.find(x=>x.id==='gemini'),server.base,'default');
    const blob=await generate(config,config.imageKey,makeImageRequest(config,scene,null,draw),AbortSignal.timeout(5000),()=>{});
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);
    assert.equal(headers['x-goog-api-key'],config.imageKey);assert.equal(headers.authorization,undefined);
    assert.equal(headers['api-revision'],undefined);assert.equal(posts,1);assert.deepEqual(server.errors,[]);
});
