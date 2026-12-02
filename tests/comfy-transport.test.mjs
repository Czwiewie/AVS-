import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {checkComfyWorkflow,generateWithComfy,testComfyConnection} from '../src/comfyui.js';

const stats={system:{comfyui_version:'0.test'},devices:[]};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const preview={images:[{filename:'试图 #1.png',subfolder:'sample/out',type:'output'}]};
const request={body:{prompt:{}},comfy:{workflow:{output:'5'}}};

function json(response,data,status=200) {
    response.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
}

async function serve(t,handler) {
    const server=createServer(handler).listen(0,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
    return 'http://127.0.0.1:'+server.address().port+'/local-comfy';
}

test('ComfyUI dependency check uses read-only routes, reports definite missing dependencies, and leaves the graph unchanged',async t=>{
    const seen=[];
    const base=await serve(t,(request,response)=>{
        seen.push([request.method,request.url,request.headers.authorization]);
        if (request.url.endsWith('/system_stats')) return json(response,stats);
        json(response,{
            CLIPTextEncode:{input:{required:{text:['STRING'],clip:['CLIP']}},output_node:false},
            CheckpointLoaderSimple:{input:{required:{ckpt_name:[['fresh.safetensors']]}},output_node:false},
            LoraLoader:{input:{required:{lora_name:['COMBO',{options:['different.safetensors']}]}},output_node:false},
            VariableConfig:{input:{required:{group:['COMFY_DYNAMICGROUP_V3'],source:['COMBO',{options:[],remote:{}}]}},output_node:false},
            SaveImage:{input:{required:{filename_prefix:['STRING'],images:['IMAGE']}},output_node:true}
        });
    });
    const workflow={positive:'["1","text"]',negative:'',output:'1',graph:{
        '1':{class_type:'CLIPTextEncode',inputs:{text:'tag',clip:['2',1]}},
        '2':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'old.safetensors'}},
        '3':{class_type:'UnknownCustomNode',inputs:{}},
        '4':{class_type:'LoraLoader',inputs:{lora_name:['3',0]}},
        '5':{class_type:'SaveImage',inputs:{images:['3',0]}},
        '6':{class_type:'LoraLoader',inputs:{lora_name:'old-lora.safetensors'}},
        '7':{class_type:'VariableConfig',inputs:{'group.0.palette':'black',source:'dynamic selection'}}
    }};
    const before=structuredClone(workflow);
    const result=await checkComfyWorkflow(base,'proxy-key',workflow);
    assert.deepEqual(workflow,before);
    assert.equal(result.version,'0.test');
    assert.equal(result.nodeCount,7);
    assert.deepEqual(result.issues.map(issue=>issue.node),['2','3','5','6']);
    assert.match(result.issues[0].message,/ckpt_name.*old.safetensors.*下拉/);
    assert.match(result.issues[1].message,/UnknownCustomNode/);
    assert.match(result.issues[2].message,/必填输入 filename_prefix/);
    assert.match(result.issues[3].message,/lora_name.*old-lora.safetensors/);
    assert.match(result.warnings[0],/#1.*输出节点/);
    assert.deepEqual(seen,[['GET','/local-comfy/system_stats','Bearer proxy-key'],['GET','/local-comfy/object_info','Bearer proxy-key']]);
});

test('ComfyUI connectivity checks distinguish fake system data, a web landing page, and authorization failure',async t=>{
    const replies=[
        response=>json(response,{system:'not ComfyUI'}),
        response=>response.writeHead(200,{'Content-Type':'text/html'}).end('<html></html>'),
        response=>json(response,{message:'Access denied'},403)
    ];
    const base=await serve(t,(_,response)=>replies.shift()(response));
    await assert.rejects(testComfyConnection(base,''),/有效的 ComfyUI 系统信息/);
    await assert.rejects(testComfyConnection(base,''),/返回了网页/);
    await assert.rejects(testComfyConnection(base,''),/HTTP 403.*鉴权/);
});

test('ComfyUI retries temporary responses on known task reads with one submission',async t=>{
    let submissions=0, history=0, views=0, receiving=0;
    const base=await serve(t,(request,response)=>{
        const url=new URL(request.url,'http://localhost');
        if (request.method==='POST') {
            submissions++;
            request.resume();
            return json(response,{prompt_id:'known-task'});
        }
        if (url.pathname.endsWith('/history/known-task')) {
            if (++history===1) return json(response,{},502);
            return json(response,{'known-task':{status:{status_str:'success'},outputs:{'5':preview}}});
        }
        assert.equal(url.pathname,'/local-comfy/view');
        assert.deepEqual(Object.fromEntries(url.searchParams),{filename:'试图 #1.png',subfolder:'sample/out',type:'output'});
        if (++views===1) return json(response,{},503);
        response.writeHead(200,{'Content-Type':'image/png'}).end(png);
    });
    const bytes=await generateWithComfy({imageBase:base},'',request,undefined,async response=>Buffer.from(await response.arrayBuffer()),()=>receiving++,0);
    assert.deepEqual(bytes,png);
    assert.deepEqual({submissions,history,views,receiving},{submissions:1,history:2,views:2,receiving:1});
});

test('ComfyUI server interruption wins over a partial image and can be distinguished from server failure',async t=>{
    const seen=[];
    const base=await serve(t,(request,response)=>{
        seen.push([request.method,request.url]);
        json(response,{'known-task':{status:{status_str:'error',completed:false,messages:[['execution_interrupted',{prompt_id:'known-task'}]]},outputs:{'5':preview}}});
    });
    await assert.rejects(generateWithComfy({imageBase:base},'',request,undefined,()=>assert.fail('partial image should not be downloaded'),undefined,0,'known-task'),error=>{
        assert.match(error.message,/已中断此任务/);
        assert.equal(error.comfyTask,undefined);
        return true;
    });
    assert.deepEqual(seen,[['GET','/local-comfy/history/known-task']]);
});

test('ComfyUI stops retrying after a bounded number of known-task reads and preserves recovery',async t=>{
    const seen=[];
    const base=await serve(t,(request,response)=>{
        seen.push([request.method,request.url]);
        json(response,{},503);
    });
    await assert.rejects(generateWithComfy({imageBase:base},'',request,undefined,()=>assert.fail('no image is available'),undefined,0,'known-task'),error=>{
        assert.match(error.message,/HTTP 503/);
        assert.equal(error.comfyTask,'known-task');
        return true;
    });
    assert.deepEqual(seen,Array.from({length:3},()=>['GET','/local-comfy/history/known-task']));
});
