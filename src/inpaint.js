import {endpoint,isGptImageModel} from './api.js';
import {vibeBase64} from './nai-vibe.js';
import {readPromptCompletion,parsePromptObject} from './planning.js';

// Mask conventions: https://docs.novelai.net/en/image/inpaint/
// https://developers.openai.com/api/reference/resources/images/methods/edit
// NAI infill protocol cross-check: zhiku-tavern-helper runtime.js at 541ef951, lines 7035+.

const NAI_MODEL='nai-diffusion-4-5-full';
export function inpaintSupport(connection) {
    const protocol=connection?.imageProtocol || 'nai',model=connection?.imageModel || connection?.naiModel;
    if(protocol==='nai' && model===NAI_MODEL) return {supported:true,protocol,model:NAI_MODEL+'-inpainting'};
    if(protocol==='openai' && isGptImageModel(model)) return {supported:true,protocol,model};
    return {supported:false,protocol,reason:'当前局部修图支持 NAI 4.5 Full 和 GPT Image 编辑接口。当前线路尚未接入遮罩编辑。'};
}

export function originalEditPrompt(row) {
    if(!row?.plan?.base) throw Error('这张旧图没有保存实际提示词，无法保持原画风进行局部修图。');
    return {positive:[row.plan.base,...(row.plan.characters??[]).map(role=>role.positive)].filter(Boolean).join(', '),
        negative:[row.plan.negative,...(row.plan.characters??[]).map(role=>role.negative)].filter(Boolean).join(', ')};
}

export function appendEditInstruction(original,instruction,protocol) {
    const value=String(instruction??'').trim();
    if(!value || value.length>1200) throw Error('请用 1～1200 字说明涂选区域需要改成什么。');
    if(protocol==='nai') return original+'\n'+value;
    return original+'\n\nEdit the masked region only. Requested change: '+value+
        '\nKeep the original character identity, art direction, framing and unmasked details as close as possible. The mask is editing guidance. Do not add labels or text.';
}

export async function prepareEditInstruction(connection,instruction,signal) {
    const value=String(instruction??'').trim();
    if(!value || value.length>1200)throw Error('请用 1～1200 字说明涂选区域需要改成什么。');
    if(connection.imageProtocol!=='nai'||!/[\u3400-\u9fff]/.test(value))return value;
    if(!connection.visionKey||!connection.visionModel)throw Error('NAI 的中文修图要求需要视觉提示词 API 转成英文，或直接填写英文要求。');
    const body={model:connection.visionModel,stream:false,messages:[
        {role:'system',content:'Translate only the requested regional image edit into concise English visual phrases. Preserve requested part, material, color and details. Do not write an entire image prompt, artist names, style, quality tags, explanations or new scene details. Return JSON {"edit":"English change"}.'},
        {role:'user',content:JSON.stringify({change:value})}
    ]};
    connection.onRequest?.('vision','/chat/completions',body);
    const controller=new AbortController(),stop=()=>controller.abort(signal?.reason),timer=setTimeout(()=>controller.abort('timeout'),300000);
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
    try {
        const response=await fetch(endpoint(connection.visionBase,'/chat/completions'),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+connection.visionKey.trim()},
            body:JSON.stringify(body),signal:controller.signal,credentials:'omit',redirect:'error'});
        if(!response.ok)throw Error('修图要求转换失败 · HTTP '+response.status+'。本次未提交生图。');
        return parsePromptObject(await readPromptCompletion(response,error=>Error('修图要求转换失败。')),result=>{
            if(typeof result.edit!=='string'||!result.edit.trim()||result.edit.length>1200)throw Error('提示词模型未返回有效的局部修改要求。');
            return result.edit.trim();
        });
    }catch(error){if(controller.signal.aborted)throw Error(controller.signal.reason==='timeout'?'修图要求转换等待超时。':'已取消修图要求转换。');throw error;}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
}

async function pngSize(blob,label,limit) {
    if(!blob || blob.type!=='image/png' || !blob.size || blob.size>limit) throw Error(label+'须为有效 PNG，且不能超过 '+Math.round(limit/1024/1024)+' MiB。');
    const bytes=new Uint8Array(await blob.slice(0,24).arrayBuffer());
    if(bytes.length<24 || ![137,80,78,71,13,10,26,10].every((value,i)=>bytes[i]===value))throw Error(label+'不是 PNG 图片。');
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    return {width:data.getUint32(16),height:data.getUint32(20)};
}

export async function makeInpaintRequest(connection,{row,prompt,negative,instruction,strength=0.6,image,mask,width,height}) {
    const support=inpaintSupport(connection);
    if(!support.supported)throw Error(support.reason);
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<64||height<64||width>4096||height>4096||width*height>4194304)throw Error('局部修图画幅须为 64～4096 像素，总像素不超过 4,194,304。');
    const original=originalEditPrompt(row);
    const positive=prompt??appendEditInstruction(original.positive,instruction,support.protocol);
    const excluded=negative??original.negative;
    if(typeof positive!=='string'||!positive.trim()||positive.length>32000)throw Error('局部修图提示词为空或过长。');
    if(typeof excluded!=='string'||excluded.length>16000)throw Error('局部修图负面词过长。');
    const imageSize=await pngSize(image,'原图',32*1024*1024),maskSize=await pngSize(mask,'遮罩',4*1024*1024);
    if(imageSize.width!==width||imageSize.height!==height||maskSize.width!==width||maskSize.height!==height)throw Error('原图、遮罩和请求的尺寸必须完全相同。');
    const amount=Number(strength);
    if(!Number.isFinite(amount)||amount<0.1||amount>1)throw Error('改动强度须为 0.1～1。');
    if(support.protocol==='openai') {
        const body=new FormData();body.set('model',support.model);body.set('prompt',positive);body.set('n','1');
        body.set('image',image,'original.png');body.set('mask',mask,'mask.png');body.set('size','auto');
        return {body,path:'/images/edits',model:support.model,prompt:positive,inpaint:{strength:amount,width,height,mask:'transparent'}};
    }
    if(width%64||height%64||width>2048||height>2048||width*height>3145728)throw Error('NAI 局部修图要求宽高为 64 的倍数，单边最多 2048，总像素最多 3,145,728。');
    const draw=row.draw??{},seed=globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
    const parameters={params_version:3,width,height,scale:Number(draw.scale)||5,steps:Number(draw.steps)||28,
        sampler:draw.sampler||'k_euler_ancestral',seed,n_samples:1,image_format:'png',image:vibeBase64(new Uint8Array(await image.arrayBuffer())),
        mask:vibeBase64(new Uint8Array(await mask.arrayBuffer())),strength:amount,noise:0,extra_noise_seed:seed,add_original_image:false,
        cfg_rescale:Number(draw.rescale)||0,prefer_brownian:true,dynamic_thresholding:false,deliberate_euler_ancestral_bug:false,
        qualityToggle:false,ucPreset:0,use_coords:false,noise_schedule:'karras',negative_prompt:excluded,
        img2img:{strength:amount,color_correct:true},inpaintImg2ImgStrength:amount,
        v4_prompt:{caption:{base_caption:positive,char_captions:[]},use_coords:false,use_order:true},
        v4_negative_prompt:{caption:{base_caption:excluded,char_captions:[]},legacy_uc:false}};
    return {body:{action:'infill',input:positive,model:support.model,parameters},path:'/ai/generate-image',model:support.model,prompt:positive,
        inpaint:{strength:amount,width,height,mask:'white'}};
}

/** Convert a painted RGBA selection to the two different API mask conventions. */
export function editMaskPixels(selection,protocol) {
    const {width,height,data}=selection??{};
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||!data||data.length!==width*height*4)throw Error('局部修图遮罩数据无效。');
    const output=new Uint8ClampedArray(data.length);let selected=0;
    for(let i=0;i<data.length;i+=4) {
        const paint=data[i+3]>0;if(paint)selected++;
        if(protocol==='nai') {output[i]=output[i+1]=output[i+2]=paint?255:0;output[i+3]=255;}
        else {output[i]=output[i+1]=output[i+2]=255;output[i+3]=paint?0:255;}
    }
    if(!selected)throw Error('请先涂选需要修改的位置。');
    return {width,height,data:output,selected};
}
