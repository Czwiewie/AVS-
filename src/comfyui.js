const COMFY_JSON_LIMIT = 2 * 1024 * 1024;
const comfyRecord = value => value && typeof value==='object' && !Array.isArray(value);
const comfyToken = {positive:'{{positive}}',negative:'{{negative}}'};

function parseComfyWorkflow(raw) {
    if (typeof raw!=='string' || raw.length>COMFY_JSON_LIMIT) throw Error('工作流 JSON 超过 2 MiB。');
    let data;
    try { data=JSON.parse(raw.replace(/^\uFEFF/,'')); } catch { throw Error('无法读取 ComfyUI 工作流 JSON。'); }
    const graph = comfyRecord(data?.prompt) ? data.prompt : data;
    if (!comfyRecord(graph) || Array.isArray(graph.nodes)) throw Error('请在 ComfyUI 导出 API 格式工作流。');
    const nodes=Object.entries(graph);
    if (!nodes.length || nodes.length>1000 || nodes.some(([id,node])=>
        !/^[\w:.-]{1,100}$/.test(id) || !comfyRecord(node?.inputs) || typeof node.class_type!=='string')) {
        throw Error('工作流缺少有效的 API 节点。');
    }
    return graph;
}

function comfySlots(graph) {
    return Object.entries(graph).flatMap(([node,{inputs,class_type,_meta}]) => Object.entries(inputs).flatMap(([key,value])=>{
        if (typeof value!=='string' || (!/text|prompt|^clip_l$|^t5xxl$/i.test(key) && !/String/i.test(class_type) &&
            !Object.values(comfyToken).some(token=>value.includes(token)))) return [];
        return [{id:JSON.stringify([node,key]),node,key,value,
            label:'#'+node+' · '+String(_meta?.title || class_type).slice(0,80)+' · '+key}];
    }));
}

function comfyLinkedSlots(graph,slots,keys) {
    const visited=new Set();
    function follow(value) {
        if (!Array.isArray(value) || value.length!==2 || !Object.hasOwn(graph,value[0]) || visited.has(String(value[0]))) return [];
        const node=String(value[0]);
        visited.add(node);
        const matches=slots.filter(field=>field.node===node);
        return matches.length ? matches : Object.values(graph[node].inputs).flatMap(follow);
    }
    return Object.values(graph).flatMap(({inputs})=>keys.flatMap(key=>follow(inputs[key])));
}

export function importComfyWorkflow(raw,name) {
    const graph=parseComfyWorkflow(raw);
    const slots=comfySlots(graph);
    const negative=comfyLinkedSlots(graph,slots,['negative']);
    const positive=comfyLinkedSlots(graph,slots,['positive','conditioning']).filter(slot=>!negative.includes(slot));
    const get = (kind,matches) => {
        if (slots.some(slot=>slot.value.includes(comfyToken[kind]))) return 'markers';
        if (matches.length===1) return matches[0].id;
        return matches.length && matches.every(slot=>slot.node===matches[0].node) ?
            JSON.stringify([matches[0].node]) : '';
    };
    const outputs=Object.keys(graph).filter(id=>graph[id].class_type==='SaveImage');
    return {name:name.trim().slice(0,100)||'ComfyUI 工作流',graph,
        positive:get('positive',positive.length ? positive : slots.filter(slot=>!negative.includes(slot))),
        negative:get('negative',negative),
        output:outputs.length===1 ? outputs[0] : ''};
}

const hasComfyMarker = slot => Object.values(comfyToken).some(token=>slot.value.includes(token));
const isComfySlotBound = (slot,binding,kind) => binding==='markers' ? slot.value.includes(comfyToken[kind]) :
    !hasComfyMarker(slot) && (slot.id===binding || JSON.stringify([slot.node])===binding);

export function comfyWorkflowChoices(workflow) {
    if (!workflow?.graph) return {positive:[],negative:[],outputs:[]};
    const {graph}=workflow, slots=comfySlots(graph);
    const writable=slots.filter(slot=>!hasComfyMarker(slot));
    const groups=Object.keys(graph).filter(id=>writable.filter(slot=>slot.node===id).length>1)
        .map(id=>({id:JSON.stringify([id]),label:'#'+id+' · 全部文本栏'}));
    const choices = kind => slots.some(slot=>slot.value.includes(comfyToken[kind])) ?
        [{id:'markers',label:'使用工作流内的 '+comfyToken[kind]}] : [...writable,...groups];
    return {positive:choices('positive'),negative:choices('negative'),
        outputs:Object.entries(graph).map(([id,node])=>({id,label:'#'+id+' · '+String(node._meta?.title||node.class_type).slice(0,80)}))};
}

export function validateComfyWorkflow(workflow) {
    if (!workflow?.graph) throw Error('请先到「连接 → ComfyUI」导入 API 格式工作流。');
    const choices=comfyWorkflowChoices(workflow);
    if (!choices.positive.some(slot=>slot.id===workflow.positive)) throw Error('请在 ComfyUI 设置中选择接收正面提示词的节点。');
    const overlap=comfySlots(workflow.graph).some(slot=>!hasComfyMarker(slot) &&
        isComfySlotBound(slot,workflow.positive,'positive') && isComfySlotBound(slot,workflow.negative,'negative'));
    if (workflow.negative && (!choices.negative.some(slot=>slot.id===workflow.negative) || overlap)) {
        throw Error('请为负面词选择不同的节点输入，或沿用工作流。');
    }
    if (workflow.output && !Object.hasOwn(workflow.graph,workflow.output)) throw Error('请选择有效的 ComfyUI 输出节点。');
}

export function buildComfyRequest(workflow,mode,prompt,draw={}) {
    validateComfyWorkflow(workflow);
    const graph=structuredClone(workflow.graph);
    const injected={};
    for (const kind of ['positive','negative']) {
        const binding=workflow[kind];
        injected[kind]=[];
        if (!binding) continue;
        for (const slot of comfySlots(workflow.graph)) {
            if (!isComfySlotBound(slot,binding,kind)) continue;
            if (binding==='markers') {
                const value=slot.value.replace(/{{(positive|negative)}}/g,(token,key)=>workflow[key]==='markers' ? prompt[key] : token);
                graph[slot.node].inputs[slot.key]=value;
                if (!injected[kind].includes(value)) injected[kind].push(value);
            } else {
                graph[slot.node].inputs[slot.key]=prompt[kind];
                if (!injected[kind].includes(prompt[kind])) injected[kind].push(prompt[kind]);
            }
        }
    }
    const seed=draw.seed==null || draw.seed==='' ? crypto.getRandomValues(new Uint32Array(1))[0] : Number(draw.seed);
    let hasSeed=false;
    for (const {inputs} of Object.values(graph)) {
        for (const key of ['seed','noise_seed']) {
            if (typeof inputs[key]!=='number' && inputs[key]!=='{{seed}}') continue;
            inputs[key]=seed;
            hasSeed=true;
        }
    }
    const details={workflow,mode,seed:hasSeed ? seed : undefined,positive:injected.positive.join('\n'),negative:injected.negative.join('\n')};
    return {path:'/prompt',model:workflow.name,body:{prompt:graph},prompt:details.positive,comfy:details};
}

function comfyUrl(base,path,query) {
    let url;
    try { url=new URL(base.trim()); } catch { throw Error('请填写 ComfyUI 的 HTTP(S) 地址。'); }
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw Error('ComfyUI 须使用有效的 HTTP(S) 地址。');
    }
    url.pathname=url.pathname.replace(/\/+$/,'').replace(/\/prompt$/,'')+path;
    if (query) url.search=new URLSearchParams(query);
    return url;
}

function comfyError(data,key) {
    const node=Object.entries(data?.node_errors || {})[0];
    const problem=node?.[1]?.errors?.[0];
    const detail=problem?.details || problem?.message || data?.error?.message || data?.message;
    const reason=typeof detail==='string' ? (key ? detail.replaceAll(key,'***') : detail).slice(0,260) : '';
    return (node ? ' · 节点 #'+node[0] : '')+(reason ? ' · '+reason : '');
}

async function comfyFetch(base,path,key,signal,{body,query}={}) {
    const headers={};
    if (body) headers['Content-Type']='application/json';
    if (key) headers.Authorization='Bearer '+key;
    try {
        return await fetch(comfyUrl(base,path,query),{
            method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers,signal,
            credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'
        });
    } catch (error) {
        signal.throwIfAborted();
        if (error instanceof TypeError) throw Error('浏览器无法访问 ComfyUI。请检查地址、HTTPS 与跨域设置。');
        throw error;
    }
}

async function comfyJson(response,key) {
    const data=await response.json().catch(()=>null);
    if (!response.ok) throw Error('ComfyUI HTTP '+response.status+comfyError(data,key));
    if (!comfyRecord(data)) throw Error('ComfyUI 未返回有效的 API 数据。');
    return data;
}

function waitComfyPoll(signal,seconds) {
    return new Promise((resolve,reject)=>{
        if (signal.aborted) return reject(signal.reason);
        const abort=()=>{clearTimeout(timer);reject(signal.reason);};
        const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},seconds);
        signal.addEventListener('abort',abort,{once:true});
    });
}

export async function testComfyConnection(base,key,signal) {
    const timed=AbortSignal.timeout(10000);
    const combined=signal ? AbortSignal.any([signal,timed]) : timed;
    try {
        const data=await comfyJson(await comfyFetch(base,'/system_stats',key,combined),key);
        if (!data.system) throw Error('此地址没有返回 ComfyUI 系统信息。');
        return data.system.comfyui_version || data.system.comfyui_frontend_version || '';
    } catch(error) {
        if (timed.aborted && !signal?.aborted) throw Error('连接 ComfyUI 超时。');
        throw error;
    }
}

export async function generateWithComfy(config,key,request,signal,readImage,onReceiving,pollMs=1000) {
    const timed=AbortSignal.timeout(900000);
    const combined=signal ? AbortSignal.any([signal,timed]) : timed;
    let id;
    try {
        const send=path=>comfyFetch(config.imageBase,path,key,combined);
        const submitted=await comfyJson(await comfyFetch(config.imageBase,'/prompt',key,combined,{body:request.body}),key);
        id=submitted.prompt_id;
        if (typeof id!=='string' || !/^[\w-]{1,120}$/.test(id)) {
            throw Error('ComfyUI 提交后未返回任务编号'+comfyError(submitted,key));
        }
        while (true) {
            combined.throwIfAborted();
            const history=await comfyJson(await send('/history/'+encodeURIComponent(id)),key);
            const result=history[id];
            if (result) {
                const {status,outputs={}}=result;
                if (status?.status_str==='error') {
                    const last=status.messages?.findLast(entry=>entry?.[0]==='execution_error')?.[1];
                    throw Error('ComfyUI 工作流执行失败'+comfyError({message:last?.exception_message},key));
                }
                const selected=request.comfy.workflow.output;
                const groups=selected ? [outputs[selected]] : Object.values(outputs);
                const images=groups.flatMap(group=>Array.isArray(group?.images) ? group.images : []).filter(img=>
                    typeof img?.filename==='string' && ['output','temp'].includes(img.type));
                const item=images.find(img=>img.type==='output') ?? images[0];
                if (item) {
                    onReceiving?.();
                    const query={filename:item.filename,subfolder:item.subfolder || '',type:item.type};
                    const downloaded=await comfyFetch(config.imageBase,'/view',key,combined,{query});
                    if (!downloaded.ok) throw Error('ComfyUI 图片下载响应 HTTP '+downloaded.status+'。');
                    return await readImage(downloaded,combined);
                }
                if (status?.completed || status?.status_str==='success') throw Error('ComfyUI 工作流完成但未返回图片，请核对输出节点。');
            }
            await waitComfyPoll(combined,pollMs);
        }
    } catch(error) {
        if (signal?.aborted) throw Error(id ? '已停止等待，ComfyUI 任务仍可在服务端查看。':'已取消等待。');
        if (timed.aborted) throw Error('等待 ComfyUI 超过 15 分钟'+(id ? ' · 任务 '+id : '。'));
        throw error;
    }
}
