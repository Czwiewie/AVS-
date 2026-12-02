export const REVISION_LIMIT = 800;
export const REVISION_GROUPS = {
    background:'背景与环境',framing:'景别与机位',light:'光线',layout:'构图与人物站位',outfit:'服饰与配饰',pose:'姿势与表情',raw:'提示词'
};

export function revisionFields(plan, manual = false, poster = false) {
    if (!plan?.shot) return manual ? [
        {group:'raw',path:'base',label:'场景正面词'},{group:'raw',path:'negative',label:'场景负面词'},
        ...plan.characters.flatMap((role,index)=>['positive','negative'].map(key=>({group:'raw',path:'characters.'+index+'.'+key,
            label:(role.label || '人物 '+(index+1))+(key==='positive'?'正面词':'负面词')})))
    ] : [];
    const fields = [{group:'background',path:'base',label:'背景与环境'},
        ...(!poster ? [{group:'framing',path:'shot.framing',label:'景别'}] : []),
        {group:'framing',path:'shot.camera',label:'机位'},
        {group:'light',path:'shot.lighting',label:'光线'},{group:'layout',path:'shot.layout',label:'构图'}];
    for (const [index,role] of plan.characters.entries()) {
        const name = role.label || '人物 '+(index+1);
        const keys = [['outfit','outfit','穿搭'],['pose','pose','姿势'],['pose','expression','表情'],['pose','gaze','视线']];
        if (!poster) keys.push(['layout','side','左右位置'],['layout','depth','前后景']);
        fields.push(...keys.map(([group,key,label])=>({group,path:'characters.'+index+'.'+key,label:name+' · '+label})));
    }
    return fields;
}

export function revisionValue(plan,path) {
    return path.split('.').reduce((value,key)=>value?.[key],plan) ?? '';
}

export function applyRevision(plan, fields, changes) {
    if (!changes || Array.isArray(changes) || typeof changes!=='object') throw Error('缺少要修改的画面细节。');
    const updated = structuredClone(plan);
    let count=0;
    for (const {path,label} of fields) {
        if (!Object.hasOwn(changes,path)) continue;
        const value=changes[path];
        if (typeof value!=='string' || value.length>Math.max(path==='base'?2200:600,revisionValue(plan,path).length)) throw Error(label+'的修改格式不正确。');
        const keys=path.split('.'), key=keys.pop(), node=keys.reduce((parent,part)=>parent[part],updated);
        const text=value.trim();
        const options = key==='side' ? ['auto','left','center','right'] : key==='depth' ? ['auto','foreground','midground','background'] : null;
        if (options && !options.includes(text)) throw Error(label+'的位置无效。');
        if (!text && ['base','positive','framing'].includes(key)) throw Error(label+'不能留空。');
        if (revisionValue(plan,path)===text) continue;
        node[key]=text;
        count++;
    }
    if (!count) throw Error('选中的细节没有变化，请调整要求。');
    return updated;
}
