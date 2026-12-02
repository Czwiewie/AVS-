import {SEEDREAM_PROVIDER,seedreamOptions,seedreamBody,seedreamReferenceCapacity} from './seedream-provider.js';
import {QWEN_PROVIDER,qwenOptions,qwenBody,qwenReferenceCapacity} from './qwen-provider.js';
import {MINIMAX_PROVIDER,minimaxOptions,minimaxBody,minimaxReferenceCapacity} from './minimax-provider.js';

export const NATIVE_IMAGE_PROVIDERS = {
    seedream:{...SEEDREAM_PROVIDER,customModels:true},
    qwen:{...QWEN_PROVIDER,customModels:true},
    minimax:MINIMAX_PROVIDER,
    grok: {
        label:'xAI 原生 · Grok Imagine',
        base:'https://api.x.ai/v1',
        models:{
            'grok-imagine-image-2.0':'Grok Imagine Image 2.0',
            'grok-imagine-image':'Grok Imagine Image'
        }
    },
    gemini: {
        label:'Google 原生 · Gemini Nano Banana',
        base:'https://generativelanguage.googleapis.com/v1beta',
        models:{
            'gemini-nano-banana-2.1':'Nano Banana 2.1',
            'gemini-3.1-flash-image':'Nano Banana 2',
            'gemini-3.1-flash-lite-image':'Nano Banana 2 Lite',
            'gemini-3-pro-image':'Nano Banana Pro',
            'gemini-2.5-flash-image':'Nano Banana'
        }
    }
};

const CORE_ASPECTS = ['1:1','2:3','3:2','3:4','4:3','9:16','16:9'];
const GEMINI_ASPECTS = [...CORE_ASPECTS,'4:5','5:4','21:9'];
const GEMINI_WIDE_ASPECTS = [...GEMINI_ASPECTS,'1:4','4:1','1:8','8:1'];
const GROK_ASPECTS = ['auto',...CORE_ASPECTS,'2:1','1:2','19.5:9','9:19.5','20:9','9:20'];

// Workshop limits, bounded below the providers' documented maxima.
const NATIVE_REFERENCE_CAPACITY = {
    grok:{'grok-imagine-image-2.0':4,'grok-imagine-image':1},
    gemini:{'gemini-nano-banana-2.1':4,'gemini-3.1-flash-image':4,'gemini-3.1-flash-lite-image':1,
        'gemini-3-pro-image':4,'gemini-2.5-flash-image':1}
};

export function nativeImageReferenceCapacity(protocol, model) {
    if (protocol==='minimax') return minimaxReferenceCapacity(model);
    if (protocol==='seedream') return seedreamReferenceCapacity(model);
    if (protocol==='qwen') return qwenReferenceCapacity(model);
    if (!Object.hasOwn(NATIVE_REFERENCE_CAPACITY,protocol)) return 0;
    const capacity = NATIVE_REFERENCE_CAPACITY[protocol];
    return Object.hasOwn(capacity,model) ? capacity[model] : 0;
}

export function nativeImageOptions(protocol, model) {
    if (protocol==='minimax') return minimaxOptions(model);
    if (protocol==='seedream') return seedreamOptions(model);
    if (protocol==='qwen') return qwenOptions(model);
    if (protocol === 'grok') {
        const latest = model === 'grok-imagine-image-2.0';
        return {aspects:latest ? [...GROK_ASPECTS,'21:9','5:2'] : GROK_ASPECTS,
            resolutions:['1K','2K'], qualities:latest ? ['auto','low','medium'] : []};
    }
    const legacy = model === 'gemini-2.5-flash-image';
    const pro = model === 'gemini-3-pro-image';
    const lite = model === 'gemini-3.1-flash-lite-image';
    const small = model === 'gemini-3.1-flash-image';
    return {aspects:(legacy || pro) ? GEMINI_ASPECTS : GEMINI_WIDE_ASPECTS,
        resolutions:legacy || lite ? ['1K'] : small ? ['0.5K','1K','2K','4K'] : ['1K','2K','4K'], qualities:[]};
}

// Keep both documented Google transports explicit. A complete generateContent
// URL selects its own protocol; never retry a paid Interactions call elsewhere.
// https://ai.google.dev/gemini-api/docs/generate-content/image-generation
export function geminiImageTransport(connection={}) {
    const selected=connection.geminiTransport;
    if (selected!==undefined && !['interactions','generateContent'].includes(selected)) throw Error('请选择 Gemini Interactions 或 generateContent 图片接口。');
    let complete=false;
    try {
        const base=new URL(connection.imageBase || connection.geminiBase || '');
        complete=/\/models\/[^/]+:generateContent\/?$/.test(base.pathname);
    } catch { /* The common endpoint validator reports invalid addresses. */ }
    return selected==='generateContent' || complete ? 'generateContent' : 'interactions';
}

export function geminiImagePath(connection) {
    if (geminiImageTransport(connection)==='interactions') return '/interactions';
    if (!Object.hasOwn(NATIVE_IMAGE_PROVIDERS.gemini.models,connection?.imageModel)) throw Error('请选择当前 Gemini 图片协议支持的模型。');
    return '/models/'+encodeURIComponent(connection.imageModel)+':generateContent';
}

function geminiReferenceParts(connection,prompt,inputs,generateContent) {
    if (!Array.isArray(inputs) || inputs.length>nativeImageReferenceCapacity('gemini',connection?.imageModel)) throw Error('当前 Gemini 图片型号不支持所选参考图数量。');
    const parts=generateContent?[{text:prompt}]:[{type:'text',text:prompt}];
    for (const {image,subject,style} of inputs) {
        if (!image || !['image/png','image/jpeg','image/webp'].includes(image.type) || typeof image.data!=='string' ||
            !image.data || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data) || image.data.length%4===1) throw Error('Gemini 参考图须为已读取的 PNG、JPEG 或 WebP 原图。');
        const description=style?'The preceding image is only a style reference.':'The preceding image is an identity reference for subject '+subject+'.';
        if (generateContent) parts.push({inlineData:{mimeType:image.type,data:image.data}},{text:description});
        else parts.push({type:'image',mime_type:image.type,data:image.data},{type:'text',text:description});
    }
    return parts;
}

export function geminiReferenceBody(connection,body,prompt,inputs) {
    const generateContent=geminiImageTransport(connection)==='generateContent';
    const parts=geminiReferenceParts(connection,prompt,inputs,generateContent);
    if (generateContent) {
        const {model,input,store,response_format,...native}=body;
        return {...native,contents:[{role:'user',parts}]};
    }
    const {contents,generationConfig,...native}=body;
    return {...native,input:parts};
}

export function nativeImageBody(protocol, connection, prompt) {
    if (protocol==='minimax') return minimaxBody(connection,prompt);
    if (protocol==='seedream') return seedreamBody(connection,prompt);
    if (protocol==='qwen') return qwenBody(connection,prompt);
    const model = connection.imageModel;
    if (!Object.hasOwn(NATIVE_IMAGE_PROVIDERS[protocol].models,model)) {
        throw Error('请选择当前生图协议支持的模型。');
    }
    const {aspects,resolutions,qualities} = nativeImageOptions(protocol,model);
    const aspect = connection[protocol + 'Aspect'] || '2:3';
    const resolution = connection[protocol + 'Resolution'] || '1K';
    const quality = connection.grokQuality || 'auto';
    if (!aspects.includes(aspect) || !resolutions.includes(resolution)) throw Error('当前生图模型不支持所选画幅或分辨率。');
    if (protocol === 'grok') {
        if (qualities.length && !qualities.includes(quality)) throw Error('请选择当前 Grok 模型支持的画质。');
        return {model, prompt, n:1, aspect_ratio:aspect, resolution:resolution.toLowerCase(), response_format:'b64_json',
            ...(qualities.length ? {quality} : {})};
    }
    if (geminiImageTransport(connection)==='generateContent') return {
        contents:[{role:'user',parts:[{text:prompt}]}],
        generationConfig:{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:aspect,
            ...(model==='gemini-2.5-flash-image'?{}:{imageSize:resolution})}}
    };
    return {model, input:prompt, store:false, response_format:{
        type:'image', aspect_ratio:aspect, ...(model === 'gemini-2.5-flash-image' ? {} : {image_size:resolution})
    }};
}

export function geminiFinalImage(payload) {
    if (payload?.status && payload.status !== 'completed') return null;
    if (Array.isArray(payload?.candidates)) {
        for (const candidate of payload.candidates) {
            if (candidate?.finishReason && candidate.finishReason!=='STOP') continue;
            for (const part of candidate?.content?.parts ?? []) {
                const image=part?.inlineData ?? part?.inline_data;
                const mime=image?.mimeType ?? image?.mime_type;
                if (part?.thought===true || !['image/png','image/jpeg','image/webp'].includes(mime)) continue;
                if (typeof image?.data==='string' && image.data.trim()) return image.data;
            }
        }
        return null;
    }
    const steps = Array.isArray(payload?.steps) ? payload.steps : [];
    for (const step of steps) {
        if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
        for (const part of step.content) {
            if (part?.type === 'image' && typeof part.data === 'string' && part.data.trim()) return part.data;
        }
    }
    return null;
}
