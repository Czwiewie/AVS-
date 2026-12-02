import {aliasKey, matchingCharacters, publicSource} from './identity.js';
import {parsePromptObject} from './planning.js';

const shortText = (value, limit) => typeof value === 'string' ? value.trim().slice(0,limit) : '';
const asList = value => Array.isArray(value) ? value : [];

export const FANDOM_WORK_TYPES = {screen:'影视作品',comic:'漫画作品',game:'游戏作品',novel:'小说作品'};

const titleKey = value => aliasKey(value).replace(/^[《〈「『]+|[》〉」』]+$/g,'').trim();

export function configuredFandomWorks(config) {
    if (config !== true && config?.enabled !== true) return {works:[]};
    const types = Object.keys(FANDOM_WORK_TYPES).filter(type=>config.works?.[type]?.selected);
    if (!types.length) return {works:[],issue:'请选择同人作品类型。'};
    const works = [];
    for (const type of types) {
        const entry = config.works[type], title = shortText(entry.title,100);
        if (!titleKey(title)) return {works:[],issue:'请填写'+FANDOM_WORK_TYPES[type]+'的作品名称。'};
        let url;
        try { url = publicSource(shortText(entry.url,500)); }
        catch { return {works:[],issue:FANDOM_WORK_TYPES[type]+'链接须为有效的网页地址，或留空。'}; }
        works.push({type,title,url,characters:shortText(entry.characters,400)});
    }
    return {works};
}

export function fandomCardKey(context) {
    if (context.groupId) return 'group:' + context.groupId;
    const card = context.characters?.[context.characterId];
    if (card?.avatar) return 'card:' + card.avatar;
    return context.characterId == null ? '' : 'character:' + context.characterId;
}

export async function readDrawingCanon(context, owner, source, signal) {
    const roster = asList(context.characters);
    const group = context.groupId && asList(context.groups).find(item=>String(item.id)===String(context.groupId));
    const visible = source.selectedText ?? source.visualText ?? source.text;
    const selected = group ? roster.filter(card=>asList(group.members).includes(card.avatar) &&
        matchingCharacters([{id:1,name:card.name}],visible,source.speaker).length).slice(0,4) :
        [roster[context.characterId]].filter(Boolean);
    const lore = [], books = new Set();
    const chatBook = context.chatMetadata?.world_info;
    if (typeof chatBook==='string' && chatBook) books.add(chatBook);
    const cards = selected.map(card=>{
        const data = card.data || card;
        const name = shortText(data.name || card.name,100);
        const primary = data.extensions?.world;
        if (typeof primary==='string' && primary) books.add(primary);
        try {
            const linked = owner.getCharWorldbookNames?.(card.avatar || name);
            for (const book of [linked?.primary,...asList(linked?.additional)]) if (book) books.add(book);
        } catch { /* Embedded card settings remain available in the ordinary extension. */ }
        lore.push(...asList(data.character_book?.entries));
        return {name,description:shortText(data.description || card.description,2600),
            scenario:shortText(data.scenario || card.scenario,1600),tags:asList(data.tags || card.tags).filter(x=>typeof x==='string').slice(0,16).map(x=>x.slice(0,80)),
            notes:shortText(data.creator_notes,700)};
    });
    try {
        for (const book of asList(owner.getGlobalWorldbookNames?.())) if (book) books.add(book);
    } catch { /* The standalone extension can still read the card's own book. */ }
    const loaded = await Promise.all([...books].slice(0,6).map(async book=>{
        const loader = typeof owner.getWorldbook==='function' ? ()=>owner.getWorldbook(book) :
            typeof context.loadWorldInfo==='function' ? ()=>context.loadWorldInfo(book) : undefined;
        if (!loader) return [];
        // Each call reads an existing local Tavern book. A missing book must not block drawing.
        let timeout;
        try {
            const raw = await Promise.race([Promise.resolve().then(loader),
                new Promise(resolve=>{timeout=setTimeout(resolve,1250);})]);
            return Array.isArray(raw) ? raw : Object.values(raw?.entries ?? {});
        } catch { return []; }
        finally { clearTimeout(timeout); }
    }));
    lore.push(...loaded.flat());
    signal.throwIfAborted();
    const scan = aliasKey([visible,source.earlierInReply,...cards.map(card=>card.name),source.speaker].filter(Boolean).join('\n'));
    const entries = lore.filter(entry=>{
        if (entry.enabled===false || entry.disable || !entry.content) return false;
        if (entry.constant || entry.strategy?.type==='constant') return true;
        return asList(entry.keys ?? entry.key ?? entry.strategy?.keys).some(key=>{
            const word = aliasKey(key);
            return word.length>=2 && scan.includes(word);
        });
    });
    return {cards,lore:[...new Set(entries.map(entry=>shortText(entry.content,850)).filter(Boolean))].slice(0,8)};
}

const cardGender = value => {
    const match = /(?:性别|性別|gender|sex)\s*[:：=]\s*(女性|男性|女|男|female\b|male\b)/i.exec(value);
    return match && /^(?:女|female)/i.test(match[1]) ? 'female' : match ? 'male' : '';
};

export function adaptedDrawingCard(canon) {
    const context = [...(canon?.lore ?? []),...(canon?.cards ?? []).flatMap(card=>[card.description,card.scenario,card.notes,...card.tags])].join('\n');
    return /性转|性轉|男转女|女转男|男[变變]女|女[变變]男|gender[\s-]*swap/i.test(context);
}

export function fandomResponse(data, visible, canon, works) {
    const output = asList(data?.output);
    if (!output.some(item=>item.type==='web_search_call' && item.status==='completed')) return [];
    const messages = output.filter(item=>item.type==='message').flatMap(item=>asList(item.content))
        .filter(item=>item.type==='output_text');
    const citations = new Set(messages.flatMap(item=>asList(item.annotations))
        .filter(item=>item.type==='url_citation').map(item=>item.url));
    let models;
    try {
        models=parsePromptObject({output:messages.map(item=>item.text).join('\n')},result=>{
            if (!Array.isArray(result.characters)) throw Error('缺少原作候选。');
            return result;
        });
    } catch { return []; }
    const setting = [visible,...canon.lore,...canon.cards.flatMap(card=>[card.description,card.scenario,card.notes,...card.tags])];
    const matches = asList(models?.characters).slice(0,8).flatMap(row=>{
        const {compatible,originalGender} = row ?? {};
        const name=shortText(row?.name,80), work=shortText(row?.work,100), quote=shortText(row?.quote,120);
        const sceneName=shortText(row?.sceneName,80);
        if (compatible!==true || !name || !work || !quote || !visible.includes(quote) || !sceneName || !quote.includes(sceneName)) return [];
        const configured = Number.isInteger(row.workIndex) && works[row.workIndex-1];
        const workLabel = shortText(row.workLabel,100);
        if (!configured || ![work,workLabel].some(title=>titleKey(title)===titleKey(configured.title))) return [];
        const workEvidence = shortText(row.workEvidence,150);
        if (workEvidence!==configured.title && (workEvidence.length<2 || !setting.some(text=>text.includes(workEvidence)))) return [];
        let source;
        try { source=publicSource(row.source); } catch { return []; }
        if (!source || !citations.has(row.source)) return [];
        const card = canon.cards.find(item=>aliasKey(item.name)===aliasKey(sceneName));
        const currentGender = card && cardGender(card.description+'\n'+card.scenario+'\n'+card.notes);
        if (currentGender && originalGender!==currentGender) return [];
        const aliases = asList(row.aliases).map(alias=>shortText(alias,80)).filter(Boolean).slice(0,8);
        return [{sceneName,identity:{type:'fan',name,work,workLabel:configured.title,workType:configured.type,
            aliases:[...new Set([sceneName,...aliases])],romanName:shortText(row.romanName,80),
            features:shortText(row.features,460),source}}];
    });
    return matches.filter(match=>{
        const sameName = matches.filter(row=>aliasKey(row.sceneName)===aliasKey(match.sceneName));
        const {work,workType,name} = match.identity;
        return sameName[0]===match && sameName.every(({identity})=>identity.workType===workType &&
            titleKey(identity.work)===titleKey(work) && aliasKey(identity.name)===aliasKey(name));
    });
}

export function mergeFandomLooks(looks, discovered) {
    const people = [...looks];
    for (const [index, row] of discovered.entries()) {
        const ids=matchingCharacters(people,row.sceneName);
        if (ids.length>1) continue;
        const existing=people.find(person=>person.id===ids[0]);
        if (existing?.identity) continue;
        if (existing) people[people.indexOf(existing)]={...existing,identity:row.identity};
        else people.push({id:'fandom-'+(index+1),name:row.sceneName,facts:{},items:[],identity:row.identity});
    }
    return people;
}

export function scopeFandom(plan, works = []) {
    const roles=plan.characters.map(role=>{
        const titles = [role.identity?.work,role.identity?.workLabel,role.drawIdentity?.work].map(titleKey);
        const type = role.identity?.workType;
        if (works.some(work=>(!type || work.type===type) && titles.includes(titleKey(work.title)))) return role;
        if (role.label && !role.drawIdentity && !role.identityBase) {
            throw Error('旧草稿含已合并的原作提示词。请从原文重新提取画面。');
        }
        const {drawIdentity,identity,imageToken,useReferenceImage,appearanceChanged,identityBase,fandomSource,label,...rest} = role;
        const prefix = identityBase?.prefixed && identityBase.original ?
            identityBase.prefixed.slice(0,identityBase.prefixed.length-identityBase.original.length) : '';
        const positive = prefix && rest.positive.startsWith(prefix) ? rest.positive.slice(prefix.length) : rest.positive;
        return {...rest,positive};
    });
    return {...plan,characters:roles};
}
