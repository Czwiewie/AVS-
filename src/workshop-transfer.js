import {validateComfyProfileList} from './comfy-profiles.js';
import {serializeStyleProfiles} from './style-profiles.js';
import {DRAW_BRIEF_FIELDS,readDrawBrief} from './planning.js';

const MAX_BYTES=128*1024*1024;
const MAX_IMAGE_BYTES=16*1024*1024;
const forbidden=new Set(['__proto__','prototype','constructor']);
const secret=/^(?:(?:api|nai|vision|other|comfy|grok|gemini|seedream|qwen|minimax)[_-]?key|(?:access|refresh)[_-]?token|.*(?:password|authorization|secret|credential)s?|key|token)$/i;
const arrays=new Set(['styles','artistStrings','drawingPresets','expertRecipes','comfyProfiles','comfyWorkflows','styleProfiles','connectionProfiles']);
const maps=new Set(['artistByProtocol','styleBindings','styleProfileByCard','identityBindings','fandomByCard','recipeAccents','taskPresets']);
const settingsKeys=new Set([
    'visionBase','visionModel','naiBase','naiModel','comfyBase','comfyPromptMode','imageProvider','otherProtocol','otherBase','otherModel','otherSize','otherReply',
    'geminiTransport','grokBase','grokModel','grokAspect','grokResolution','grokQuality','geminiBase','geminiModel','geminiAspect','geminiResolution',
    'seedreamBase','seedreamModel','seedreamAspect','seedreamResolution','seedreamWatermark','qwenBase','qwenModel','qwenAspect','qwenResolution',
    'minimaxBase','minimaxModel','minimaxAspect','minimaxResolution','minimaxWatermark',
    'styles','selectedStyle','style','styleName','artistStrings','artistByProtocol','drawingPresets','expertRecipes','recipeAccents','draw','preferences',
    'taskPresets','useVisionPreset','visionPresetName','naiReference','sendNaiStyle','naiStyleReference','comicAutoScan','identityBindings','fandomByCard',
    'comfyWorkflow','comfyProfiles','activeComfyProfile','comfyWorkflows','selectedComfyWorkflow','styleProfiles','activeStyleProfile','styleBindings','styleProfileByCard',
    'storagePreferences','galleryFilter','automaticDrawing','queuePreferences','queue','connectionProfiles','workBrief'
]);
function cloneSafe(value,depth=0,budget={nodes:0}) {
    if(++budget.nodes>100000 || depth>32)throw Error('配置层级或条目过多。');
    if(value===null || typeof value==='boolean')return value;
    if(typeof value==='number'){if(!Number.isFinite(value))throw Error('配置中包含无效数值。');return value;}
    if(typeof value==='string'){if(value.length>2*1024*1024)throw Error('单项配置过长。');return value;}
    if(Array.isArray(value)){if(value.length>10000)throw Error('配置列表过长。');return value.map(item=>cloneSafe(item,depth+1,budget));}
    if(!value || typeof value!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('配置格式无效。');
    const result={};
    for(const [key,item]of Object.entries(value)){
        if(forbidden.has(key))throw Error('配置包含不允许的字段。');
        if(secret.test(key) || typeof item==='function' || item===undefined)continue;
        result[key]=cloneSafe(item,depth+1,budget);
        if(typeof result[key]==='string' && /(?:url|base|endpoint)$/i.test(key)){
            try{const url=new URL(result[key]);url.username='';url.password='';for(const name of [...url.searchParams.keys()])if(secret.test(name))url.searchParams.delete(name);result[key]=url.href;}catch{}
        }
    }
    return result;
}
function validateSettings(input){
    const clean=cloneSafe(input);
    if(!clean || Array.isArray(clean))throw Error('工坊设置格式无效。');
    const settings={};
    for(const [key,value]of Object.entries(clean)){
        if(!settingsKeys.has(key))continue;
        if(arrays.has(key)){
            if(!Array.isArray(value)||value.length>2000)throw Error(key+' 列表格式无效。');
            for(const item of value){
                if(!item || Array.isArray(item)||typeof item!=='object')throw Error(key+' 条目格式无效。');
                if(item.id!=null && (typeof item.id!=='string'||item.id.length>200))throw Error(key+' 的编号无效。');
                if(item.name!=null && (typeof item.name!=='string'||item.name.length>200))throw Error(key+' 的名称无效。');
                if(key==='styles' && item.sendOriginal!==undefined && typeof item.sendOriginal!=='boolean')throw Error('参考画风原图开关须为布尔值。');
                if(key==='styles'&&(!item.id||!item.name))throw Error('参考画风须有编号与名称。');
                if(key==='artistStrings'&&(typeof item.positive!=='string'||!item.positive.trim()||!item.name))throw Error('画师串缺少名称或正面词。');
            }
        }
        if(/(?:Base|Model)$/.test(key)&&typeof value!=='string')throw Error('连接字段格式无效。');
        if(key==='geminiTransport'&&!['interactions','generateContent'].includes(value))throw Error('Gemini 图片接口设置无效。');
        if(key==='seedreamWatermark'&&!['default','on','off'].includes(value))throw Error('Seedream 水印设置格式无效。');
        if(key==='minimaxWatermark'&&!['default','on','off'].includes(value))throw Error('MiniMax 水印设置格式无效。');
        settings[key]=value;
    }
    // Migrating a preference must never arm paid automatic work on a new device.
    if(settings.automaticDrawing)settings.automaticDrawing={prepare:false,generate:false};
    if(Object.hasOwn(settings,'workBrief')){
        const brief=settings.workBrief;
        if(!brief||typeof brief!=='object'||Array.isArray(brief)||Object.entries(brief).some(([key,value])=>!Object.hasOwn(DRAW_BRIEF_FIELDS,key)||typeof value!=='string'))throw Error('批次画面要求格式无效。');
        settings.workBrief=readDrawBrief(brief);
    }
    if(settings.comfyProfiles)validateComfyProfileList(settings.comfyProfiles);
    const styleFields=['styleProfiles','styleBindings','styleProfileByCard','activeStyleProfile'];
    if(styleFields.some(key=>Object.hasOwn(settings,key))){
        for(const key of ['styleBindings','styleProfileByCard']) if(settings[key]!=null && (typeof settings[key]!=='object'||Array.isArray(settings[key])))throw Error('画风方案绑定格式无效。');
        if(settings.activeStyleProfile!=null && (typeof settings.activeStyleProfile!=='string'||settings.activeStyleProfile.length>160))throw Error('当前画风方案编号无效。');
        Object.assign(settings,serializeStyleProfiles(settings));
        const ids=new Set(settings.styleProfiles.map(row=>row.id));
        if(settings.activeStyleProfile&&!ids.has(settings.activeStyleProfile))throw Error('当前画风方案不存在。');
        for(const id of Object.values(settings.styleProfileByCard))if(id&&!ids.has(id))throw Error('角色卡绑定的画风方案不存在。');
    }
    if(settings.activeComfyProfile && (typeof settings.activeComfyProfile!=='string'||!settings.comfyProfiles?.some(row=>row.id===settings.activeComfyProfile)))throw Error('当前工作流方案不存在。');
    return settings;
}
function imageIds(value,ids=new Set()){
    if(Array.isArray(value))for(const item of value)imageIds(item,ids);
    else if(value&&typeof value==='object')for(const [key,item]of Object.entries(value)){
        if(key==='imageId'&&typeof item==='string'&&item)ids.add(item);else imageIds(item,ids);
    }
    return ids;
}
function remapImages(value,mapping){
    if(Array.isArray(value))return value.map(item=>remapImages(item,mapping));
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='imageId'&&mapping.has(item)?mapping.get(item):remapImages(item,mapping)]));
    return value;
}
function toBase64(bytes){let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);}
function decodeImage(raw){
    if(!raw||typeof raw.id!=='string'||!raw.id||raw.id.length>200 || !['image/png','image/jpeg','image/webp'].includes(raw.type)||typeof raw.data!=='string' ||
        raw.data.length>Math.ceil(MAX_IMAGE_BYTES/3)*4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw.data) || raw.data.length%4===1)throw Error('备份里的参考原图格式无效。');
    let bytes;try{bytes=Uint8Array.from(atob(raw.data),c=>c.charCodeAt(0));}catch{throw Error('参考原图编码无效。');}
    if(!bytes.length || bytes.length>MAX_IMAGE_BYTES)throw Error('参考原图为空或超过 16 MiB。');
    const png=bytes.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n);
    const jpg=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const webp=bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP';
    if(raw.type==='image/png'?!png:raw.type==='image/jpeg'?!jpg:!webp)throw Error('参考原图内容与格式不符。');
    return {...raw,blob:new Blob([bytes],{type:raw.type})};
}

export async function exportWorkshopArchive(settings,library){
    const clean=validateSettings(settings),images=[],warnings=[];
    for(const id of imageIds(clean)){
        const blob=await library.getStyleImage(id);
        if(!blob){warnings.push('未找到参考原图：'+id);continue;}
        if(blob.size>MAX_IMAGE_BYTES)throw Error('参考原图超过 16 MiB，请先缩小再备份。');
        const raw={id,type:blob.type,data:toBase64(new Uint8Array(await blob.arrayBuffer()))};
        decodeImage(raw);images.push(raw);
    }
    const archive={format:'avs-workshop-backup',version:1,createdAt:new Date().toISOString(),settings:clean,images,warnings};
    const blob=new Blob([JSON.stringify(archive)],{type:'application/json'});
    if(blob.size>MAX_BYTES)throw Error('工坊备份超过 128 MiB，请减少参考原图后重试。');
    return blob;
}

export function parseWorkshopArchive(text){
    if(typeof text!=='string'||new Blob([text]).size>MAX_BYTES)throw Error('备份文件超过 128 MiB。');
    let raw;try{raw=JSON.parse(text,(key,value)=>{if(forbidden.has(key))throw Error('非法字段');return value;});}catch{throw Error('备份不是有效 JSON，或包含不允许的字段。');}
    if(raw?.format!=='avs-workshop-backup'||raw.version!==1||!Array.isArray(raw.images)||raw.images.length>2000)throw Error('不是支持的工坊备份版本。');
    const settings=validateSettings(raw.settings),images=raw.images.map(decodeImage);
    if(settings.storagePreferences)settings.storagePreferences={...settings.storagePreferences,retentionDays:0};
    if(new Set(images.map(image=>image.id)).size!==images.length)throw Error('参考原图编号重复。');
    return {format:raw.format,version:1,settings,images,warnings:Array.isArray(raw.warnings)?raw.warnings.filter(x=>typeof x==='string').slice(0,50):[],
        summary:{styles:settings.styles?.length??0,artists:settings.artistStrings?.length??0,recipes:settings.expertRecipes?.length??0,
            workflows:settings.comfyProfiles?.length??settings.comfyWorkflows?.length??(settings.comfyWorkflow?1:0),images:images.length}};
}

export async function importWorkshopArchive({archive,current,library,mode='merge',commit,uniqueId=()=>globalThis.crypto.randomUUID()}){
    if(!['merge','replace'].includes(mode)||typeof commit!=='function')throw Error('请选择合并或替换工坊配置。');
    const incoming=validateSettings(archive.settings);
    if(!Array.isArray(archive.images)||archive.images.length>2000||archive.images.some(image=>typeof image.id!=='string'||!image.blob||image.blob.size>MAX_IMAGE_BYTES))throw Error('参考原图列表无效。');
    // New image keys prevent an interrupted import from overwriting live reference images.
    const mapping=new Map([...new Set([...imageIds(incoming),...archive.images.map(image=>image.id)])].map(id=>[id,'import-'+uniqueId()]));
    if(new Set(mapping.values()).size!==mapping.size)throw Error('导入原图编号冲突，请重试。');
    const remapped=remapImages(incoming,mapping),next=mode==='replace'?remapped:{...current};
    if(mode==='merge')for(const [key,value]of Object.entries(remapped)){
        if(arrays.has(key)){
            const existing=Array.isArray(current[key])?current[key]:[],known=new Set(existing.map(item=>item.id).filter(Boolean));
            next[key]=[...existing,...value.filter(item=>!item.id||!known.has(item.id))];
        }else if(maps.has(key)&&value&&typeof value==='object'&&!Array.isArray(value))next[key]={...value,...(current[key]??{})};
        else if(next[key]===undefined)next[key]=value;
    }
    // Existing pending work belongs to this device/chat and is neither imported nor silently discarded.
    if(current.workQueueTasks!==undefined)next.workQueueTasks=current.workQueueTasks;
    if(next.automaticDrawing)next.automaticDrawing={prepare:false,generate:false};
    if(next.storagePreferences)next.storagePreferences={...next.storagePreferences,retentionDays:0};
    // Two valid libraries can exceed their limits or conflict after merging.
    // Validate the complete result before writing even a single reference image.
    const validated=validateSettings(next);
    for(const key of ['styleProfiles','styleBindings','styleProfileByCard','activeStyleProfile'])if(Object.hasOwn(validated,key))next[key]=validated[key];
    const used=imageIds(next),entries=archive.images.filter(image=>used.has(mapping.get(image.id))).map(image=>[mapping.get(image.id),image.blob]);
    let written=false;
    try{
        await library.putStyleImages(entries);written=true;
        await commit(next);
    }catch(error){
        if(written)await Promise.all(entries.map(([id])=>library.removeStyleImage(id).catch(()=>{})));
        throw error;
    }
    return {settings:next,images:entries.length};
}

export const WORKSHOP_BACKUP_LIMIT=MAX_BYTES;
