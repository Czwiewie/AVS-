// DashScope synchronous image protocol. This is not the text chat API, an
// OpenAI multipart edit API, or the legacy asynchronous image-synthesis API.
// Sources (checked 2026-12-01):
// https://help.aliyun.com/zh/model-studio/qwen-image-api
// https://help.aliyun.com/zh/model-studio/qwen-image-edit-api
// https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference
export const QWEN_PATH='/api/v1/services/aigc/multimodal-generation/generation';
export const QWEN_PROVIDER={
    label:'阿里云原生 · Qwen-Image',
    base:'https://dashscope.aliyuncs.com',
    models:{
        'qwen-image-2.0-pro':'Qwen-Image 2.0 Pro',
        'qwen-image-2.0':'Qwen-Image 2.0',
        'qwen-image-3.0-pro':'Qwen-Image 3.0 Pro',
        'qwen-image-3.0':'Qwen-Image 3.0',
        'qwen-image-2.1-pro':'Qwen-Image 2.1 Pro',
        'qwen-image-2.1-turbo':'Qwen-Image 2.1 Turbo',
        'qwen-image-2.0-pro-2026-06-22':'Qwen-Image 2.0 Pro · 2026-06-22',
        'qwen-image-2.0-pro-2026-04-22':'Qwen-Image 2.0 Pro · 2026-04-22',
        'qwen-image-2.0-pro-2026-03-03':'Qwen-Image 2.0 Pro · 2026-03-03',
        'qwen-image-2.0-2026-03-03':'Qwen-Image 2.0 · 2026-03-03'
    }
};
const ASPECTS=['1:1','2:3','3:2','3:4','4:3','9:16','16:9','21:9'];
const RESOLUTIONS=['1K','2K'];
const FIXED_SIZES={'1:1':'1328*1328','4:3':'1472*1104','3:4':'1104*1472','16:9':'1664*928','9:16':'928*1664'};
const LEGACY=/^qwen-image(?:-(?:max|plus))?(?:-\d{4}-\d{2}-\d{2})?$/;
const MODERN=/^qwen-image-(2\.0(?:-pro)?|2\.1-(?:pro|turbo)|3\.0(?:-pro)?)(?:-(\d{4}-\d{2}-\d{2}))?$/;
const IMAGE_LIMIT=10*1024*1024;
const IMAGE_TYPES=new Set(['image/png','image/jpeg','image/webp']);

function modelFamily(model) {
    if (typeof model!=='string' || model.length>160 || model!==model.trim()) return null;
    const match=MODERN.exec(model);
    if (!match) return null;
    if (match[2]) {
        const date=new Date(match[2]+'T00:00:00Z');
        if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,10)!==match[2]) return null;
    }
    return {family:match[1],known:Object.hasOwn(QWEN_PROVIDER.models,model)};
}

export function qwenOptions(model) {
    const legacy=typeof model==='string' && LEGACY.test(model);
    return {aspects:legacy?Object.keys(FIXED_SIZES):[...ASPECTS],resolutions:legacy?['原生']:[...RESOLUTIONS],qualities:[],
        supported:!!modelFamily(model),asynchronous:legacy,referenceCapacity:qwenReferenceCapacity(model),
        ...(legacy?{fixedSizes:{...FIXED_SIZES}}:{})};
}

// The workshop deliberately stays at three images even where a provider model
// allows more. An unlisted dated alias can do text-only generation, but its
// reference-image support is not guessed.
export function qwenReferenceCapacity(model) {
    return modelFamily(model)?.known?3:0;
}

// This is a client-side estimate, not the provider's tokenizer. ASCII prose is
// estimated at four characters/token, but words and punctuation provide a lower
// bound for short tags. CJK characters and other Unicode are counted separately.
// Never shorten a locked artist prompt to fit an older model's context window.
export function qwenPromptBudgetInfo(model,prompt) {
    const info=modelFamily(model);
    const longContext=info?.known && /^(?:2\.1-|3\.0)/.test(info.family);
    const limit=longContext?4500:1300;
    let ascii='',unicodeTokens=0;
    for (const char of typeof prompt==='string'?prompt:'') {
        if (char.codePointAt(0)<=127) ascii+=char;
        else if (/\s/u.test(char)) continue;
        else unicodeTokens+=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char)?1:2;
    }
    const fragments=ascii.match(/[A-Za-z]+|\d{1,3}|[^\sA-Za-z0-9]/g)?.length || 0;
    const estimatedTokens=Math.ceil(Math.max(ascii.length/4,fragments)+unicodeTokens);
    return {estimatedTokens,limit,approximate:true,exceedsLimit:estimatedTokens>limit,
        limitKind:longContext?'recommended-maximum':info?.known?'documented-maximum':'conservative-fallback'};
}

function outputSize(aspect,resolution) {
    const [w,h]=aspect.split(':').map(Number), pixels=resolution==='2K'?2048*2048:1024*1024;
    const width=Math.floor(Math.sqrt(pixels*w/h)/16)*16;
    const height=Math.floor(Math.sqrt(pixels*h/w)/16)*16;
    if (width*height<512*512 || width*height>2048*2048) throw Error('Qwen-Image 画幅超出允许的总像素范围。');
    return width+'*'+height;
}

function imageData(input) {
    const value=input?.image ?? input;
    const type=value?.type, data=value?.data;
    if (!IMAGE_TYPES.has(type) || typeof data!=='string' || !data || data.length>Math.ceil(IMAGE_LIMIT*4/3)+4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length%4===1) throw Error('Qwen-Image 参考图须为 10 MiB 以内的 PNG、JPEG 或 WebP。');
    let raw;
    try {raw=atob(data);} catch {throw Error('Qwen-Image 参考图 Base64 无效。');}
    if (!raw.length || raw.length>IMAGE_LIMIT || value.blob?.size>IMAGE_LIMIT) throw Error('Qwen-Image 单张参考图超过 10 MiB。');
    return 'data:'+type+';base64,'+data;
}

export function qwenBody(connection,prompt,images=[]) {
    const model=connection?.imageModel;
    if (typeof model==='string' && LEGACY.test(model)) {
        throw Error('旧版 qwen-image / max / plus 使用独立异步接口，不能发到本同步连接。请使用 Qwen-Image 2.0 或更新版本，或配置相应的 ComfyUI／第三方兼容线路。');
    }
    const info=modelFamily(model);
    if (!info) throw Error('请填写支持同步生图的 Qwen-Image 2.0、2.1 或 3.0 模型名。');
    if (typeof prompt!=='string' || !prompt.trim()) throw Error('Qwen-Image 提示词为空。');
    const budget=qwenPromptBudgetInfo(model,prompt);
    if (budget.exceedsLimit) {
        const next=budget.limit===1300?'请减少当前人物或场景细节，或选用可用的 Qwen-Image 3.0 / 2.1 长提示词型号。':'请减少当前人物或场景细节。';
        const label=budget.limitKind==='recommended-maximum'?'建议预算 ':budget.limitKind==='documented-maximum'?'文档上限 ':'保守预算 ';
        throw Error('当前 Qwen-Image 提示词估算约 '+budget.estimatedTokens+' Token，超过本型号的'+label+budget.limit+' Token（仅近似估算）。'+
            '为避免服务端截断人物、穿搭或画师串，本次未提交，也未改写或截短提示词。'+next);
    }
    if (!Array.isArray(images) || images.length>qwenReferenceCapacity(model)) throw Error('当前 Qwen-Image 型号不支持所选参考图数量；未核实的日期别名只发送文字。');
    const aspect=connection.qwenAspect || '2:3',resolution=connection.qwenResolution || '1K';
    if (!ASPECTS.includes(aspect) || !RESOLUTIONS.includes(resolution)) throw Error('请选择当前 Qwen-Image 支持的画幅与分辨率。');
    const parameters={n:1,size:outputSize(aspect,resolution),prompt_extend:false,watermark:false};
    // Only the verified 3.0 aliases advertise native synchronous Base64 output.
    // Earlier models return signed image URLs, downloaded by the common layer.
    if (info.known && info.family.startsWith('3.0')) parameters.response_format='b64_json';
    return {model,input:{messages:[{role:'user',content:[...images.map(image=>({image:imageData(image)})),{text:prompt}]}]},parameters};
}

function cleanMessage(value) {
    return String(value || '').replace(/Bearer\s+\S+/gi,'Bearer ***').replace(/\bsk-[A-Za-z0-9_-]+/g,'***').slice(0,180);
}

export function qwenFinalImage(payload) {
    const nativeError=payload?.error;
    if (nativeError || payload?.code && !['200',200].includes(payload.code)) {
        throw Error('Qwen-Image 返回错误 · '+cleanMessage(nativeError?.code || payload.code || '服务错误')+
            (nativeError?.message || payload.message?' · '+cleanMessage(nativeError?.message || payload.message):''));
    }
    const output=payload?.output, choices=output?.choices;
    if (output?.task_id && (!Array.isArray(choices) || !choices.length)) {
        throw Error('Qwen-Image 返回异步任务编号；本连接要求同步接口，请核对地址，未自动重新提交。');
    }
    if (!Array.isArray(choices) || !choices.length) throw Error('Qwen-Image 未返回同步图像结果，请核对模型、地域和同步接口地址。');
    const reasons=[];
    for (const choice of choices) {
        if (choice?.finish_reason && choice.finish_reason!=='stop') {reasons.push(cleanMessage(choice.finish_reason));continue;}
        const content=choice?.message?.content;
        if (!Array.isArray(content)) continue;
        for (const part of content) {
            const value=part?.image;
            if (typeof value!=='string' || !value.trim()) continue;
            if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) && value.length<90*1024*1024) return {b64_json:value.slice(value.indexOf(',')+1)};
            let url;
            try {url=new URL(value);} catch {throw Error('Qwen-Image 返回了无效的图片地址。');}
            if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.hash || value.length>8192) throw Error('Qwen-Image 返回的图片链接不符合读取要求。');
            return {url:value};
        }
    }
    throw Error('Qwen-Image 没有返回可用图片'+(reasons.length?' · '+reasons.join(' / '):'，请查看服务端结果或内容限制说明。'));
}
