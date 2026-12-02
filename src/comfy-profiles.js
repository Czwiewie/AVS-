import {comfySeedBinding,comfyWorkflowChoices,importComfyWorkflow} from './comfyui.js';

export const COMFY_PROFILE_LIMIT=50;
const clone=value=>structuredClone(value);
const label=value=>String(value || '').trim().slice(0,100) || 'ComfyUI 工作流';

export function validateComfyProfileList(profiles) {
    if (!Array.isArray(profiles) || profiles.length>COMFY_PROFILE_LIMIT) throw Error('工作流库格式无效或超过 '+COMFY_PROFILE_LIMIT+' 套。');
    const ids=new Set();
    for (const row of profiles) {
        if (!row || typeof row!=='object' || Array.isArray(row) || typeof row.id!=='string' || !row.id || row.id.length>150 || ids.has(row.id) ||
            typeof row.name!=='string' || !row.name.trim() || row.name.length>100 || !['tags','prose'].includes(row.promptMode)) throw Error('工作流库包含无效、重名 ID 或不完整的条目。');
        ids.add(row.id);
        workflowSnapshot(row.workflow,row.name);
    }
    return true;
}

function workflowSnapshot(workflow,name) {
    if (!workflow?.graph) throw Error('请先导入工作流，或创建简易工作流。');
    const value=importComfyWorkflow(JSON.stringify(workflow.graph),name ?? workflow.name);
    const choices=comfyWorkflowChoices(value);
    for (const key of ['positive','negative','output','seed']) {
        if (!Object.hasOwn(workflow,key)) continue;
        const options=choices[key==='output'?'outputs':key==='seed'?'seeds':key];
        if (typeof workflow[key]!=='string' || workflow[key] && !options.some(row=>row.id===workflow[key])) throw Error('工作流的'+key+'绑定无效，请重新选择。');
        value[key]=workflow[key];
    }
    value.seed=comfySeedBinding(value);
    return value;
}

export function migrateComfyProfiles(settings,uniqueId) {
    if (Array.isArray(settings.comfyProfiles)) return false;
    settings.comfyProfiles=[];
    delete settings.activeComfyProfile;
    if (settings.comfyWorkflow?.graph) {
        const id=uniqueId(),workflow=workflowSnapshot(settings.comfyWorkflow);
        settings.comfyProfiles.push({id,name:workflow.name,workflow,promptMode:settings.comfyPromptMode==='prose'?'prose':'tags',kind:'custom'});
        settings.activeComfyProfile=id;
    }
    return true;
}

export function saveComfyProfile(settings,{id,name,workflow,promptMode='tags',kind='custom',simple},uniqueId) {
    migrateComfyProfiles(settings,uniqueId);
    const index=settings.comfyProfiles.findIndex(row=>row.id===id);
    if (index<0 && settings.comfyProfiles.length>=COMFY_PROFILE_LIMIT) throw Error('最多保存 '+COMFY_PROFILE_LIMIT+' 套工作流，请先删除不用的条目。');
    const title=label(name || workflow?.name),snapshot=workflowSnapshot(workflow,title);
    const entry={id:index>=0?id:uniqueId(),name:title,workflow:snapshot,promptMode:promptMode==='prose'?'prose':'tags',kind:kind==='simple'?'simple':'custom',
        ...(kind==='simple' && simple?{simple:clone(simple)}:{})};
    settings.comfyProfiles=index>=0?settings.comfyProfiles.map((row,i)=>i===index?entry:row):[...settings.comfyProfiles,entry];
    applyComfyProfile(settings,entry.id);
    return clone(entry);
}

export function applyComfyProfile(settings,id) {
    const entry=settings.comfyProfiles?.find(row=>row.id===id);
    if (!entry) throw Error('这套工作流已不存在，请重新选择。');
    const workflow=workflowSnapshot(entry.workflow,entry.name);
    settings.activeComfyProfile=entry.id;
    settings.comfyWorkflow=workflow;
    settings.comfyPromptMode=entry.promptMode==='prose'?'prose':'tags';
    return {workflow:clone(workflow),promptMode:settings.comfyPromptMode};
}

export function removeComfyProfile(settings,id) {
    const rows=settings.comfyProfiles ?? [];
    settings.comfyProfiles=rows.filter(row=>row.id!==id);
    if (settings.activeComfyProfile!==id) return;
    if (settings.comfyProfiles.length) return applyComfyProfile(settings,settings.comfyProfiles[0].id);
    delete settings.activeComfyProfile;
    delete settings.comfyWorkflow;
    return {workflow:undefined,promptMode:settings.comfyPromptMode==='prose'?'prose':'tags'};
}

export function clearCurrentComfyProfile(settings) {
    if (settings.activeComfyProfile) {
        settings.comfyProfiles=(settings.comfyProfiles ?? []).filter(row=>row.id!==settings.activeComfyProfile);
    }
    delete settings.activeComfyProfile;
    delete settings.comfyWorkflow;
    return {workflow:undefined,promptMode:settings.comfyPromptMode==='prose'?'prose':'tags'};
}

export function captureCurrentComfyProfile(settings,uniqueId) {
    migrateComfyProfiles(settings,uniqueId);
    if (!settings.comfyWorkflow?.graph) return;
    const active=settings.comfyProfiles.find(row=>row.id===settings.activeComfyProfile);
    const imported=active && JSON.stringify(active.workflow.graph)!==JSON.stringify(settings.comfyWorkflow.graph);
    return saveComfyProfile(settings,{...active,...(imported?{kind:'custom',simple:undefined}:{}),id:active?.id,name:settings.comfyWorkflow.name,
        workflow:settings.comfyWorkflow,promptMode:settings.comfyPromptMode},uniqueId);
}
