// Vibe wire format cross-checked with ST-BaiBai-Image 71748e4e and witch-paintbox f90b4ec0.
// https://docs.novelai.net/en/image/vibetransfer/
const MODEL='nai-diffusion-4-5-full';
const SHORT='v4-5full';
const VIBE_KEY='b36a8472fe418d9f80d6bb1c54e3a6e62c62936aa7bf31dae2bcf7e929f6430f';
export const NAI_VIBE_LIMIT=16;
export const NAI_VIBE_IMAGE_LIMIT=8*1024*1024;
const FILE_LIMIT=64*1024*1024;
const ENCODING_LIMIT=4*1024*1024;
// A successful paid response must survive a failed IndexedDB write in this
// page. It is model-local, bounded and exported on request; never persisted as
// a credential. Closing the Vibe view releases any remaining temporary bytes.
const pendingEncodingWrites=new Map();
export function clearPendingNaiVibeEncodings(hash){
    if(typeof hash!=='string'){pendingEncodingWrites.clear();return;}
    for(const key of pendingEncodingWrites.keys())if(key.startsWith(hash+':') && /^(?:0\.\d{2}|1\.00)$/.test(key.slice(hash.length+1)))pendingEncodingWrites.delete(key);
}
function rememberEncoding(key,value) {
    pendingEncodingWrites.delete(key);pendingEncodingWrites.set(key,value);
    while(pendingEncodingWrites.size>NAI_VIBE_LIMIT)pendingEncodingWrites.delete(pendingEncodingWrites.keys().next().value);
}
const plain=value=>!!value && typeof value==='object' && !Array.isArray(value);
const unit=(value,fallback=1)=>Number.isFinite(Number(value)) && Number(value)>0 && Number(value)<=1 ? Math.round(Number(value)*100)/100 : fallback;
const ieKey=value=>unit(value).toFixed(2);
const newId=()=>globalThis.crypto?.randomUUID?.() ?? 'vibe-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const safeRecord=value=>plain(value)?value:{};
function rejectDangerous(value,depth=0) {
    if (depth>12) throw Error('氛围文件层级过深。');
    if (!value || typeof value!=='object') return;
    for (const [key,entry] of Object.entries(value)) {
        if (['__proto__','prototype','constructor'].includes(key)) throw Error('氛围文件包含无效字段。');
        rejectDangerous(entry,depth+1);
    }
}
export function vibeBase64(bytes) {
    let binary='';
    for(let i=0;i<bytes.length;i+=32768) binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    return btoa(binary);
}
function decode64(value,limit) {
    if (typeof value!=='string') throw Error('氛围文件中的图片或编码不是文本。');
    const clean=value.replace(/^data:image\/(?:png|jpeg|webp);base64,/,'').replace(/\s/g,'');
    if (!clean || clean.length>Math.ceil(limit*4/3)+4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length%4===1) throw Error('氛围文件中的图片或编码无效或过大。');
    let raw;try{raw=atob(clean);}catch{throw Error('氛围文件中的 Base64 无效。');}
    if(raw.length>limit) throw Error('氛围文件中的图片或编码过大。');
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function imageType(bytes) {
    if(bytes.length>=8 && [137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x)) return 'image/png';
    if(bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
    if(bytes.length>=12 && String.fromCharCode(...bytes.subarray(0,4))==='RIFF' && String.fromCharCode(...bytes.subarray(8,12))==='WEBP') return 'image/webp';
    throw Error('氛围参考只支持 PNG、JPEG 或 WebP 原图。');
}
async function hashBytes(bytes,crypto=globalThis.crypto) {
    if(!crypto?.subtle) throw Error('当前浏览器无法计算氛围参考指纹。请使用受信任的本地页面或 HTTPS。');
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export function naiVibeSupport(connection) {
    return connection?.imageProtocol==='nai' && (connection.imageModel || connection.naiModel)===MODEL;
}
export function assertNaiVibeCompatible(connection,request) {
    const params=request?.body?.parameters;
    const precise=connection?.naiPreciseReferenceActive===true ||
        ['director_reference_images','director_reference_images_cached'].some(key=>params?.[key]?.length);
    if(precise) throw Error('NAI 精确参考与氛围参考不能同时启用，请先关闭其中一种；本次未提交编码或生图请求。');
}
function referenceUnit(value,fallback,label) {
    if(value===undefined && fallback!==undefined) return fallback;
    if(typeof value!=='number' && (typeof value!=='string' || !value.trim())) throw Error(label+'须为 0.01～1。');
    const number=Number(value);
    if(!Number.isFinite(number) || number<0.01 || number>1) throw Error(label+'须为 0.01～1。');
    return Math.round(number*100)/100;
}
function cachedEncoding(item) {
    const key=ieKey(item?.informationExtracted),temporary=typeof item?.hash==='string'?pendingEncodingWrites.get(item.hash+':'+key):null;
    const value=temporary ?? item?.encodings?.[SHORT]?.[key];
    if(value===undefined || value===null || value==='') return null;
    return vibeBase64(decode64(value,ENCODING_LIMIT));
}
export function naiVibeEncodingReady(item) {
    try{return !!cachedEncoding(item);}catch{return false;}
}
/** Re-encode only the submission copy; the library keeps the original bytes. */
export async function prepareNaiVibeImage(host,source) {
    if(!source?.size || source.size>NAI_VIBE_IMAGE_LIMIT || typeof source.arrayBuffer!=='function') throw Error('氛围参考原图不存在或超过 8 MiB。');
    const bytes=new Uint8Array(await source.arrayBuffer()),type=imageType(bytes);
    if(!host?.Image || !host?.document?.createElement || !host?.URL?.createObjectURL) {
        // Small PNGs need no browser conversion. Other inputs must not be sent
        // under a guessed MIME type when a canvas is unavailable.
        if(type==='image/png' && bytes.length>=24) {
            const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=view.getUint32(16),height=view.getUint32(20);
            if(width>0 && height>0 && Math.max(width,height)<=1024) return new Blob([bytes],{type});
        }
        throw Error('当前环境无法把氛围原图转换成 NAI 编码所需的 PNG，请换用已编码参考文件。');
    }
    const url=host.URL.createObjectURL(source);
    try {
        const image=new host.Image();image.src=url;await image.decode();
        const width=image.naturalWidth,height=image.naturalHeight;
        if(!width || !height || width*height>64000000) throw Error('氛围参考图尺寸无效或超过处理上限。');
        const scale=Math.min(1,1024/Math.max(width,height)),canvas=host.document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
        const context=canvas.getContext('2d');if(!context)throw Error('无法创建氛围参考图画布。');
        context.imageSmoothingQuality='high';context.drawImage(image,0,0,canvas.width,canvas.height);
        const data=canvas.toDataURL('image/png');
        if(!data.startsWith('data:image/png;base64,'))throw Error('无法编码氛围参考 PNG。');
        return new Blob([decode64(data,NAI_VIBE_IMAGE_LIMIT)],{type:'image/png'});
    } finally {host.URL.revokeObjectURL(url);}
}
export async function naiVibeFromImage(blob,name='氛围参考') {
    if(!blob?.size || blob.size>NAI_VIBE_IMAGE_LIMIT) throw Error('氛围参考图须在 8 MiB 以内。');
    const bytes=new Uint8Array(await blob.arrayBuffer()),type=imageType(bytes);
    return {id:newId(),name:String(name).replace(/\.[^.]+$/,'').trim().slice(0,100)||'氛围参考',enabled:true,strength:0.6,
        informationExtracted:1,image:new Blob([bytes],{type}),hash:await hashBytes(bytes),encodings:{},createdAt:Date.now()};
}
export async function importNaiVibes(text) {
    if(typeof text!=='string' || new Blob([text]).size>FILE_LIMIT) throw Error('氛围参考文件超过 64 MiB。');
    let parsed;try{parsed=JSON.parse(text);}catch{throw Error('氛围参考文件不是有效 JSON。');}
    rejectDangerous(parsed);
    const entries=parsed?.identifier==='novelai-vibe-transfer-bundle'?parsed.vibes:[parsed];
    if(!Array.isArray(entries) || !entries.length || entries.length>NAI_VIBE_LIMIT) throw Error('氛围参考合集须包含 1～16 条。');
    const rows=[];
    for(const source of entries) {
        if(!plain(source) || source.identifier!=='novelai-vibe-transfer') throw Error('不是 NovelAI .naiv4vibe 参考文件。');
        let image=null;
        if(source.image) {const bytes=decode64(source.image,NAI_VIBE_IMAGE_LIMIT);image=new Blob([bytes],{type:imageType(bytes)});}
        const encodings={};
        // Preserve supported NAI model groups in exports; only V4.5 Full is sent by this version.
        for(const [model,group] of Object.entries(safeRecord(source.encodings))) {
            if(!/^v[345](?:-5)?(?:full|curated)$/.test(model) && !['v4curated','v4-5curated','v4full','v4-5full'].includes(model)) continue;
            for(const value of Object.values(safeRecord(group))) {
                if(!plain(value) || typeof value.encoding!=='string') continue;
                const encoding=vibeBase64(decode64(value.encoding,ENCODING_LIMIT));
                (encodings[model]??={})[ieKey(value.params?.information_extracted)]=encoding;
            }
        }
        if(!image && !Object.keys(encodings).length) throw Error('氛围参考没有原图或可用编码。');
        const bytes=image?new Uint8Array(await image.arrayBuffer()):new TextEncoder().encode(JSON.stringify(encodings));
        rows.push({id:newId(),name:typeof source.name==='string'?source.name.trim().slice(0,100)||'导入氛围参考':'导入氛围参考',image,
            enabled:true,strength:unit(source.importInfo?.strength,0.6),informationExtracted:unit(source.importInfo?.information_extracted),
            encodings,hash:await hashBytes(bytes),createdAt:Date.now()+rows.length});
    }
    return rows;
}
export async function exportNaiVibes(items,{bundle=true}={}) {
    if(!Array.isArray(items) || !items.length || items.length>NAI_VIBE_LIMIT) throw Error('请选择 1～16 条氛围参考。');
    const rows=[];
    for(const item of items) {
        const encodings={};
        const available={...item.encodings};
        if(typeof item.hash==='string')for(const [key,value]of pendingEncodingWrites) {
            const ie=key.startsWith(item.hash+':')?key.slice(item.hash.length+1):'';
            if(/^(?:0\.\d{2}|1\.00)$/.test(ie))available[SHORT]={...available[SHORT],[ie]:value};
        }
        for(const [model,values] of Object.entries(available)) {
            const entries=Object.entries(values),preferred=ieKey(item.informationExtracted);
            entries.sort((a,b)=>Number(b[0]===preferred)-Number(a[0]===preferred));
            for(const [index,[ie,encoding]] of entries.entries()) {
                (encodings[model]??={})[index===0?VIBE_KEY:VIBE_KEY+'-'+ie]={encoding,params:{information_extracted:Number(ie)}};
            }
        }
        rows.push({identifier:'novelai-vibe-transfer',version:1,type:item.image?'image':'encoding',id:item.hash,name:item.name,
            image:item.image?vibeBase64(new Uint8Array(await item.image.arrayBuffer())):'',encodings,createdAt:item.createdAt,
            importInfo:{model:MODEL,strength:item.strength,information_extracted:item.informationExtracted}});
    }
    const result=bundle?{identifier:'novelai-vibe-transfer-bundle',version:1,vibes:rows}:rows[0];
    const blob=new Blob([JSON.stringify(result)],{type:'application/json'});
    if(blob.size>FILE_LIMIT) throw Error('氛围参考导出超过 64 MiB，请分批导出。');
    return blob;
}

export function createNaiVibeStore(host,name='avs-visual-workshop-vibes') {
    let pending;
    function open() {
        pending??=new Promise((resolve,reject)=>{
            const request=host.indexedDB.open(name,1);
            request.onupgradeneeded=()=>{request.result.createObjectStore('items',{keyPath:'id'});request.result.createObjectStore('meta');};
            request.onerror=()=>reject(request.error??Error('无法读取氛围参考库。'));
            request.onblocked=()=>reject(Error('请先关闭其它酒馆窗口再读取氛围参考库。'));
            request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();pending=undefined;};resolve(db);};
        }).catch(error=>{pending=undefined;throw error;});
        return pending;
    }
    async function transaction(stores,mode,action) {
        const db=await open();
        return new Promise((resolve,reject)=>{
            const tx=db.transaction(stores,mode);let result;
            tx.oncomplete=()=>resolve(result);
            tx.onabort=()=>reject(tx.error??Error('氛围参考未能保存。'));
            try{action(tx,value=>result=value);}
            catch(error){try{tx.abort();}catch{}reject(error);}
        });
    }
    return {
        load:()=>transaction(['items','meta'],'readonly',(tx,set)=>{
            const items=tx.objectStore('items').getAll(),enabled=tx.objectStore('meta').get('enabled'),normalize=tx.objectStore('meta').get('normalize');
            let waiting=3;const ready=()=>{if(--waiting===0)set({items:items.result,enabled:enabled.result===true,normalize:normalize.result!==false});};
            items.onsuccess=enabled.onsuccess=normalize.onsuccess=ready;
        }),
        put:item=>transaction(['items'],'readwrite',tx=>tx.objectStore('items').put(item)),
        remove:id=>transaction(['items'],'readwrite',tx=>tx.objectStore('items').delete(id)),
        setEnabled:value=>transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').put(value===true,'enabled')),
        setNormalize:value=>transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').put(value!==false,'normalize')),
        replace:state=>transaction(['items','meta'],'readwrite',tx=>{
            const items=tx.objectStore('items');items.clear();for(const item of state.items)items.put(item);
            tx.objectStore('meta').put(state.enabled===true,'enabled');tx.objectStore('meta').put(state.normalize!==false,'normalize');
        }),
        close(){pending?.then(db=>db.close()).catch(()=>{});pending=undefined;}
    };
}

export function naiVibeEncodingEndpoint(connection) {
    const base=connection.imageBase || connection.naiBase;
    let url;try{url=new URL(base.trim());}catch{throw Error('请填写有效的 NAI 地址。');}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash) throw Error('NAI 地址格式无效。');
    const path=url.pathname.replace(/\/+$/,'').replace(/\/ai\/generate-image(?:-stream)?$/,'');
    url.pathname=path+'/ai/encode-vibe';return url.href;
}
async function encode(connection,image,model,ie,signal) {
    const key=connection.imageKey || connection.naiKey;
    if(!key?.trim()) throw Error('请先填写 NAI Token。');
    const controller=new AbortController(),stop=()=>controller.abort(signal?.reason),timer=setTimeout(()=>controller.abort('timeout'),300000);
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
    try {
        const body={image:vibeBase64(new Uint8Array(await image.arrayBuffer())),model,information_extracted:ie};
        connection.onRequest?.('image','/ai/encode-vibe',body);
        const response=await fetch(naiVibeEncodingEndpoint(connection),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key.trim()},
            body:JSON.stringify(body),signal:controller.signal,credentials:'omit',redirect:'error'});
        if(!response.ok) {void response.body?.cancel().catch(()=>{});throw Error('NAI 氛围编码失败 · HTTP '+response.status+'。本次没有提交生图任务。');}
        if(/(?:json|html|text|image\/)/i.test(response.headers.get('content-type')||'')) throw Error('NAI 氛围编码返回了文本、普通图片或错误页面，未保存为编码。');
        if(Number(response.headers.get('content-length'))>ENCODING_LIMIT) throw Error('氛围编码响应过大。');
        const reader=response.body?.getReader();
        if(!reader)throw Error('NAI 氛围编码返回了空响应。');
        const chunks=[];let length=0;
        try {
            for(;;){controller.signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>ENCODING_LIMIT)throw Error('氛围编码响应过大。');chunks.push(value);}
        }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
        const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
        if(!bytes.length || bytes.length>ENCODING_LIMIT) throw Error('NAI 氛围编码为空或过大。');
        const prefix=new TextDecoder().decode(bytes.subarray(0,120)).trim();
        let structured=false;
        if(/^[\[{]/.test(prefix)){try{JSON.parse(new TextDecoder().decode(bytes));structured=true;}catch{}}
        let ordinaryImage=false;try{imageType(bytes);ordinaryImage=true;}catch{}
        if(structured || ordinaryImage || /^(?:<!doctype|<html|\{\s*"(?:error|message)")/i.test(prefix))throw Error('氛围接口返回了错误信息或普通图片，未保存为编码。');
        return vibeBase64(bytes);
    } catch(error) {if(controller.signal.aborted)throw Error(controller.signal.reason==='timeout'?'氛围编码等待超过五分钟。':'已取消氛围编码。');throw error;}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
}
export async function prepareNaiVibes(connection,state,store,signal,{encodeMissing=false,onEncoding,prepareImage=image=>prepareNaiVibeImage(globalThis,image)}={}) {
    if(!state?.enabled) return null;
    if(!Array.isArray(state.items))throw Error('氛围参考库格式无效，请重新导入参考。');
    const items=state.items.filter(item=>item?.enabled);
    if(!items.length) return null;
    if(connection.artistString) throw Error('画师串已启用，不能同时叠加氛围参考；请先关闭其中一种。');
    if(!naiVibeSupport(connection)) throw Error('当前版本的氛围参考仅支持 NAI 4.5 Full，未向其它模型发送。');
    assertNaiVibeCompatible(connection);
    if(items.length>NAI_VIBE_LIMIT) throw Error('一次最多启用 16 条氛围参考。');
    const prepared={images:[],strengths:[],informationExtracted:[],normalize:state.normalize!==false,encoded:0,ids:[]};
    const cached=new Map();
    for(const [key,value]of pendingEncodingWrites)cached.set(key,value);
    for(const item of state.items) {
        if(typeof item?.hash!=='string' || !item.hash)continue;
        for(const [ie,value]of Object.entries(item.encodings?.[SHORT]??{})) {
            try{cached.set(item.hash+':'+ie,vibeBase64(decode64(value,ENCODING_LIMIT)));}catch{}
        }
    }
    // Preflight every enabled input before the first potentially paid call.
    // A later missing/corrupt image must not be discovered after encoding an
    // earlier reference has already consumed Anlas.
    const plans=[];
    for(const item of items) {
        signal?.throwIfAborted();
        if(typeof item.id!=='string' || !item.id || typeof item.hash!=='string' || !item.hash || item.hash.length>256)throw Error('氛围参考缺少有效标识或图片指纹，请重新导入。');
        const ie=referenceUnit(item.informationExtracted,1,'氛围信息提取度'),strength=referenceUnit(item.strength,0.6,'氛围参考强度');
        const cacheKey=item.hash+':'+ieKey(ie);
        let encoding;try{encoding=cachedEncoding(item) || cached.get(cacheKey);}catch{encoding=cached.get(cacheKey);}
        if(!encoding) {
            if(!encodeMissing) throw Error('氛围参考「'+item.name+'」尚未准备好，请先点“准备所选参考”完成编码。');
            if(!item.image) throw Error('氛围参考「'+item.name+'」没有当前模型与提取度的编码，也没有原图可重新编码。');
        }
        plans.push({item,ie,strength,cacheKey,encoding,image:!encoding?await prepareImage(item.image):null});
    }
    signal?.throwIfAborted();
    for(const plan of plans) {
        signal?.throwIfAborted();
        const {item,ie,strength,cacheKey}=plan,model=connection.imageModel || connection.naiModel;
        let encoding=plan.encoding || cached.get(cacheKey);
        if(!encoding) {
            onEncoding?.(item);
            encoding=await encode(connection,plan.image,model,ie,signal);prepared.encoded++;
            cached.set(cacheKey,encoding);
            rememberEncoding(cacheKey,encoding);
        }
        if(pendingEncodingWrites.has(cacheKey)) {
            const next={...item,encodings:{...item.encodings,[SHORT]:{...item.encodings?.[SHORT],[ieKey(ie)]:encoding}}};
            try{await store.put(next);pendingEncodingWrites.delete(cacheKey);}
            catch(error){throw Error('氛围参考「'+item.name+'」已收到编码，但缓存保存失败；本页暂存了此次编码，请重试准备或先导出合集。刷新或关闭页面可能丢失暂存编码。'+(error?.message?' '+error.message:''));}
        }
        prepared.images.push(encoding);prepared.strengths.push(strength);prepared.informationExtracted.push(ie);prepared.ids.push(item.id);
    }
    return prepared;
}
export function applyNaiVibes(request,prepared) {
    if(!prepared) return request;
    if(!request?.body?.parameters || request.body.model!==MODEL) throw Error('当前生图请求不能使用 NAI 4.5 氛围参考。');
    assertNaiVibeCompatible(null,request);
    if(!Array.isArray(prepared.images) || !Array.isArray(prepared.strengths) || !Array.isArray(prepared.informationExtracted) ||
        !prepared.images.length || prepared.images.length>NAI_VIBE_LIMIT || prepared.images.length!==prepared.strengths.length || prepared.images.length!==prepared.informationExtracted.length ||
        !Array.isArray(prepared.ids) || prepared.ids.length!==prepared.images.length) throw Error('氛围参考参数数量不一致。');
    const images=Array.from(prepared.images,value=>vibeBase64(decode64(value,ENCODING_LIMIT))),
        strengths=Array.from(prepared.strengths,value=>referenceUnit(value,undefined,'氛围参考强度')),
        informationExtracted=Array.from(prepared.informationExtracted,value=>referenceUnit(value,undefined,'氛围信息提取度'));
    if(Array.from(prepared.ids).some(value=>typeof value!=='string' || !value) || prepared.normalize!==undefined && typeof prepared.normalize!=='boolean')throw Error('氛围参考历史记录格式无效。');
    const normalize=prepared.normalize!==false;
    return {...request,vibeReferences:{ids:[...prepared.ids],strengths:[...strengths],informationExtracted:[...informationExtracted]},
        vibeSnapshot:{images:[...images],strengths:[...strengths],informationExtracted:[...informationExtracted],ids:[...prepared.ids],normalize},
        body:{...request.body,parameters:{...request.body.parameters,reference_image_multiple:images,reference_strength_multiple:strengths,
            reference_information_extracted_multiple:informationExtracted,normalize_reference_strength_multiple:normalize}}};
}
