import {importComfyWorkflow,validateComfyWorkflow} from './comfyui.js';

const NODE_TYPES=['CheckpointLoaderSimple','EmptyLatentImage','CLIPTextEncode','KSampler','VAEDecode','SaveImage'];
const record=value=>value && typeof value==='object' && !Array.isArray(value);

function stringOptions(metadata,node,key) {
    const inputs=metadata[node]?.input;
    const spec=inputs?.required?.[key] ?? inputs?.optional?.[key];
    if (!Array.isArray(spec)) return [];
    const [type,options]=spec;
    const list=Array.isArray(type)?type:type==='COMBO' && !options?.remote && !options?.multiselect?options?.options:undefined;
    return Array.isArray(list)?[...new Set(list.filter(value=>typeof value==='string' && value.length && value.length<=500))]:[];
}

export function comfySimpleCatalog(metadata,version='') {
    if (!record(metadata)) throw Error('ComfyUI 未返回有效的节点清单。');
    const missing=NODE_TYPES.filter(type=>!record(metadata[type]?.input));
    if (missing.length) throw Error('简易模式需要这些标准节点：'+missing.join('、')+'。请检查服务器节点。');
    const checkpoints=stringOptions(metadata,'CheckpointLoaderSimple','ckpt_name');
    const samplers=stringOptions(metadata,'KSampler','sampler_name');
    const schedulers=stringOptions(metadata,'KSampler','scheduler');
    if (!checkpoints.length) throw Error('服务器没有公布可用的 Checkpoint 模型。请先安装兼容的 SD1.5 / SDXL 模型，或使用专家工作流。');
    if (!samplers.length || !schedulers.length) throw Error('服务器没有公布标准采样器或调度器选项，请使用专家工作流。');
    return {version,checkpoints,samplers,schedulers,loras:stringOptions(metadata,'LoraLoader','lora_name'),metadata};
}

function endpoint(base,path) {
    let url;
    try {url=new URL(String(base).trim());} catch {throw Error('请填写 ComfyUI 的 HTTP(S) 地址。');}
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error('ComfyUI 地址无效。');
    url.pathname=url.pathname.replace(/\/+$/,'').replace(/\/prompt$/,'')+path;
    return url;
}

export async function loadComfySimpleCatalog(base,key='',signal,fetcher=globalThis.fetch) {
    const timeout=AbortSignal.timeout(10000);
    const combined=signal?AbortSignal.any([signal,timeout]):timeout;
    const get=async path=>{
        const response=await fetcher(endpoint(base,path),{method:'GET',headers:key?{Authorization:'Bearer '+key}:{},
            credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:combined});
        if (!response.ok) throw Error('读取 ComfyUI 模型失败 · HTTP '+response.status);
        if (response.headers?.get('content-type')?.includes('text/html')) throw Error('ComfyUI 返回了网页，请核对 API 地址。');
        const data=await response.json();
        if (!record(data)) throw Error('ComfyUI 未返回有效的 API 数据。');
        return data;
    };
    try {
        const stats=await get('/system_stats');
        if (!record(stats.system) || !Array.isArray(stats.devices)) throw Error('此地址没有返回有效的 ComfyUI 系统信息。');
        const metadata=await get('/object_info');
        combined.throwIfAborted();
        return comfySimpleCatalog(metadata,stats.system.comfyui_version || '');
    } catch(error) {
        signal?.throwIfAborted();
        if (timeout.aborted) throw Error('读取 ComfyUI 模型超时。');
        if (error instanceof TypeError) throw Error('浏览器无法读取 ComfyUI。请检查地址、HTTPS 和跨域设置。');
        throw error;
    }
}

function number(value,min,max,label,integer=false) {
    if (value==='' || value===null || value===undefined) throw Error('请填写'+label+'。');
    const result=Number(value);
    if (!Number.isFinite(result) || result<min || result>max || integer && !Number.isInteger(result)) throw Error(label+'须为 '+min+'～'+max+' 的'+(integer?'整数':'数字')+'。');
    return result;
}

export function normalizeComfySimple(value,catalog) {
    if (!record(catalog) || !Array.isArray(catalog.checkpoints)) throw Error('请先读取当前服务器的模型清单。');
    const model=String(value?.model || '');
    if (!catalog.checkpoints.includes(model)) throw Error('所选模型不在当前服务器的 Checkpoint 清单中。');
    const sampler=String(value?.sampler || 'euler'),scheduler=String(value?.scheduler || 'normal');
    if (!catalog.samplers.includes(sampler) || !catalog.schedulers.includes(scheduler)) throw Error('所选采样器或调度器不在当前服务器清单中。');
    const width=number(value.width ?? 832,64,2048,'宽度',true),height=number(value.height ?? 1216,64,2048,'高度',true);
    if (width%64 || height%64) throw Error('简易模式宽高须为 64 的倍数。');
    const lora=String(value.lora || '');
    if (lora && !catalog.loras.includes(lora)) throw Error('所选 LoRA 不在当前服务器清单中。');
    return {model,lora,width,height,steps:number(value.steps ?? 28,1,100,'步数',true),cfg:number(value.cfg ?? 5,0,30,'CFG'),
        sampler,scheduler,loraStrength:lora?number(value.loraStrength ?? 0.8,-2,2,'LoRA 强度'):0.8};
}

export function buildComfySimpleWorkflow(value,catalog,name='简易 Checkpoint 工作流') {
    const simple=normalizeComfySimple(value,catalog);
    const node=(class_type,inputs)=>({class_type,inputs});
    const graph={
        '1':node('CheckpointLoaderSimple',{ckpt_name:simple.model}),
        '2':node('CLIPTextEncode',{text:'{{positive}}',clip:[simple.lora?'8':'1',1]}),
        '3':node('CLIPTextEncode',{text:'{{negative}}',clip:[simple.lora?'8':'1',1]}),
        '4':node('EmptyLatentImage',{width:simple.width,height:simple.height,batch_size:1}),
        '5':node('KSampler',{seed:'{{seed}}',steps:simple.steps,cfg:simple.cfg,sampler_name:simple.sampler,scheduler:simple.scheduler,
            denoise:1,model:[simple.lora?'8':'1',0],positive:['2',0],negative:['3',0],latent_image:['4',0]}),
        '6':node('VAEDecode',{samples:['5',0],vae:['1',2]}),
        '7':node('SaveImage',{images:['6',0],filename_prefix:'AVS'})
    };
    if (simple.lora) graph['8']=node('LoraLoader',{model:['1',0],clip:['1',1],lora_name:simple.lora,
        strength_model:simple.loraStrength,strength_clip:simple.loraStrength});
    for (const {class_type,inputs} of Object.values(graph)) {
        const required=catalog.metadata?.[class_type]?.input?.required;
        if (!record(required)) throw Error('服务器没有公布 '+class_type+' 的必填输入，无法安全创建简易工作流。');
        const missing=Object.keys(required).filter(key=>!Object.hasOwn(inputs,key));
        if (missing.length) throw Error('服务器的 '+class_type+' 还要求 '+missing.join('、')+'，请使用与它匹配的专家工作流。');
    }
    const workflow=importComfyWorkflow(JSON.stringify(graph),name);
    validateComfyWorkflow(workflow);
    return {workflow,simple};
}
