import assert from 'node:assert/strict';
import test from 'node:test';
import {makeImageRequest,generate,SAMPLERS} from '../src/api.js';
import {importComfyWorkflow,comfyWorkflowChoices,generateWithComfy,testComfyConnection} from '../src/comfyui.js';
import {comicPanelOptions} from '../src/comics.js';
import {workshopPanel} from '../src/panel.js';

const graph = {
    '1':{class_type:'CLIPTextEncodeSDXL',inputs:{text_g:'existing G',text_l:'existing L',clip:['3',1]}},
    '2':{class_type:'CLIPTextEncode',inputs:{text:'existing negative',clip:['3',1]}},
    '3':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'test.safetensors'}},
    '4':{class_type:'KSampler',inputs:{seed:21,steps:24,positive:['1',0],negative:['2',0],latent_image:['6',0]}},
    '5':{class_type:'SaveImage',inputs:{images:['4',0],filename_prefix:'workshop'}},
    '6':{class_type:'EmptyLatentImage',inputs:{width:896,height:1152,batch_size:1}}
};
const connection={imageProtocol:'comfy',imageBase:'http://localhost:8188/api/prompt',
    comfyWorkflow:importComfyWorkflow(JSON.stringify(graph),'SDXL fixture')};
const plan={base:'a rainy lantern-lit bridge',negative:'extra limbs',characters:[{positive:'red cloak',negative:'hat'}]};
const art={artist:{name:'Custom',positive:'1.2::brush style::',negative:'bright glare'}};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');

test('API graph import maps multi-input CLIP, preserves workflow parameters, and selects SaveImage',()=>{
    const imported=connection.comfyWorkflow;
    assert.equal(imported.positive,'["1"]');
    assert.equal(imported.negative,'["2","text"]');
    assert.equal(imported.output,'5');
    assert(comfyWorkflowChoices(imported).positive.some(({id})=>id==='["1"]'));
    const request=makeImageRequest(connection,plan,art,{seed:81});
    const sent=request.body.prompt;
    assert.equal(sent['1'].inputs.text_g,sent['1'].inputs.text_l);
    assert.match(sent['1'].inputs.text_g,/^1\.2::brush style::.*rainy.*red cloak/);
    assert.equal(sent['2'].inputs.text,'bright glare, extra limbs, hat');
    assert.equal(sent['4'].inputs.seed,81);
    assert.equal(sent['4'].inputs.steps,24);
    assert.deepEqual(sent['6'],graph['6']);
    assert.equal(imported.graph['1'].inputs.text_g,'existing G');
    assert.equal(request.comfy.seed,81);
    assert.equal(request.model,'SDXL fixture');
    assert.throws(()=>importComfyWorkflow('{"nodes":[],"links":[]}','Canvas'),/API 格式/);
    assert.match(workshopPanel(SAMPLERS),/<option value="comfy">ComfyUI 工作流/);
});

test('custom markers retain surrounding text and FLUX guider can use a single prompt',()=>{
    const flux={
        '9':{class_type:'CLIPTextEncodeFlux',inputs:{clip_l:'front {{positive}}',t5xxl:'{{positive}}'}},
        '10':{class_type:'FluxGuidance',inputs:{conditioning:['9',0]}},
        '11':{class_type:'BasicGuider',inputs:{conditioning:['10',0]}},
        '12':{class_type:'RandomNoise',inputs:{noise_seed:'{{seed}}'}}
    };
    const workflow=importComfyWorkflow(JSON.stringify({prompt:flux}),'FLUX');
    assert.equal(workflow.positive,'markers');
    const plain={...flux,'9':{...flux['9'],inputs:{clip_l:'short caption',t5xxl:'long caption'}}};
    assert.equal(importComfyWorkflow(JSON.stringify(plain),'FLUX plain').positive,'["9"]');
    const request=makeImageRequest({...connection,comfyWorkflow:workflow,comfyPromptMode:'prose'},plan,art,{seed:9});
    assert.match(request.body.prompt['9'].inputs.clip_l,/^front Art direction/);
    assert.match(request.body.prompt['9'].inputs.t5xxl,/Style exclusions: bright glare/);
    assert.match(request.body.prompt['9'].inputs.t5xxl,/Scene exclusions: extra limbs/);
    assert.equal(request.body.prompt['12'].inputs.noise_seed,9);
    const {connection:comic,draw}=comicPanelOptions(connection,{seed:20,width:832,height:1216},[0,0,1,0.5],2);
    assert.equal(comic,connection);
    assert.equal(draw.seed,22);
});

test('one submission polls its own job, then downloads just the configured image',async()=>{
    const seen=[];
    let historyReads=0;
    globalThis.fetch=async (url,options)=>{
        const link=new URL(url);
        seen.push([options.method,link.pathname]);
        if (link.pathname==='/api/prompt') {
            assert.equal(JSON.parse(options.body).prompt['4'].inputs.seed,9);
            return Response.json({prompt_id:'job_123'});
        }
        if (link.pathname==='/api/history/job_123') {
            if (++historyReads===1) return Response.json({});
            return Response.json({job_123:{status:{completed:true,status_str:'success'},outputs:{
                '3':{images:[{filename:'preview.png',type:'temp'}]},
                '5':{images:[{filename:'本次图 #1.png',subfolder:'AVS/out',type:'output'}]}
            }}});
        }
        assert.equal(link.pathname,'/api/view');
        assert.equal(link.searchParams.get('filename'),'本次图 #1.png');
        assert.equal(link.searchParams.get('subfolder'),'AVS/out');
        assert.equal(link.searchParams.get('type'),'output');
        return new Response(png);
    };
    const request=makeImageRequest(connection,plan,null,{seed:9});
    let receiving=0;
    const result=await generateWithComfy(connection,'',request,undefined,response=>response.arrayBuffer(),()=>receiving++,0);
    assert.deepEqual(Buffer.from(result),png);
    assert.equal(receiving,1);
    assert.deepEqual(seen,[['POST','/api/prompt'],['GET','/api/history/job_123'],['GET','/api/history/job_123'],['GET','/api/view']]);
    assert.equal((await generate(connection,'',request)).type,'image/png');
});

test('validation and execution errors report correctly without re-submitting',async()=>{
    const request=makeImageRequest(connection,plan,null,{seed:9});
    let submits=0;
    globalThis.fetch=async ()=>{
        submits++;
        return Response.json({error:{message:'Invalid prompt'},node_errors:{'4':{errors:[{details:'model invalid'}]}}},{status:400});
    };
    await assert.rejects(generate(connection,'',request),/HTTP 400 · 节点 #4 · model invalid/);
    assert.equal(submits,1);
    globalThis.fetch=async (_,options)=>{
        if (options.method==='POST') {submits++;return Response.json({prompt_id:'fail'});}
        return Response.json({fail:{status:{status_str:'error',messages:[['execution_error',{exception_message:'missing checkpoint'}]]}}});
    };
    await assert.rejects(generate(connection,'',request),/工作流执行失败.*missing checkpoint/);
    assert.equal(submits,2);
    globalThis.fetch=async (_,options)=>options.method==='POST' ? Response.json({prompt_id:'cancel'}) : Response.json({});
    const controller=new AbortController();
    const waiting=generate(connection,'',request,controller.signal);
    setTimeout(()=>controller.abort(),10);
    await assert.rejects(waiting,/已停止等待/);
});

test('connection probe uses the configured API prefix and checks the server response',async()=>{
    globalThis.fetch=async (url,options)=>{
        assert.equal(new URL(url).pathname,'/api/system_stats');
        assert.equal(options.headers.Authorization,'Bearer sample');
        return Response.json({system:{comfyui_version:'0.test'},devices:[]});
    };
    assert.equal(await testComfyConnection(connection.imageBase,'sample'),'0.test');
});

test('unconfirmed ComfyUI submissions expose duplicate-generation risk without automatically posting again',async()=>{
    const original=globalThis.fetch;
    const request=makeImageRequest(connection,plan,null,{seed:9});
    try {
        for (const reply of [
            ()=>{throw new TypeError('connection lost');},
            ()=>new Response('',{status:503}),
            ()=>new Response('truncated response',{status:200}),
            ()=>Response.json({number:1}),
            ()=>Response.json({prompt_id:'not a valid id'})
        ]) {
            let posts=0;
            globalThis.fetch=async (_url,options)=>{
                assert.equal(options.method,'POST');
                posts++;
                return reply();
            };
            await assert.rejects(generate(connection,'',request),error=>{
                assert.equal(error.comfySubmissionUnknown,true);
                assert.equal(error.comfyTask,undefined);
                assert.match(error.message,/提交状态未知.*队列和历史.*重复生成/);
                return true;
            });
            assert.equal(posts,1);
        }
    } finally {globalThis.fetch=original;}
});

test('confirmed rejection and cancellation before sending do not claim an unknown submission',async()=>{
    const original=globalThis.fetch;
    const request=makeImageRequest(connection,plan,null,{seed:9});
    let posts=0;
    try {
        globalThis.fetch=async ()=>{
            posts++;
            return Response.json({error:{message:'Invalid graph'}},{status:400});
        };
        await assert.rejects(generate(connection,'',request),error=>{
            assert.equal(error.comfySubmissionUnknown,undefined);
            assert.match(error.message,/HTTP 400.*Invalid graph/);
            return true;
        });
        await assert.rejects(generate({...connection,imageBase:'invalid-url'},'',request),error=>{
            assert.equal(error.comfySubmissionUnknown,undefined);
            assert.match(error.message,/HTTP\(S\) 地址/);
            return true;
        });
        const controller=new AbortController();
        controller.abort();
        await assert.rejects(generate(connection,'',request,controller.signal),error=>{
            assert.equal(error.comfySubmissionUnknown,undefined);
            assert.match(error.message,/已取消等待/);
            return true;
        });
        assert.equal(posts,1);
    } finally {globalThis.fetch=original;}
});

test('cancelling while the submission response is pending retains the unknown-status flag',async()=>{
    const original=globalThis.fetch;
    const request=makeImageRequest(connection,plan,null,{seed:9});
    const controller=new AbortController();
    let posts=0;
    try {
        globalThis.fetch=async (_url,options)=>{
            posts++;
            controller.abort();
            options.signal.throwIfAborted();
        };
        await assert.rejects(generate(connection,'',request,controller.signal),error=>{
            assert.equal(error.comfySubmissionUnknown,true);
            assert.equal(error.comfyTask,undefined);
            assert.match(error.message,/提交状态未知/);
            return true;
        });
        assert.equal(posts,1);
    } finally {globalThis.fetch=original;}
});
