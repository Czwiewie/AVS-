export const TASK_PRESET_LIMIT = 4000;
export const TASK_PRESETS = {
    illustration:{label:'剧情插画',text:'让用户指定的视觉重点清楚可见。保留明确的穿搭、动作和道具位置。前文只用来补全与这一幕有关的细节。'},
    comic:{label:'剧情漫画分镜',text:'相邻画格用动作、机位或视觉重点的变化讲清进展。服装、道具归属和人物位置随剧情连续变化。用短对白补充画面表达。'},
    style:{label:'参考画风提取',text:'提取这张图真正有辨识度的画法：线条轻重、形状简化、眼睛与高光结构、阴影形状和软硬边、材质画法、细节疏密及有意省略。保留可迁移的造型比例和色彩关系，不带入原人物与服装。不要用泛泛的画风名或自动添加写实细节代替观察。'}
};

export function taskPresetText(overrides, key) {
    const value = overrides?.[key];
    return typeof value === 'string' ? value.trim().slice(0,TASK_PRESET_LIMIT) : TASK_PRESETS[key]?.text ?? '';
}

export function requestPreview(data, secrets = []) {
    if (data instanceof FormData) {
        return Array.from(data.entries(),([key,value])=>({key,value:typeof value==='string' ? requestPreview(value,secrets) :
            '[附件 · '+(value.type || 'binary')+' · '+value.size+' 字节]'}));
    }
    if (Array.isArray(data)) return data.map(value=>requestPreview(value,secrets));
    if (data && typeof data==='object') return Object.fromEntries(Object.entries(data).map(([key,value])=>[
        key,/authorization|(?:api|access|auth)[_-]?(?:key|token)|password|^(?:secret|key|token)$/i.test(key) ? '[已隐藏]' :
            /reference_image|b64_json/i.test(key) ? '[参考图片数据已省略]' : requestPreview(value,secrets)
    ]));
    if (typeof data!=='string') return data;
    if (/^data:(?:image|application\/octet-stream)\//i.test(data) || /^[a-z0-9+/=]{600,}$/i.test(data)) return '[图片数据已省略]';
    return secrets.filter(Boolean).reduce((value,secret)=>value.replaceAll(secret,'[已隐藏]'),data);
}
