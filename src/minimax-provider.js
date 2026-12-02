// MiniMax native image protocols, checked 2026-12-01 against official docs:
// https://platform.minimax.io/docs/guides/image-generation.md
// https://platform.minimax.cn/docs/guides/image-generation.md
// https://platform.minimax.io/docs/api-reference/image-generation-h3-generations
// https://platform.minimax.io/docs/api-reference/image-generation-h3-edits
// https://platform.minimax.io/docs/api-reference/image-generation-i2i
// H3 image edits always enhance prompts; the caller must not use that path for
// a locked artist string. Pure text generation disables prompt enhancement.
export const MINIMAX_PATH='/images/generations';
export const MINIMAX_PROVIDER={
    label:'MiniMax 原生图片',base:'https://api.minimax.io/v1',
    models:{
        'MiniMax-H3-Image':'MiniMax H3 Image',
        'MiniMax-H3-Image-Highspeed':'MiniMax H3 Image Highspeed',
        'image-01':'MiniMax Image 01 · 旧版',
        'image-01-live':'MiniMax Image 01 Live · 旧版，按账户开放'
    }
};
const MODERN=new Set(['MiniMax-H3-Image','MiniMax-H3-Image-Highspeed']);
const LEGACY=new Set(['image-01','image-01-live']);
const ASPECTS=['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9'];
const LEGACY_ASPECTS=['1:1','16:9','4:3','3:2','2:3','3:4','9:16','21:9'];
const IMAGE_LIMIT=10*1024*1024; // Mobile cap, below H3's server-side per-file limit.
const BODY_LIMIT=64*1024*1024;

export function minimaxOptions(model) {
    const modern=MODERN.has(model),legacy=LEGACY.has(model);
    return {aspects:legacy?LEGACY_ASPECTS.filter(r=>model!=='image-01-live'||r!=='21:9'):[...ASPECTS],
        resolutions:legacy?['原生']:['1K','2K','4K'],qualities:[],supported:modern||legacy,
        modern,watermark:legacy,referenceCapacity:minimaxReferenceCapacity(model)};
}

export function minimaxReferenceCapacity(model) {
    return MODERN.has(model)?4:LEGACY.has(model)?1:0;
}

export function minimaxImagePath(model,hasImages=false) {
    if (MODERN.has(model)) return hasImages?'/images/edits':MINIMAX_PATH;
    if (LEGACY.has(model)) return '/image_generation';
    throw Error('请选择已支持的 MiniMax H3 Image、Highspeed 或 Image 01 型号。');
}

// Near-budget inputs cannot be measured exactly without the model tokenizer.
// This explicit estimate prevents silent loss without changing the source text.
export function minimaxPromptBudgetInfo(prompt) {
    let ascii='',unicode=0;
    for (const char of typeof prompt==='string'?prompt:'') {
        if (char.codePointAt(0)<=127) ascii+=char;
        else if (/\s/u.test(char)) continue;
        else unicode+=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char)?1:2;
    }
    const fragments=ascii.match(/[A-Za-z]+|\d{1,3}|[^\sA-Za-z0-9]/g)?.length || 0;
    const estimatedTokens=Math.ceil(Math.max(ascii.length/4,fragments)+unicode);
    return {estimatedTokens,limit:4096,approximate:true,exceedsLimit:estimatedTokens>4096};
}

function referenceData(input,modern) {
    const image=input?.image??input,type=image?.type==='image/jpg'?'image/jpeg':image?.type,data=image?.data;
    const types=modern?['image/png','image/jpeg','image/webp']:['image/png','image/jpeg'];
    if (!types.includes(type)||typeof data!=='string'||!data||data.length>Math.ceil(IMAGE_LIMIT*4/3)+4||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length%4===1) {
        throw Error('MiniMax 参考图须为 10 MiB 以内的 '+(modern?'PNG、JPEG 或 WebP。':'PNG 或 JPEG。'));
    }
    let bytes;
    try {bytes=atob(data);} catch {throw Error('MiniMax 参考图 Base64 无效。');}
    if (!bytes.length||bytes.length>IMAGE_LIMIT||image.blob?.size>IMAGE_LIMIT) throw Error('MiniMax 参考图超过当前工坊的 10 MiB 上限。');
    if (modern&&(image.width!==undefined||image.height!==undefined)) {
        const width=image.width,height=image.height;
        if (!Number.isInteger(width)||!Number.isInteger(height)||width<128||height<128||width>8192||height>8192||Math.max(width,height)/Math.min(width,height)>4) {
            throw Error('MiniMax H3 参考图宽高须为 128～8192 像素，长短边比例不能超过 4:1。');
        }
    }
    return 'data:'+type+';base64,'+data;
}

export function minimaxBody(connection,prompt,images=[]) {
    const model=connection?.imageModel,options=minimaxOptions(model);
    minimaxImagePath(model,!!images?.length);
    if (typeof prompt!=='string'||!prompt.trim()) throw Error('MiniMax 图片提示词为空。');
    const length=Array.from(prompt.trim()).length,limit=options.modern?32000:1500;
    if (length>limit) throw Error('当前 MiniMax 型号的提示词超过 '+limit+' 字符，本次未提交，也未改写或截短提示词。'+
        (options.modern?'请精简本轮画面。':'请改用 H3 型号或精简本轮画面；原画师串保持不变。'));
    if (!Array.isArray(images)||images.length>minimaxReferenceCapacity(model)) {
        throw Error(options.modern?'MiniMax H3 工坊线路最多发送四张参考图。':'MiniMax Image 01 只允许一张人物肖像参考，不能用作画风原图。');
    }
    if (options.modern&&!images.length) {
        const budget=minimaxPromptBudgetInfo(prompt);
        if (budget.exceedsLimit) throw Error('MiniMax H3 关闭扩写时仅约前 4096 Token 生效；当前估算约 '+budget.estimatedTokens+
            ' Token（仅近似估算）。为避免末尾人物或画师串丢失，本次未提交，也未改写或截短提示词。请精简本轮画面。');
    }
    const aspect=connection.minimaxAspect||'2:3',resolution=connection.minimaxResolution||(options.modern?'2K':'原生');
    if (!options.aspects.includes(aspect)||!options.resolutions.includes(resolution)) throw Error('请选择当前 MiniMax 型号支持的画幅与分辨率。');
    const watermark=connection.minimaxWatermark??'default';
    if (!['default','on','off'].includes(watermark)) throw Error('MiniMax 水印设置无效。');
    if (options.modern&&watermark!=='default') throw Error('MiniMax H3 原生接口没有水印开关，请选择跟随服务端。');
    const body=options.modern?{model,prompt,n:1,aspect_ratio:aspect,area:resolution,output_format:'png',response_format:'b64_json',stream:false}:
        {model,prompt,n:1,aspect_ratio:aspect,response_format:'base64',prompt_optimizer:false};
    if (images.length) {
        const values=images.map(image=>referenceData(image,options.modern));
        if (options.modern) body.images=values.map(image_url=>({image_url}));
        else body.subject_reference=values.map(image_file=>({type:'character',image_file}));
    } else if (options.modern) body.disable_prompt_enhanced=true;
    if (!options.modern&&watermark!=='default') body.aigc_watermark=watermark==='on';
    if (new TextEncoder().encode(JSON.stringify(body)).length>BODY_LIMIT) throw Error('MiniMax 请求体超过 64 MiB，未发送，请减少参考图。');
    return body;
}

function cleanMessage(value) {
    return String(value??'').replace(/Bearer\s+\S+/gi,'Bearer ***').replace(/\bsk-[A-Za-z0-9_-]+/g,'***').slice(0,180);
}

function outputBase64(value) {
    if (typeof value!=='string'||!value||value.length>90*1024*1024) throw Error('MiniMax 返回了无效的图片数据。');
    const raw=value.startsWith('data:')?value.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/)?.[1]:value;
    if (!raw||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)||raw.length%4===1) throw Error('MiniMax 返回了无效的图片 Base64。');
    return {b64_json:raw};
}

function outputUrl(value) {
    let url;
    try {url=new URL(value);} catch {throw Error('MiniMax 返回了无效的图片地址。');}
    if (typeof value!=='string'||value.length>8192||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.hash) throw Error('MiniMax 返回的图片链接不符合读取要求。');
    return {url:value};
}

export function minimaxFinalImage(payload) {
    if (!payload||typeof payload!=='object') throw Error('MiniMax 图片接口未返回有效结果。');
    const error=payload.error,base=payload.base_resp;
    if (error||base?.status_code!==undefined&&Number(base.status_code)!==0) {
        throw Error('MiniMax 返回错误 · '+cleanMessage(error?.code??base?.status_code??'服务错误')+
            (error?.message||base?.status_msg?' · '+cleanMessage(error?.message??base?.status_msg):''));
    }
    const rows=payload.data;
    if (Array.isArray(rows)) {
        const failures=[];
        for (const row of rows) {
            if (row?.error) {failures.push(cleanMessage(row.error.message??row.error.code));continue;}
            if (row?.b64_json) return outputBase64(row.b64_json);
            if (row?.url) return outputUrl(row.url);
        }
        throw Error('MiniMax 未返回可用图片'+(failures.length?' · '+failures.join(' / '):'。'));
    }
    if (Array.isArray(rows?.image_base64)&&rows.image_base64.length) return outputBase64(rows.image_base64[0]);
    if (Array.isArray(rows?.image_urls)&&rows.image_urls.length) return outputUrl(rows.image_urls[0]);
    if (payload.task_id||payload.id) throw Error('MiniMax 仅返回任务或跟踪编号，没有成图；未自动重新提交。');
    throw Error('MiniMax 未返回可用图片，请核对模型、图片接口和服务端结果。');
}
