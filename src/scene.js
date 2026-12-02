import {matchingCharacters, briefCastHints} from './identity.js';

function legacyFloorText(message) {
    if (!message || message.is_user || message.is_system || message.extra?.isSmallSys) return '';
    return String(message.mes ?? '').replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*$/gi, '').replace(/<details\b[^>]*>([\s\S]*?)<\/details>/gi, (_, content) => {
            const title = content.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ?? '';
            return /思考|推理|选项|状态栏|记忆|reasoning|options|status|memory/i.test(title) ? '' : content.replace(/<[^>]+>/g, ' ');
        }).trim();
}


export function prose(message) {
    return legacyFloorText(message)
        .replace(/<!--[\s\S]*?(?:-->|$)/g,'')
        .replace(/^[ \t]*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:^[ \t]*\1[ \t]*(?=\r?$)|(?![\s\S]))/gm,'')
        .replace(/<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
        .replace(/<(wave_plan|planning|plan|analysis|summary|choices|options|status_bar|UpdateVariable)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
        .replace(/<(?:wave_plan|planning|plan|analysis|summary|choices|options|status_bar|UpdateVariable)\b[^>]*>[\s\S]*$/gi,'')
        .replace(/<(?:now_plot|gametxt|story|narrative)\b[^>]*>|<\/(?:now_plot|gametxt|story|narrative)\s*>/gi,'')
        .replace(/<\/(?:p|div)\s*>|<br\s*\/?>/gi,'\n')
        .replace(/<\/?(?:p|div|em|strong|span|i|b)\b[^>]*>/gi,'')
        .trim();
}

export function sourceAt(ctx, selected = 'latest') {
    const chat = ctx?.chat ?? [];
    const index = selected === 'latest' ? chat.findLastIndex(m => prose(m)) : Number(selected);
    const m = chat[index];
    const visualText = prose(m);
    const text = legacyFloorText(m);
    if (!Number.isInteger(index) || !visualText) throw Error('请选择一条已有正文的 AI 回复。');
    const chatId = ctx.chatId || ctx.getCurrentChatId?.();
    if (!chatId) throw Error('请先打开一个已保存的角色聊天。');
    const key = JSON.stringify([ctx.groupId ?? null, ctx.characterId ?? null, chatId, index, m.swipe_id ?? 0]);
    return {key, index, text, visualText, speaker: m.name || '', latest: index === chat.findLastIndex(m => prose(m))};
}

export function passageRanges(text) {
    const sentences = new Intl.Segmenter('zh',{granularity:'sentence'});
    const ranges = [];
    const add = (part, offset) => {
        const value = part.trim();
        if (!value || !/[\p{L}\p{N}]/u.test(value)) return;
        const start = offset + part.indexOf(value);
        ranges.push({start,end:start + value.length,text:value});
    };
    for (const line of text.matchAll(/[^\r\n]+/g)) {
        if (line[0].length <= 260) add(line[0],line.index);
        else for (const sentence of sentences.segment(line[0])) add(sentence.segment,line.index + sentence.index);
    }
    return ranges;
}

export function withPassage(source, passage) {
    const {start,end} = passage;
    if (!Number.isInteger(start) || !Number.isInteger(end) ||
        start < 0 || end <= start || end > source.visualText?.length) throw Error('正文范围已失效，请重新选择。');
    const text = source.visualText.slice(start,end);
    if (text !== passage.text) throw Error('这段正文已变更，请重新选择。');
    return {...source,passage:{start,end,text},selectedText:text,
        earlierInReply:source.visualText.slice(0,start).trim().slice(-1800)};
}

const visualGroups = {
    overview:['种族','肤色与肌肤质感','风格与气质'],
    beauty:null, body:null, clothing:null, accessories:null, scene:null
};
const groupBudgets = {overview:900,beauty:3000,body:2100,clothing:2200,accessories:2200,scene:900};
const useful = (value, limit) => typeof value === 'string' ? value.trim().slice(0,limit) : '';
const visualText = (record, limit) => {
    const fact = useful(record?.fact,limit), prose = useful(record?.prose,limit);
    if (!fact) return prose;
    if (!prose || fact.includes(prose) || prose===fact) return fact;
    return [fact,useful(prose,Math.max(0,limit-fact.length-1))].filter(Boolean).join('；');
};

export function appearance(view, includeScene = true) {
    const {groups} = view?.visual59 ?? view?.v59 ?? view?.v58 ?? {};
    const assets = Array.isArray(view?.ng_items) ? view.ng_items : [];
    const itemSlots = new Set(assets.map(item => item.slot));
    const facts = {};
    for (const [group, fields] of Object.entries(visualGroups)) {
        if (group === 'scene' && !includeScene) continue;
        const entries = Object.entries(groups?.[group] ?? {}).filter(([field,rec]) =>
            (!fields || fields.includes(field)) && !itemSlots.has(field) && (rec?.fact || rec?.prose));
        const limit = Math.min(560,Math.floor(groupBudgets[group]/Math.max(1,entries.length)));
        for (const [field, rec] of entries) {
            const fact = visualText(rec,limit);
            if (fact) (facts[group] ??= {})[field] = fact;
        }
    }
    const worn = item => ['worn','partial'].includes(item.wear_state);
    const designLimit = Math.min(520,Math.floor(9000/Math.max(1,assets.filter(worn).length)));
    const items = assets.filter(item => item.name).sort((a,b) =>
        Number(worn(b)) - Number(worn(a))).slice(0,32).map(item => ({
        slot:item.slot, name:item.name, wearState:item.wear_state || 'unknown',
        condition:item.condition, location:useful(item.location?.label,100),
        design:worn(item) ? visualText(item.design,designLimit) : undefined,
        ...(Array.isArray(item.members) && item.members.length ? {members:item.members.slice(0,16).map(member=>({
            label:useful(member.label || member.member_id,60),wearState:member.wear_state || 'unknown',
            condition:member.condition,location:useful(member.location?.label,100)
        }))} : {})
    }));
    return {facts, items};
}

export function archivePeople(summary) {
    return (summary?.characters ?? []).filter(person => !person.blocked && person.character_id && person.name)
        .map(person => ({id:person.character_id, name:person.name, active:person.active}));
}

export async function optionalLooks(bridge, source, bindings = {}, useArchive = true, timeout = 10000, brief, onRead) {
    const report = (status,count=0,message) => {
        try { onRead?.({status,count,...(message ? {message} : {})}); } catch { /* Reporting cannot discard available profiles. */ }
    };
    if (!useArchive && !Object.keys(bindings).length) { report('disabled'); return []; }
    if (typeof bridge?.fullInspector!=='function') { report(useArchive ? 'unavailable' : 'disabled'); return []; }
    let timer;
    const read = async () => {
        const summary = await bridge.fullInspector();
        const runtime = summary?.runtime;
        const visible = source.selectedText ?? source.visualText ?? source.text;
        const active = archivePeople(summary);
        const blocked = new Set((summary?.characters ?? []).filter(person => person.blocked).map(person => person.character_id));
        const nodes = useArchive ? (await bridge.historyIndex?.()) ?? [] : [];
        // A reply's end state may contain changes that occur after the selected moment.
        const history = nodes.reduce((previous,node) => Number.isInteger(Number(node.message_id)) &&
            (source.passage ? Number(node.message_id) < source.index : Number(node.message_id) <= source.index) &&
            (!previous || Number(node.message_id) > Number(previous.message_id)) ? node : previous,null);
        const safeRuntime = value => !value?.rebuild_required && !value?.requires_sync;
        const lastProcessed = Number(runtime?.last_processed_message_id);
        const current = !source.passage && Number(history?.message_id)===source.index && history?.current && source.latest && safeRuntime(runtime) &&
            Number(runtime?.last_processed_message_id) === source.index &&
            (!runtime?.active_head || runtime.active_head === history.node_key);
        const lastKnown = useArchive && !history && source.latest && safeRuntime(runtime) &&
            Number.isInteger(lastProcessed) && (source.passage ? lastProcessed < source.index : lastProcessed <= source.index);
        const snapshot = history && !current ? await bridge.historyDetail(history.node_key) : null;
        const historical = new Map((snapshot?.characters ?? []).filter(person => !blocked.has(person.id) &&
            !person.status?.user_blocked && !person.status?.detached_from_active_timeline).map(person => [person.id,person]));
        const people = new Map(active.filter(person => !snapshot || historical.has(person.id) || bindings[person.id]?.type === 'fan')
            .map(person => [person.id,person]));
        for (const [id, person] of historical) people.set(id,{id,name:person.name});
        const named = [...people.values()].map(person => ({...person, identity:bindings[person.id]}));
        // Candidate discovery keeps overlapping names so the final role check can detect ambiguity.
        const explicit = new Set(briefCastHints(brief).flatMap(text=>matchingCharacters(named,text)));
        const relevant = named.filter(person=>explicit.has(person.id) || matchingCharacters([person],visible,source.speaker).length ||
            (source.earlierInReply && matchingCharacters([person],source.earlierInReply).length))
            .sort((a,b)=>Number(explicit.has(b.id))-Number(explicit.has(a.id)) +
                (Number(b.identity?.type==='fan')-Number(a.identity?.type==='fan'))*0.5);
        const reads = await Promise.allSettled(relevant.slice(0,12).map(async ({id,name,identity}) => {
            const fan = identity?.type === 'fan' ? identity : undefined;
            const live = current || lastKnown ? await bridge.fullInspector(id) : null;
            const matchesFloor = live?.selected?.character_id === id && safeRuntime(live.runtime) &&
                !live.selected.status?.user_blocked && !live.selected.status?.detached_from_active_timeline &&
                Number(live.runtime?.last_processed_message_id) === lastProcessed &&
                live.runtime?.active_head === runtime.active_head;
            const view = matchesFloor ? live.selected : historical.get(id);
            return {id,name,identity:fan,...appearance(view),...(view ? {archiveSource:{
                kind:matchesFloor ? (current ? 'current' : 'last_known') : 'snapshot',
                messageId:matchesFloor ? lastProcessed : Number(history.message_id),
                timing:!source.passage && (matchesFloor ? lastProcessed : Number(history.message_id))===source.index
                    ? 'selected reply' : 'before this reply'
            }} : {})};
        }));
        return {results:reads.filter(row=>row.status==='fulfilled').map(row=>row.value),
            failed:reads.some(row=>row.status==='rejected')};
    };
    try {
        const timedOut = Symbol('timeout');
        const result = await Promise.race([read(), new Promise(resolve => { timer = setTimeout(() => resolve(timedOut), timeout); })]);
        if (result===timedOut) { report('timeout',0,'读取角色视觉档案超时，本轮继续按正文和角色卡出图。'); return []; }
        const count = result.results.filter(person=>Object.keys(person.facts).length || person.items.length).length;
        report(!useArchive ? 'disabled' : count ? 'read' : result.failed ? 'error' : 'empty',count,
            result.failed ? '部分角色档案未能读取。' : undefined);
        return result.results;
    } catch(error) { report('error',0,String(error?.message || error)); return []; } finally { clearTimeout(timer); }
}

export function priorContext(ctx, index, count) {
    if (!count) return [];
    return ctx.chat.slice(0, index).map(m => prose(m)).filter(Boolean).slice(-count)
        .map(text => text.slice(-1800));
}
