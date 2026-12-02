// Image-input adapters only. Endpoint/model approval for nonstandard aliases is
// owned by the connection UI, never inferred from an arbitrary display name.
// Checked 2026-12-03:
// https://developers.openai.com/api/reference/resources/images/methods/edit
// https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference
const MIB=1024*1024;
const GPT_IMAGE_LIMIT=50*MIB;
const QWEN_IMAGE_LIMIT=10*MIB;
const TOTAL_IMAGE_LIMIT=64*MIB;
const QWEN_TOTAL_IMAGE_LIMIT=32*MIB;
const IMAGE_TYPES=new Set(['image/png','image/jpeg','image/webp']);
const QWEN_21=new Set(['qwen-image-2.1-pro','qwen-image-2.1-turbo']);

export function isKnownGptImageModel(model) {
    return typeof model==='string' && /(?:^|[/:])(?:gpt-image(?:[-.:]|$)|chatgpt-image-latest(?::|$))/i.test(model.trim());
}

/** Explicit modes must already be approved for this particular address/model. */
export function openaiReferenceMode(connection) {
    if(connection?.imageProtocol!=='openai')return null;
    const selected=connection.openaiReferenceMode ?? 'auto';
    if(selected==='auto')return isKnownGptImageModel(connection.imageModel)?'edits':null;
    if(selected==='edits' || selected==='qwen-json')return selected;
    throw Error('OpenAI 兼容原图参考方式无效，请重新选择。');
}

function modeCapacity(mode,model) {
    if(mode==='edits')return 4;
    if(mode==='qwen-json')return QWEN_21.has(model)?4:3;
    return 0;
}

export function openaiReferenceCapacity(connection) {
    return modeCapacity(openaiReferenceMode(connection),connection?.imageModel);
}

function imageValue(input) {return input?.image ?? input;}
function imageBytes(input,limit) {
    const image=imageValue(input);
    if(!image || !IMAGE_TYPES.has(image.type))throw Error('参考原图只支持 PNG、JPEG 或 WebP。');
    const blob=image.blob;
    if(!blob || typeof blob.arrayBuffer!=='function' || !Number.isFinite(blob.size) || blob.size<=0 || blob.size>limit) {
        throw Error('参考原图不存在、为空或超过单图 '+Math.round(limit/MIB)+' MiB 限额。');
    }
    if(blob.type && (!IMAGE_TYPES.has(blob.type) || blob.type!==image.type))throw Error('参考原图文件格式与图片声明不一致。');
    return {image,blob};
}

function qwenImageUri(image,blob) {
    const data=image.data;
    if(typeof data!=='string' || !data || data.length>Math.ceil(QWEN_IMAGE_LIMIT/3)*4 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length%4===1)throw Error('Qwen 兼容参考原图 Base64 无效或超过 10 MiB。');
    let raw;try{raw=atob(data);}catch{throw Error('Qwen 兼容参考原图 Base64 无效。');}
    if(!raw.length || raw.length>QWEN_IMAGE_LIMIT || raw.length!==blob.size)throw Error('Qwen 兼容参考图 Base64 字节长度与保存文件不一致，或超过 10 MiB。');
    return 'data:'+image.type+';base64,'+data;
}

function checkedBody(body) {
    if(!body || typeof body!=='object' || Array.isArray(body) || typeof body.model!=='string' || !body.model.trim() ||
        typeof body.prompt!=='string' || !body.prompt.trim())throw Error('附原图请求缺少模型或画面提示词。');
}

export function buildOpenAIReferenceRequest(body,inputs,mode) {
    checkedBody(body);
    if(!['edits','qwen-json'].includes(mode))throw Error('当前连接未确认可用的原图参考协议。');
    const capacity=modeCapacity(mode,body.model);
    if(!Array.isArray(inputs) || !inputs.length || inputs.length>capacity)throw Error('当前原图参考方式需要 1～'+capacity+' 张图片。');
    const limit=mode==='qwen-json'?QWEN_IMAGE_LIMIT:GPT_IMAGE_LIMIT;
    const images=inputs.map(input=>({...imageBytes(input,limit),style:input?.style===true}));
    const total=images.reduce((sum,{blob})=>sum+blob.size,0),max=mode==='qwen-json'?QWEN_TOTAL_IMAGE_LIMIT:TOTAL_IMAGE_LIMIT;
    if(total>max)throw Error('参考原图总大小超过工坊的 '+Math.round(max/MIB)+' MiB 限额。');
    if(mode==='qwen-json') {
        if(body.mask!==undefined || body.markup!==undefined || body.stream===true || Number(body.partial_images)>0)throw Error('Qwen 兼容附图接口不支持遮罩、markup、流式或局部回图。');
        if(QWEN_21.has(body.model) && body.response_format==='b64_json')throw Error('Qwen 2.1 兼容接口不支持 Base64 回图，请选择默认或 URL 回图格式。');
        if(body.size!==undefined && body.size!=='auto') {
            const match=/^(\d+)x(\d+)$/.exec(body.size);
            const width=Number(match?.[1]),height=Number(match?.[2]);
            if(!match || width*height<512**2 || width*height>2048**2 || Math.max(width/height,height/width)>8)throw Error('Qwen 兼容接口尺寸须为 auto 或有效的宽x高，总像素在 512²～2048²、长宽比不超过 8:1。');
        }
        const uris=images.map(({image,blob})=>qwenImageUri(image,blob));
        return {path:'/images/generations',body:{...body,image:uris.length===1?uris[0]:uris,prompt_extend:false}};
    }
    const fields={...body};
    if(isKnownGptImageModel(body.model))delete fields.response_format;
    // This knob is valid for 1.5. Newer models use native high input fidelity;
    // mini and unverified relay names must not receive an unsupported setting.
    if(/(?:^|[/:])gpt-image-1\.5(?:-\d{4}-\d{2}-\d{2})?$/i.test(body.model))fields.input_fidelity='high';
    else if(isKnownGptImageModel(body.model))delete fields.input_fidelity;
    const form=new FormData();
    for(const [name,value]of Object.entries(fields))if(value!==undefined && value!==null) {
        if(typeof value!=='string' && typeof value!=='number' && typeof value!=='boolean')throw Error('OpenAI 附图请求包含不支持的嵌套参数。');
        form.set(name,String(value));
    }
    for(const {image,blob,style}of images){
        const extension=({'image/png':'png','image/webp':'webp','image/jpeg':'jpg'})[blob.type || image.type];
        form.append('image[]',blob,(style?'style.':'character.')+extension);
    }
    return {path:'/images/edits',body:form};
}
