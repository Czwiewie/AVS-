import {drawOptions, MODELS} from './api.js';
import {validateComfyWorkflow} from './comfyui.js';

export const STYLE_PROFILE_LIMIT=128;
const protocols=new Set(['nai','openai','gemini','grok','comfy','seedream','qwen','minimax']);
const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const object=value=>value && typeof value==='object' && !Array.isArray(value);
const connectionFields=['imageProtocol','imageProvider','imageModel','naiModel','comfyPromptMode','comfyProfileId',
    'otherSize','otherReply','geminiTransport','grokAspect','grokResolution','grokQuality','geminiAspect','geminiResolution',
    'seedreamAspect','seedreamResolution','seedreamWatermark','qwenAspect','qwenResolution',
    'minimaxAspect','minimaxResolution','minimaxWatermark'];
const credential=/^(?:api[_-]?key|authorization|secret|password|access[_-]?token|refresh[_-]?token|token)$/i;

function referenceRecord(value,allowed,label) {
    if (!object(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value)) ||
        Object.keys(value).some(key=>!allowed.includes(key))) throw Error(label+'格式无效或包含不允许保存的字段。');
}

/** Portable drawing choices only; credentials and relay approval stay with the current connection. */
export function validateReferenceSettings(raw) {
    referenceRecord(raw,['sendOriginal','naiStyleReference'],'原图参考设置');
    if (typeof raw.sendOriginal!=='boolean') throw Error('原图参考设置的发送原图开关须为布尔值。');
    const value={sendOriginal:raw.sendOriginal};
    if (raw.naiStyleReference!==undefined) {
        const source=raw.naiStyleReference;
        referenceRecord(source,['strength45','fidelity45','strength5','fit'],'NAI 画风参考参数');
        const options={};
        for (const [key,min,max] of [['strength45',0.01,1],['fidelity45',0,1],['strength5',0.01,5]]) {
            if (source[key]===undefined) continue;
            const input=source[key];
            const numericString=typeof input==='string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input.trim());
            if (typeof input!=='number' && !numericString) throw Error('NAI 画风参考强度须为有效数字。');
            const number=Number(input);
            if (!Number.isFinite(number) || number<min || number>max) throw Error('NAI 画风参考强度超出允许范围。');
            options[key]=number;
        }
        if (source.fit!==undefined) {
            if (!['contain','cover','balanced'].includes(source.fit)) throw Error('NAI 画风参考适配方式无效。');
            options.fit=source.fit;
        }
        value.naiStyleReference=options;
    }
    return value;
}

function safeCopy(value,depth=0) {
    if (depth>32) throw Error('画风方案结构过深。');
    if (value===null || typeof value==='boolean' || typeof value==='number' && Number.isFinite(value)) return value;
    if (typeof value==='string') return value;
    if (Array.isArray(value)) return value.map(item=>safeCopy(item,depth+1));
    if (!object(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) throw Error('画风方案包含不可保存的数据。');
    const copy={};
    for (const [key,item] of Object.entries(value)) {
        if (['__proto__','prototype','constructor'].includes(key)) throw Error('画风方案含无效字段。');
        if (credential.test(key) && item) throw Error('画风方案不能保存工作流中的密钥，请使用连接设置管理凭据。');
        if (item!==undefined) copy[key]=safeCopy(item,depth+1);
    }
    return copy;
}

export function validateStyleProfileSnapshot(raw) {
    if (!object(raw) || !object(raw.style) || !['default','reference','artist'].includes(raw.style.kind)) {
        throw Error('画风方案缺少可识别的画风选择。');
    }
    const style={kind:raw.style.kind};
    if (style.kind!=='default') {
        style.id=text(raw.style.id,160);
        if (!style.id) throw Error('画风方案没有指定画风。');
    }
    const c=raw.connection;
    if (!object(c) || !protocols.has(c.imageProtocol)) throw Error('画风方案的生图线路无效。');
    const connection=Object.fromEntries(connectionFields.filter(key=>typeof c[key]==='string').map(key=>[key,text(c[key],160)]));
    if (c.comfyProfileId!==undefined) {
        if (typeof c.comfyProfileId!=='string' || !c.comfyProfileId.trim() || c.comfyProfileId.length>150 ||
            /[\u0000-\u001f\u007f]/.test(c.comfyProfileId) || ['__proto__','constructor','prototype'].includes(c.comfyProfileId)) {
            throw Error('画风方案的工作流编号无效。');
        }
        connection.comfyProfileId=c.comfyProfileId;
    }
    if (!['official','other','comfy'].includes(connection.imageProvider)) throw Error('画风方案的服务类型无效。');
    if (c.imageProtocol==='comfy' && c.imageProvider!=='comfy' || c.imageProtocol!=='comfy' && c.imageProvider==='comfy' ||
        c.imageProtocol!=='nai' && c.imageProtocol!=='comfy' && c.imageProvider!=='other') throw Error('画风方案的协议与服务类型不匹配。');
    if (!connection.imageModel && c.imageProtocol!=='comfy') throw Error('请先选择生图模型，再保存画风方案。');
    if(c.imageProtocol==='gemini' && c.geminiTransport===undefined)connection.geminiTransport='interactions';
    if (c.geminiTransport!==undefined && !['interactions','generateContent'].includes(c.geminiTransport)) throw Error('Gemini 图片接口设置无效。');
    if (c.seedreamWatermark!==undefined && !['default','on','off'].includes(c.seedreamWatermark)) throw Error('画风方案的 Seedream 水印设置无效。');
    if (c.minimaxWatermark!==undefined && !['default','on','off'].includes(c.minimaxWatermark)) throw Error('画风方案的 MiniMax 水印设置无效。');
    if (c.imageProtocol==='nai' && (!MODELS.includes(c.naiModel) || c.imageProvider==='official' && !MODELS.includes(c.imageModel))) {
        throw Error('画风方案的 NovelAI 模型格式无效。');
    }
    if (c.imageProtocol==='comfy') {
        if (!object(c.comfyWorkflow)) throw Error('请先选择 ComfyUI 工作流，再保存画风方案。');
        const serialized=JSON.stringify(c.comfyWorkflow);
        if (serialized.length>2*1024*1024) throw Error('画风方案的工作流超过 2 MiB。');
        connection.comfyWorkflow=safeCopy(c.comfyWorkflow);
        validateComfyWorkflow(connection.comfyWorkflow);
        connection.comfyPromptMode=c.comfyPromptMode==='prose'?'prose':'tags';
    }
    if (object(c.naiReference)) {
        connection.naiReference={enabled:c.naiReference.enabled===true};
        for (const [key,min,max] of [['strength45',0.05,1],['fidelity45',0,1],['strength5',0.05,5]]) {
            if (c.naiReference[key]===undefined) continue;
            const value=Number(c.naiReference[key]);
            if (!Number.isFinite(value) || value<min || value>max) throw Error('画风方案的人物参考强度无效。');
            connection.naiReference[key]=value;
        }
    }
    if (c.referenceSettings!==undefined) connection.referenceSettings=validateReferenceSettings(c.referenceSettings);
    const draw={...drawOptions(raw.draw),quality:raw.draw?.quality===true};
    let accent;
    if (raw.accent!==undefined && raw.accent!==null) {
        if (!object(raw.accent) || ![Object.prototype,null].includes(Object.getPrototypeOf(raw.accent)) ||
            Object.keys(raw.accent).some(key=>!['name','color','light'].includes(key))) throw Error('画风方案的光色补充含无效字段。');
        accent={};
        for (const [key,limit] of [['name',60],['color',180],['light',180]]) {
            const value=raw.accent[key];
            if (value===undefined) continue;
            if (typeof value!=='string' || value.length>limit) throw Error('画风方案的光色补充超过长度限制或格式无效。');
            if (value.trim()) accent[key]=value.trim();
        }
        if (!accent.color && !accent.light) throw Error('画风方案的光色补充至少需要色彩或光照。');
    }
    return {style,connection,draw,...(accent?{accent}:{})};
}

export function readStyleProfile(raw) {
    const id=text(raw?.id,160),name=text(raw?.name,60);
    if (!id || !name) throw Error('画风方案需要名称与编号。');
    return {id,name,snapshot:validateStyleProfileSnapshot(raw.snapshot)};
}

export function styleParameterKey(snapshot) {
    const {style,connection}=validateStyleProfileSnapshot(snapshot);
    return JSON.stringify([connection.imageProtocol,style.kind,style.id ?? '']);
}

export function assertStyleProfileAvailable(snapshot,settings) {
    const value=validateStyleProfileSnapshot(snapshot),{style}=value;
    const list=style.kind==='artist'?settings.artistStrings:settings.styles;
    if (style.kind!=='default' && !list?.some(item=>item.id===style.id)) {
        throw Error(style.kind==='artist'?'此方案的画师串已删除，请重新指定。':'此方案的参考画风已删除，请重新指定。');
    }
    return value;
}

// Automatic parameter bindings preserve the current quantity and seed; only an
// explicit manual profile application may replace all saved drawing settings.
export function applyBoundStyleParameters(current,bound) {
    const base=validateStyleProfileSnapshot(current),saved=validateStyleProfileSnapshot(bound);
    if (styleParameterKey(base)!==styleParameterKey(saved)) throw Error('绑定参数不属于当前画风或生图线路。');
    const accent=saved.accent ?? base.accent;
    return {...saved,style:base.style,draw:{...saved.draw,seed:base.draw.seed,count:base.draw.count},...(accent?{accent}:{})};
}

export function serializeStyleProfiles(settings) {
    const profiles=(settings.styleProfiles ?? []).map(readStyleProfile);
    if (profiles.length>STYLE_PROFILE_LIMIT || new Set(profiles.map(row=>row.id)).size!==profiles.length) throw Error('画风方案数量过多或编号重复。');
    const bindings={};
    for (const [key,value] of Object.entries(settings.styleBindings ?? {})) {
        const snapshot=validateStyleProfileSnapshot(value);
        if (key!==styleParameterKey(snapshot)) throw Error('画风参数绑定编号无效。');
        bindings[key]=snapshot;
    }
    if (Object.keys(bindings).length>STYLE_PROFILE_LIMIT) throw Error('画风参数绑定超过上限。');
    const cards={};
    for (const [key,id] of Object.entries(settings.styleProfileByCard ?? {})) {
        if (!key || key.length>500 || ['__proto__','constructor','prototype'].includes(key) || typeof id!=='string') throw Error('角色卡画风绑定无效。');
        cards[key]=id;
    }
    return {styleProfiles:profiles,styleBindings:bindings,styleProfileByCard:cards,
        activeStyleProfile:text(settings.activeStyleProfile,160)};
}
