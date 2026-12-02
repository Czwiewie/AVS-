export const NAI_REFERENCE_PREPROCESS_VERSION = 'r136-1';
const freezeCanvases = values => Object.freeze(values.map(value=>Object.freeze(value)));
export const NAI_REFERENCE_CANVASES_45 = freezeCanvases([[1024,1536],[1472,1472],[1536,1024]]);
// V5 reference buckets use 64-pixel steps and at most 1024² pixels. Keeping
// the whole set avoids needlessly squeezing wide/tall references into one of
// the nine common generation sizes. Input originals remain in image storage.
export const NAI_REFERENCE_CANVASES_5 = freezeCanvases(Array.from({length:49},(_,index)=>1024+index*64)
    .flatMap(height=>{
        const width=Math.floor(1024**2/height/64)*64;
        return width===height ? [[width,height]] : [[width,height],[height,width]];
    }));

export const NAI_REFERENCE_DEFAULTS = {enabled:false,strength45:0.6,fidelity45:0.4,strength5:1.25};

function referenceOptions(options,defaultFit='contain') {
    if (!options || typeof options!=='object' || Array.isArray(options)) throw Error('NAI 参考图处理设置无效。');
    const {purpose='character',fit=defaultFit,background='#000'}=options;
    if (!['character','style'].includes(purpose)) throw Error('NAI 参考图用途须为人物或画风。');
    if (!['contain','cover','balanced'].includes(fit)) throw Error('NAI 参考图适配方式无效。');
    if (!['#000','#000000','#fff','#ffffff'].includes(background)) throw Error('NAI 参考图补边颜色无效。');
    return {purpose,fit,background};
}

export function preciseReferenceGeometry(width,height,v5,options={}) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width<=0 || height<=0 ||
        typeof v5!=='boolean') throw Error('无法读取参考图的有效尺寸或模型。');
    const {fit}=referenceOptions(options,'balanced');
    const ratio = Math.log(width/height);
    const buckets = v5 ? NAI_REFERENCE_CANVASES_5 : NAI_REFERENCE_CANVASES_45;
    const difference = ([w,h]) => Math.abs(Math.log(w/h) - ratio);
    const [w,h] = buckets.reduce((best,candidate) => difference(candidate) < difference(best) ? candidate : best);
    const contain = Math.min(w/width,h/height);
    const cover = Math.max(w/width,h/height);
    const scale = fit==='cover' || fit==='balanced' && v5 && contain/cover>=0.87 ? cover : contain;
    const drawWidth = Math.max(1,Math.round(width*scale)), drawHeight = Math.max(1,Math.round(height*scale));
    return {width:w,height:h,drawWidth,drawHeight,left:Math.round((w-drawWidth)/2),top:Math.round((h-drawHeight)/2)};
}

/** Prepare a request derivative, leaving the saved original Blob untouched. */
export async function prepareNaiReference(host,source,v5,options={}) {
    const selected=referenceOptions(options);
    const url = host.URL.createObjectURL(source);
    try {
        const image = new host.Image();
        image.src = url;
        await image.decode();
        const {width,height,drawWidth,drawHeight,left,top} = preciseReferenceGeometry(image.naturalWidth,image.naturalHeight,v5,selected);
        const canvas = host.document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d',{alpha:false});
        if (!context) throw Error('无法创建 NAI 参考图画布。');
        // Opaque compositing removes PNG alpha-channel steganographic data
        // from this derivative without touching the user's saved original.
        context.fillStyle = selected.background;
        context.fillRect(0,0,width,height);
        context.imageSmoothingQuality = 'high';
        context.drawImage(image,left,top,drawWidth,drawHeight);
        const encoded = canvas.toDataURL('image/png');
        if (typeof encoded!=='string' || !encoded.startsWith('data:image/png;base64,') ||
            encoded.length==='data:image/png;base64,'.length) {
            throw Error('无法编码 NAI 参考图。');
        }
        return encoded.slice('data:image/png;base64,'.length);
    } finally { host.URL.revokeObjectURL(url); }
}

/** Existing identity-reference callers retain the former balanced-fit policy. */
export function prepareNaiPortrait(host,source,v5) {
    return prepareNaiReference(host,source,v5,{purpose:'character',fit:'balanced'});
}

function parameterNumber(value) {
    if (typeof value!=='number' && (typeof value!=='string' || !value.trim())) return NaN;
    return Number(value);
}

export function preciseReferenceParameters(data,options,v5,type='character') {
    if (!options || typeof options!=='object' || Array.isArray(options) || typeof v5!=='boolean') {
        throw Error('NAI 精确参考的图片或参数无效。');
    }
    const types=['character','style','character&style'];
    if (v5) types.push('character_mainoutfit','character&style_anyoutfit','costume');
    if (!types.includes(type)) throw Error('当前 NAI 模型不支持此精确参考类型。');
    const max = v5 ? 5 : 1;
    const strength = parameterNumber(v5 ? options.strength5 : options.strength45);
    const fidelity = v5 ? 1 : parameterNumber(options.fidelity45);
    if (typeof data !== 'string' || !data.trim() || /\s/.test(data) || /^data:/i.test(data) ||
        !Number.isFinite(strength) || strength <= 0 || strength > max ||
        !Number.isFinite(fidelity) || fidelity < 0 || fidelity > 1) throw Error('NAI 精确参考的图片或参数无效。');
    return {
        director_reference_images:[data],
        director_reference_descriptions:[{caption:{base_caption:type,char_captions:[]},legacy_uc:false}],
        director_reference_information_extracted:[1],
        director_reference_strength_values:[strength],
        director_reference_secondary_strength_values:[v5 ? 0 : Number((1-fidelity).toFixed(3))]
    };
}
