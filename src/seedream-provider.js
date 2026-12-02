// Native ModelArk Images API. Keep these capabilities separate from GPT/NAI.
// Sources checked 2026-12-01:
// https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-tutorial
// https://docs.byteplus.com/en/docs/modelark/image-generation-api
// https://docs.byteplus.com/en/docs/modelark/image-generation-tutorial
// https://docs.byteplus.com/en/docs/modelark/model-list
// China legacy 4.0/4.5/5.0-lite IDs are deliberately absent from recommendations:
// https://console.volcengine.com/ark/region:cn-beijing/docs/model-deprecation-notice
// Their EOS was 2026-11-24. Family parsing remains available for user-supplied IDs.
export const SEEDREAM_PATH='/images/generations';
export const SEEDREAM_PROVIDER={
    label:'火山方舟 / BytePlus · Seedream',
    base:'https://ark.cn-beijing.volces.com/api/v3',
    customModels:true,
    models:{
        'doubao-seedream-5-5-261028':'Seedream 5.5 · 火山方舟',
        'doubao-seedream-5-0-pro-260628':'Seedream 5.0 Pro · 火山方舟',
        'doubao-seedream-5-0-flash-260915':'Seedream 5.0 Flash · 火山方舟',
        'doubao-seedream-4-0-260415':'Seedream 4.0 · 火山方舟新版',
        'doubao-seedream-4-0-20260415':'Seedream 4.0 · 火山新版别名',
        'dola-seedream-5-5-261028':'Seedream 5.5 · BytePlus',
        'dola-seedream-5-0-pro-260628':'Seedream 5.0 Pro · BytePlus',
        'dola-seedream-5-0-flash-260915':'Seedream 5.0 Flash · BytePlus',
        'seedream-5-0-260128':'Seedream 5.0 Lite · BytePlus',
        'seedream-5-0-lite-260128':'Seedream 5.0 Lite · BytePlus 同款别名',
        'seedream-4-5-251128':'Seedream 4.5 · BytePlus',
        'seedream-4-0-250828':'Seedream 4.0 · BytePlus'
    }
};

const ASPECTS=['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9'];
const RETIRED_CHINA_MODELS=new Set(['doubao-seedream-5-0-lite-260128','doubao-seedream-5-0-260128','doubao-seedream-4-5-251128','doubao-seedream-4-0-250828']);
const AREA={'1K':1024**2,'1.5K':1536**2,'2K':2048**2,'3K':3072**2,'4K':4096**2};
// The documented common 1K–2K pixel mappings; remaining ratios are fitted
// below each model's limits and below a 4096px longest side for mobile use.
const SIZES={
    '1K':{'1:1':'1024x1024','4:3':'1152x864','3:4':'864x1152','16:9':'1424x800','9:16':'800x1424','3:2':'1248x832','2:3':'832x1248','21:9':'1568x672'},
    '1.5K':{'1:1':'1536x1536','4:3':'1792x1344','3:4':'1344x1792','16:9':'2048x1152','9:16':'1152x2048','3:2':'1872x1248','2:3':'1248x1872','21:9':'2352x1008'},
    '2K':{'1:1':'2048x2048','4:3':'2368x1776','3:4':'1776x2368','16:9':'2816x1584','9:16':'1584x2816','3:2':'2496x1664','2:3':'1664x2496','21:9':'3136x1344'}
};

export function seedreamFamily(model) {
    const id=typeof model==='string'?model.trim().toLowerCase():'';
    if (/^(?:doubao-|dola-)?seedream-5[-.]5(?:-|$)/.test(id)) return '5.5';
    if (/^(?:doubao-|dola-)?seedream-5[-.]0-pro(?:-|$)/.test(id)) return '5.0-pro';
    if (/^(?:doubao-|dola-)?seedream-5[-.]0-flash(?:-|$)/.test(id)) return '5.0-flash';
    if (/^(?:doubao-|dola-)?seedream-5[-.]0-lite(?:-|$)/.test(id) || /^(?:doubao-)?seedream-5-0-260128$/.test(id)) return '5.0-lite';
    if (/^(?:doubao-|dola-)?seedream-4[-.]5(?:-|$)/.test(id)) return '4.5';
    if (/^(?:doubao-|dola-)?seedream-4[-.]0(?:-|$)/.test(id)) return '4.0';
    return 'custom';
}

export function seedreamOptions(model) {
    const family=seedreamFamily(model);
    const resolutions=family==='4.0'?['1K','2K','4K']:family==='4.5'?['2K','4K']:
        family==='5.0-lite'?['2K','3K']:family==='custom'?['2K']:['1K','1.5K','2K'];
    const minPixels=['4.5','5.0-lite'].includes(family)?3686400:921600;
    const maxPixels=family==='5.5'?8294400:['5.0-pro','5.0-flash'].includes(family)?4624220:
        family==='5.0-lite'?10404495:16777216;
    return {aspects:[...ASPECTS],resolutions,qualities:[],family,known:family!=='custom',minPixels,maxPixels};
}

export function seedreamReferenceCapacity(model) {
    // Model limits are 10 or 14. The workshop deliberately carries at most
    // one style + three identity inputs; deployment IDs need explicit knowledge.
    return seedreamFamily(model)==='custom'?0:4;
}

export function seedreamSize(model,aspect='2:3',resolution='2K') {
    const options=seedreamOptions(model);
    if (!options.aspects.includes(aspect) || !options.resolutions.includes(resolution)) {
        throw Error('当前 Seedream 模型不支持所选画幅或分辨率。');
    }
    let size=SIZES[resolution]?.[aspect];
    if (!size) {
        const [a,b]=aspect.split(':').map(Number),ratio=a/b;
        let width=Math.round(Math.sqrt(AREA[resolution]*ratio)/16)*16;
        let height=Math.round(width/ratio/16)*16;
        const scale=Math.min(1,4096/Math.max(width,height));
        width=Math.floor(width*scale/16)*16;height=Math.floor(height*scale/16)*16;
        size=width+'x'+height;
    }
    const [width,height]=size.split('x').map(Number),pixels=width*height;
    if (width<16 || height<16 || width>4096 || height>4096 || pixels<options.minPixels || pixels>options.maxPixels || width/height<1/16 || width/height>16) {
        throw Error('Seedream 画幅超出当前模型的像素范围，请换用另一画幅或分辨率。');
    }
    return size;
}

function referenceImage(value) {
    const image=value?.image ?? value;
    const type=image?.type==='image/jpg'?'image/jpeg':image?.type;
    if (!['image/png','image/jpeg','image/webp'].includes(type) || typeof image?.data!=='string') {
        throw Error('Seedream 参考图须为已读取的 PNG、JPEG 或 WebP 图片。');
    }
    const data=image.data.replace(/\s/g,'');
    if (!data || data.length>Math.ceil(30*1024*1024*4/3) || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length%4===1) {
        throw Error('Seedream 参考图数据无效或超过 30 MiB。');
    }
    return 'data:'+type+';base64,'+data;
}

export function seedreamBody(connection,prompt,images=[]) {
    const model=typeof connection?.imageModel==='string'?connection.imageModel.trim():'';
    if (!model || model.length>200 || /[\u0000-\u001f\u007f]/.test(model)) throw Error('请填写有效的 Seedream 模型名称或部署 ID。');
    let hostname='';
    try { hostname=new URL(connection.imageBase || connection.seedreamBase || '').hostname; } catch {}
    if (hostname==='ark.cn-beijing.volces.com' && RETIRED_CHINA_MODELS.has(model)) {
        throw Error('该官方旧型号已下线，请选当前模型，原提示词不改写。');
    }
    if (typeof prompt!=='string' || !prompt.trim() || prompt.length>64000) throw Error('Seedream 提示词为空或过长，请精简本轮画面内容。');
    const options=seedreamOptions(model);
    if (!Array.isArray(images) || images.length>seedreamReferenceCapacity(model)) {
        throw Error(options.known?'Seedream 工坊线路最多发送四张参考图。':'自定义 Seedream 部署 ID 尚未确认参考图能力，本线路只发送文字。');
    }
    const body={model,prompt,size:seedreamSize(model,connection.seedreamAspect || '2:3',connection.seedreamResolution || '2K'),response_format:'b64_json'};
    if (['4.0','4.5','5.0-lite'].includes(options.family)) {
        body.sequential_image_generation='disabled';body.stream=false;
    }
    if (['5.5','5.0-pro','5.0-flash','5.0-lite'].includes(options.family)) body.output_format='png';
    const watermark=connection.seedreamWatermark ?? 'default';
    if (watermark==='on' || watermark===true) body.watermark=true;
    else if (watermark==='off' || watermark===false) body.watermark=false;
    else if (watermark!=='default') throw Error('请选择跟随服务端、开启或关闭 Seedream 水印。');
    if (images.length) {
        const references=images.map(referenceImage);
        body.image=references.length===1?references[0]:references;
    }
    return body;
}
