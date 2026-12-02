/**
 * Adaptive artist strings keep their source verbatim. The model classifies only
 * indexed source atoms; it never writes the compiled prompt or fixed style text.
 * Cached metadata lives at artist.template = {
 *   version: 1, source: {positive, negative},
 *   decisions: {positive: [{index, kind}], negative: [{index, kind}]}
 * }. Public mutators return a new artist object. Delimited emphasis groups are
 * atomic so removing scene content cannot move their weight onto the new scene.
 */
const VERSION = 1;
const FIELDS = ['positive', 'negative'];
const KINDS = new Set(['fixed', 'scene', 'review']);
const SLOTS = {positive:'{{scene}}', negative:'{{negative}}'};
const SLOT_PATTERN = /\{\{(?:scene|negative)\}\}/g;
const MARKS = /[,，;；\r\n.!?。！？]/g;
const WEIGHT_PREFIX = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function sources(artist) {
    if (!artist || typeof artist.positive !== 'string' ||
        (artist.negative !== undefined && typeof artist.negative !== 'string')) {
        throw Error('画师串正面词和负面词须为文本。');
    }
    return {positive:artist.positive, negative:artist.negative ?? ''};
}

function splitAtoms(value, field) {
    const atoms = [], stack = [];
    let start = 0, boundary = 0;
    const fail = detail => { throw Error((field==='positive' ? '正面' : '负面')+'画师串语法不完整：'+detail+'。请先修正原文。'); };
    const push = end => {
        const text = value.slice(start,end);
        if (text.trim()) atoms.push({index:atoms.length,text,start,end});
    };
    for (let i=0;i<value.length;i++) {
        const char = value[i];
        if (char==='\\') {
            if (i===value.length-1) fail('末尾转义符缺少后续字符');
            i++;
            continue;
        }
        if (char===':' && value[i+1]===':') {
            // A numeric opener must begin a token or a group. A year at the end
            // of "year 2025::" closes its group instead of opening a new one.
            const weighted = WEIGHT_PREFIX.test(value.slice(boundary,i).trim());
            const following = value.slice(i+2).trimStart();
            const closingNumericTag = stack.at(-1)?.kind==='weight' &&
                (!following || /^(?:::|[,，;；)\]}])/.test(following));
            if (weighted && !closingNumericTag) {
                stack.push({kind:'weight',contentStart:i+2});
                boundary=i+2;
            } else if (stack.at(-1)?.kind==='weight') {
                if (!value.slice(stack.at(-1).contentStart,i).trim()) fail('加权组不能为空');
                stack.pop();
            }
            else fail('加权符号 :: 缺少匹配的权重或闭合位置');
            i++;
            continue;
        }
        if ('([{'.includes(char)) {
            stack.push({kind:'bracket',char});
            boundary=i+1;
        }
        else if (')]}'.includes(char)) {
            const expected = {'(':')','[':']','{':'}'}[stack.at(-1)?.char];
            if (stack.at(-1)?.kind!=='bracket' || expected!==char) fail('括号未正确配对');
            stack.pop();
        }
        if (/[,，;；\r\n]/.test(char)) boundary=i+1;
        if (stack.length) continue;
        const decimal = char==='.' && /\d/.test(value[i-1] ?? '') && /\d/.test(value[i+1] ?? '');
        const sentenceEnd = /[.!?]/.test(char) && (i===value.length-1 || /\s/.test(value[i+1]));
        if (/[,，;；\r\n。！？]/.test(char) || sentenceEnd && !decimal) {
            push(i);
            start=i+1;
            boundary=i+1;
        }
    }
    if (stack.length) fail(stack.some(row=>row.kind==='weight') ? '加权组未闭合' : '括号未闭合');
    push(value.length);
    return atoms;
}

function parsed(artist) {
    const source = sources(artist);
    return {source,atoms:Object.fromEntries(FIELDS.map(field=>[field,splitAtoms(source[field],field)]))};
}

export function artistTemplateInput(artist) {
    const {atoms} = parsed(artist);
    return Object.fromEntries(FIELDS.map(field=>[field,atoms[field].map(({index,text})=>({index,text}))]));
}

function ownKeys(value, expected) {
    return value && typeof value==='object' && !Array.isArray(value) &&
        Object.keys(value).length===expected.length && expected.every(key=>Object.hasOwn(value,key));
}

function checkedDecisions(decisions, atoms) {
    if (!ownKeys(decisions,FIELDS)) throw Error('画师串分析须完整返回正面与负面片段分类。');
    return Object.fromEntries(FIELDS.map(field=>{
        const entries = decisions[field], seen = new Set();
        if (!Array.isArray(entries) || entries.length!==atoms[field].length) {
            throw Error('画师串分析未覆盖全部'+(field==='positive'?'正面':'负面')+'片段，请重新分析。');
        }
        for (const entry of entries) {
            if (!ownKeys(entry,['index','kind']) || !Number.isInteger(entry.index) ||
                entry.index<0 || entry.index>=atoms[field].length || seen.has(entry.index) || !KINDS.has(entry.kind)) {
                throw Error('画师串片段分类存在重复、越界或无效字段，请重新分析。');
            }
            seen.add(entry.index);
        }
        return [field,[...entries].sort((a,b)=>a.index-b.index).map(({index,kind})=>({index,kind}))];
    }));
}

function slotKind(text) {
    if (!/\{\{(?:scene|negative)\}\}/.test(text)) return undefined;
    const remainder = text.replace(SLOT_PATTERN,'').replace(/[\s{}[\]():+\-\d.]/g,'');
    return remainder ? 'review' : 'scene';
}

function normalizedDecisions(decisions, atoms) {
    return Object.fromEntries(FIELDS.map(field=>[field,decisions[field].map(({index,kind})=>
        ({index,kind:slotKind(atoms[field][index].text) ?? kind}))]));
}

export function createArtistTemplate(artist, decisions) {
    const {source,atoms} = parsed(artist);
    const classified = normalizedDecisions(checkedDecisions(decisions,atoms),atoms);
    return {...artist,mode:'adaptive',template:{version:VERSION,source,decisions:classified}};
}

function cached(artist) {
    const template = artist?.template;
    const {source,atoms} = parsed(artist);
    if (!template || template.version!==VERSION || !ownKeys(template.source,FIELDS) ||
        FIELDS.some(field=>template.source[field]!==source[field])) return null;
    const decisions = normalizedDecisions(checkedDecisions(template.decisions,atoms),atoms);
    return {source,atoms,decisions};
}

export function artistTemplateStatus(artist) {
    if (artist?.mode==='raw') return 'raw';
    try {
        const value = cached(artist);
        if (!value) return 'pending';
        if (!value.decisions.positive.some(row=>row.kind==='fixed') ||
            FIELDS.some(field=>value.decisions[field].some(row=>row.kind==='review'))) return 'review';
        return 'ready';
    } catch { return 'pending'; }
}

export function setArtistTemplatePart(artist,field,index,kind) {
    if (!FIELDS.includes(field) || !Number.isInteger(index) || !KINDS.has(kind)) throw Error('画师串审核片段无效。');
    const value = cached(artist);
    if (!value) throw Error('画师串原文已变化，请重新分析后审核。');
    if (!value.decisions[field].some(row=>row.index===index)) throw Error('画师串审核片段不存在。');
    if (slotKind(value.atoms[field][index].text)==='review' && kind!=='review') {
        throw Error('这个片段同时包含画风文字和场景占位符。请先拆开原文后重新分析，或切换原串使用。');
    }
    const decisions = Object.fromEntries(FIELDS.map(key=>[key,value.decisions[key].map(row=>
        key===field && row.index===index ? {...row,kind} : {...row})]));
    return createArtistTemplate(artist,decisions);
}

function separator(value) {
    const marks = [...value.matchAll(MARKS)];
    if (!marks.length) return ', ';
    const punctuation = marks.filter(match=>!/[\r\n]/.test(match[0]));
    if (punctuation.length<2) return value;
    const keep = punctuation[0].index;
    return [...value].filter((char,index)=>!/[\r\n]/.test(char) && /[,，;；.!?。！？]/.test(char) ? index===keep : true).join('');
}

function compileField(source, atoms, decisions, field) {
    const result = [];
    let filled = false;
    for (const {index,kind} of decisions) {
        const atom = atoms[index];
        if (kind==='fixed') result.push({atom,text:atom.text});
        else if (kind==='scene' && !filled) {
            const before = atom.text.match(/^\s*/)[0], after = atom.text.match(/\s*$/)[0];
            result.push({atom,text:before+SLOTS[field]+after});
            filled=true;
        }
    }
    let text = '';
    for (const [index,row] of result.entries()) {
        if (index) {
            const preceding = atoms[row.atom.index-1];
            text += separator(source.slice(preceding.end,row.atom.start));
        }
        text += row.text;
    }
    const last = result.at(-1)?.atom;
    if (!filled) {
        const suffix = last ? source.slice(last.end) : '';
        text += (text ? separator(suffix || ', ') : '')+SLOTS[field];
    } else if (last?.index===atoms.length-1) {
        const suffix = source.slice(last.end);
        if (/^\s*[.!?。！？]\s*$/.test(suffix)) text += suffix;
    }
    return text;
}

export function compileArtistTemplate(artist) {
    const source = sources(artist);
    if (artist?.mode==='raw') return source;
    const status = artistTemplateStatus(artist);
    if (status!=='ready') {
        parsed(artist);
        throw Error(status==='review' ? '这条画师串还有待审核片段，或尚未保留画风片段，请先完成审核。' :
            '这条画师串尚未完成分析，或原文已变化，请先分析后使用。');
    }
    const {atoms,decisions} = cached(artist);
    return Object.fromEntries(FIELDS.map(field=>[field,compileField(source[field],atoms[field],decisions[field],field)]));
}
