const LEGACY_TAGS = '2d anime illustration, azur lane style, anime game key visual, fine tapered lineart, layered cel shading, painted fabric highlights, graphic hair highlights';
const PREVIOUS_ANIME_TAGS = [
    '2d anime illustration', 'azur lane style', 'polished anime game key visual', 'clear character silhouette',
    'fine tapered lineart', 'colored inner outlines', 'layered cel shading', 'soft painted color transitions',
    'detailed anime eyes', 'layered hair locks', 'graphic hair highlights', 'painted textile folds',
    'controlled material highlights', 'readable hands'
];
const ANIME_TAGS = [
    '2d anime illustration', 'azur lane style', 'polished anime game key visual',
    'fine tapered lineart', 'colored inner lineart', 'clean silhouette', 'layered cel shading',
    'selective soft gradients'
];
const CHARACTER_FINISH_TAGS = [
    'detailed anime eyes', 'layered hair locks', 'graphic hair highlights', 'painted textile folds',
    'distinct material highlights'
];
const DEFAULT_FOCUS_TAG = 'character focal point';
const ANIME_EXCLUSIONS = [
    '3d render', 'cgi', 'photorealistic', 'live action', 'realistic skin texture', 'skin pores',
    'plastic skin', 'doll-like face', 'plastic figurine', 'flat vector art', 'thick uniform outlines',
    'muddy shading', 'uniform detail density', 'extra limbs', 'fused fingers', 'floating accessories'
];
const PREVIOUS_ART_DIRECTION = 'Create one original, hand-drawn 2D anime illustration with the visual finish of contemporary Azur Lane female character splash art.';
const ART_DIRECTION = 'Create one original hand-drawn 2D anime illustration with the art finish of contemporary Azur Lane character key art.';
const ART_PRIORITY = 'Use this finish consistently across the illustration. Keep the story’s original cast, costume, proportions, pose, palette and setting. The planned framing determines how much is visible. Render only the objects and equipment specified by the scene.';
const DEFAULT_FOCUS_PROSE = 'Concentrate the finest detail and sharpest contrast on the face, expression and important action. Keep background layers and peripheral effects subordinate, while preserving the setting and framing.';
const DIRECTED_FOCUS_PROSE = 'Concentrate detail and contrast on the specified visual focus, whether it is a person, object or setting. Keep other elements subordinate and honor the stated scene exclusions.';
const DRAWING_FINISH = 'Draw thin tapered outlines, with darker accents at overlapping edges and chromatic inner lines. Build two or three crisp cel-shadow masses under one clear key light. Use soft painted transitions sparingly on large forms. Preserve clean color separations and a readable silhouette.';
const FIGURE_FINISH = 'Give visible eyes layered irises and restrained graphic catchlights. Group hair into flowing locks with coherent highlight bands and a few fine strands. Keep skin matte with a restrained illustrated blush. Place folds at tension and support points. Give cloth matte shading, metal sharp glints and sheer fabric a thin translucent edge. Attach seams, embroidery and fastenings to the correct garment panels. Keep fingers, contact points and overlapping layers legible.';
const ENVIRONMENT_FINISH = 'Paint the architecture and materials in the same 2D treatment. Arrange foreground, midground and background by value and edge sharpness. Keep the planned focal object readable.';
const ART_EXCLUSIONS = 'Exclude live-action photography, realistic 3D or CGI shading, visible skin pores, glossy plastic surfaces, heavy uniform contours, added lettering, logos and watermarks.';
const PROVIDER_FINISH = {
    openai:'Keep the visual hierarchy clear at thumbnail size, with the sharpest marks reserved for the specified focus and key contact points.',
    gemini:'Carry the same drawn contours and cel-shadow treatment through the whole frame, including the figures, fabrics and props.',
    grok:'Read this frame as illustrated game key art. Use graphic highlight shapes and crisp shadow edges throughout.'
};
const REFERENCE_LABEL = 'Optional reference accents: ';
const NAI_REFERENCE_WEIGHT = '0.75::';
export const ARTIST_NAME_LIMIT = 70;
export const ARTIST_PROMPT_LIMIT = 8000;
export const ARTIST_SCENE_SLOT = '{{scene}}';
export const ARTIST_NEGATIVE_SLOT = '{{negative}}';

export function readArtistString(input) {
    const name = typeof input?.name==='string' ? input.name.trim() : '';
    const positive = typeof input?.positive==='string' ? input.positive : '';
    const negative = typeof input?.negative==='string' ? input.negative : '';
    if (!name || !positive.replaceAll(ARTIST_SCENE_SLOT,'').trim()) throw Error('请填写画师串名称和正面词。');
    if (name.length>ARTIST_NAME_LIMIT || Math.max(positive.length,negative.length)>ARTIST_PROMPT_LIMIT) {
        throw Error('画师串名称或提示词超过输入上限。');
    }
    return {name,positive,negative};
}
const CONFLICTING_MEDIUM = /\b(?:photo[ -]?realism|photo[ -]?realistic|hyper[ -]?realism|hyper[ -]?realistic|live[ -]?action|3d[ -]?(?:render\w*|cg|model\w*|animation|style)|cgi|octane(?: render)?|unreal engine|subsurface scattering|skin pores|realistic skin(?: texture| shaders?)?|plastic figurine(?: surfaces)?|dslr|western comic style|pixel art|flat vector(?: art)?|watercolou?r (?:painting|style))\b|写实\s*3d|三维渲染|真人摄影|真人写实|照片级写实|皮肤毛孔|像素画风|欧美漫画风|扁平矢量风/gi;
const OPPOSING_EXCLUSION = /^(?:2d|anime|anime style|anime illustration|2d anime illustration|azur lane(?: style)?|(?:fine tapered )?line ?art|(?:layered )?cel shad(?:ing|ows)|anime eyes|二次元|赛璐璐(?:阴影)?|细线稿)$/i;

const PALETTES = [
    [/\b(?:teal|jade|turquoise|cyan)\b|青绿|青蓝|蓝绿/i, 'muted teal accents'],
    [/\b(?:blue|indigo|navy)\b|冷蓝|靛蓝|深蓝/i, 'cool blue accents'],
    [/\b(?:crimson|burgundy|warm red|red palette)\b|暖红|酒红|绯红/i, 'muted warm red accents'],
    [/\b(?:violet|lavender|purple)\b|紫调|薰衣草紫/i, 'muted violet accents'],
    [/\b(?:gold|golden|amber)\b|金色|琥珀/i, 'restrained golden accents']
];
const LIGHT_ACCENTS = [
    [/\b(?:cool|blue)\b.*\b(?:rim|edge)\b|冷色轮廓光/i, 'subtle cool rim light'],
    [/\b(?:warm|golden|amber)\b.*\b(?:rim|edge|glow|light)\b|暖光|暖色轮廓光/i, 'subtle warm accent light'],
    [/\b(?:soft backlight|soft ambient light|diffuse light)\b|柔和逆光|柔和环境光/i, 'soft secondary light']
];

function referenceAccents(style) {
    return [[PALETTES, style?.color], [LIGHT_ACCENTS, style?.light]].flatMap(([choices, value]) => {
        const match = typeof value === 'string' && choices.find(([pattern]) => pattern.test(value));
        return match ? [match[1]] : [];
    });
}

function savedAccents(value = '') {
    const choices = value.split(', ');
    return [PALETTES,LIGHT_ACCENTS].map(group => group.find(([,phrase]) => choices.includes(phrase))?.[1]).filter(Boolean);
}

function mediumTag(tag) {
    return tag.trim().replace(/^(?:[+-]?\d+(?:\.\d+)?::|[\[{])+|(?:::|[\]}])+$/g,'').trim();
}

function mediumFragments(value) {
    const fragments = [];
    let start = 0, depth = 0, emphasized = false;
    for (let i = 0; i < value.length; i++) {
        const char = value[i];
        if (char === '\\') { i++; continue; }
        if (char === ':' && value[i+1] === ':' &&
            (emphasized || /(?:^|[\s(\[{])[-+]?\d+(?:\.\d+)?$/.test(value.slice(start,i)))) {
            emphasized = !emphasized;
            i++;
            continue;
        }
        if (emphasized) continue;
        if ('([{'.includes(char)) depth++;
        if (')]}'.includes(char)) depth = Math.max(0,depth-1);
        if (!depth && ',，;；\n'.includes(char)) {
            fragments.push(value.slice(start,i),char);
            start = i+1;
        }
    }
    fragments.push(value.slice(start));
    return fragments;
}

const generatedStyleTag = /^(?:artist\s*[:：]|(?:art|illustration|drawn|painted|rendered)\s+by\b|(?:art\s+)?style\s*[:：]|(?:in|drawn in|painted in|rendered in)\s+.*\bstyle\b|画师\s*[:：]|(?:画风|风格)\s*[:：])/iu;
const generatedMediumTag = /^(?:(?:best|high|low|worst) quality|masterpiece|(?:layered )?cel shading|(?:anime|anime game|manga|watercolou?r|oil painting|photorealistic|3d render|cgi|pixel art)(?: style| illustration)?|azur lane style|胶片摄影|写实风格|水彩画|像素画风)[.!。]?$/iu;

function stripArtistOverrides(value) {
    if (typeof value !== 'string') return value;
    return mediumFragments(value).map((part,index)=>{
        if (index%2) return part;
        const tag=mediumTag(part);
        if (generatedStyleTag.test(tag) || generatedMediumTag.test(tag)) return '';
        return part.replace(/\s+(?:in the style of|rendered in the style of)\s+.*$/iu,'')
            .replace(/{{(?:scene|negative)}}|::|[{}]/g,'');
    }).join('').replace(/(?:\s*[,，;；]\s*){2,}/g,', ').replace(/^[\s,，;；]+|[\s,，;；]+$/g,'');
}

function stripArtistFields(entry,keys) {
    if (!entry || typeof entry !== 'object') return entry;
    return {...entry,...Object.fromEntries(keys.filter(key=>typeof entry[key]==='string')
        .map(key=>[key,stripArtistOverrides(entry[key])]))};
}

export function filterArtistPlannerScene(plan) {
    if (!plan || typeof plan !== 'object') return plan;
    return {...stripArtistFields(plan,['base','negative']),
        shot:stripArtistFields(plan.shot,['framing','camera','layout','focus','lighting']),
        characters:Array.isArray(plan.characters) ? plan.characters.map(role=>
            stripArtistFields(role,['positive','negative','outfit','pose','expression','gaze'])) : plan.characters,
        interactions:Array.isArray(plan.interactions) ? plan.interactions.map(relation=>
            stripArtistFields(relation,['action','response','object','contact'])) : plan.interactions};
}

const photographicTechnique = /\b(?:\d{2,3}\s*mm\s+(?:(?:prime|portrait|camera)\s+)?lens|f\s*\/\s*\d+(?:\.\d+)?|photographic bokeh|ray[ -]?trac(?:ed|ing)|physically based render(?:ing)?|film grain|realistic portrait photograph)\b/gi;

function cleanScene(text = '') {
    return mediumFragments(text).map((fragment,index) => {
        if (index % 2) return fragment;
        let value = fragment.replace(CONFLICTING_MEDIUM,'').replace(photographicTechnique,'');
        if (value !== fragment) value = value.replace(/[ \t]{2,}/g,' ').trim();
        const tag = mediumTag(value);
        if (!tag || /^(?:3d|photograph|photography|写实|3d风格|by\s+[^,]+|artist\s*[:：].*|作画风格\s*[:：].*)$/i.test(tag)) return '';
        return value;
    }).join('').replace(/(?:\s*[,，;；]\s*){2,}/g,', ').replace(/^[\s,，;；]+|[\s,，;；]+$/g,'');
}

function artTags(values) {
    return [...new Set(values.flatMap(value => mediumFragments(value || '').filter((_,index) => index % 2 === 0))
        .map(tag => tag.trim()).filter(Boolean))].join(', ');
}

function approvedNegative(value = '') {
    const tags = mediumFragments(value).filter((_,index) => index % 2 === 0);
    return tags.map(tag => tag.trim()).filter(tag => tag && !OPPOSING_EXCLUSION.test(mediumTag(tag))).join(', ');
}

function visibleSubject(role,index) {
    const positive = cleanScene(role.positive);
    if (!positive) throw Error('第 ' + (index+1) + ' 个人物分栏缺少可画的人物描述。');
    return positive;
}

function unpackArtPlan(plan) {
    const tagPrefix = [
        ...[ANIME_TAGS,[...ANIME_TAGS,...CHARACTER_FINISH_TAGS],PREVIOUS_ANIME_TAGS]
            .flatMap(tags=>[[...tags,DEFAULT_FOCUS_TAG].join(', '),tags.join(', ')]),LEGACY_TAGS
    ].sort((a,b)=>b.length-a.length)
        .find(prefix => plan.base?.startsWith(prefix + ', '));
    if (tagPrefix) {
        const base = plan.base.slice(tagPrefix.length + 2);
        const suffix = ', ' + NAI_REFERENCE_WEIGHT;
        const tail = base.lastIndexOf(suffix);
        if (tail === -1 || !base.endsWith('::')) return {...plan,base};
        const prior = base.slice(tail + suffix.length,-2);
        const accents = savedAccents(prior);
        return accents.length && accents.join(', ') === prior ? {...plan,base:base.slice(0,tail),accents} : {...plan,base};
    }
    if (![ART_DIRECTION,PREVIOUS_ART_DIRECTION].some(direction=>plan.base?.startsWith(direction+'\n\n'))) return plan;
    const blocks = plan.base.split(/\n\n+/).slice(1);
    const sceneIndex = blocks.findIndex(block => block.startsWith('Scene to illustrate: '));
    if (sceneIndex === -1) return plan;
    const sceneEnd = blocks.findIndex((block,index) => index > sceneIndex &&
        /^(?:Subject \d+ in the scene\.|Additional compatible art cues:|Optional reference accents:|Scene exclusions:|Draw |Exclude )/.test(block));
    const scene = blocks.slice(sceneIndex,sceneEnd === -1 ? blocks.length : sceneEnd).join('\n\n');
    const characters = blocks.flatMap(block => {
        const subject = /^Subject \d+ in the scene\. ([\s\S]+)$/.exec(block);
        if (!subject) return [];
        const [positive, negative = ''] = subject[1].split(' Avoid for this subject: ');
        return [{positive,negative}];
    });
    const negative = blocks.find(block => block.startsWith('Scene exclusions: '))?.slice('Scene exclusions: '.length);
    const prior = blocks.find(block => block.startsWith(REFERENCE_LABEL))?.slice(REFERENCE_LABEL.length);
    return {...plan, base:scene.slice('Scene to illustrate: '.length), characters:[...characters,...plan.characters],
        negative:artTags([negative,plan.negative]), accents:savedAccents(prior)};
}

export function animeTagPlan(input, style) {
    const plan = unpackArtPlan(input);
    const base = cleanScene(plan.base);
    if (!base) throw Error('请填写明确的场景或画面主体。');
    const accents = style ? referenceAccents(style) : plan.accents ?? [];
    return {
        base:artTags([...ANIME_TAGS,...(plan.characters.length ? CHARACTER_FINISH_TAGS : []),
            !plan.userDirected && plan.characters.length ? DEFAULT_FOCUS_TAG : '',base,
            accents.length ? NAI_REFERENCE_WEIGHT + accents.join(', ') + '::' : '']),
        negative:artTags([...ANIME_EXCLUSIONS,approvedNegative(plan.negative)]),
        characters:plan.characters.map((role,index) => ({
            positive:visibleSubject(role,index), negative:approvedNegative(role.negative)
        }))
    };
}

export function referenceStylePrompt(input, style, protocol) {
    const plan = unpackArtPlan(input);
    if (!plan.base?.trim()) throw Error('请填写明确的场景或画面主体。');
    const traits = [
        ['Linework',style.line],['Color',style.color],['Light and shadows',style.light],
        ['Rendering and materials',style.rendering],['Detail balance',style.composition],['Additional style cues',style.positive]
    ].filter(([,value])=>typeof value==='string' && value.trim());
    const negative = [style.negative,plan.negative].filter(Boolean).join(', ');
    const characters = plan.characters.map((role,index)=>({
        positive:visibleSubject(role,index),negative:role.negative || ''
    }));
    if (protocol==='nai') return {
        base:[...traits.map(([,value])=>value),plan.base].join(', '),negative,characters
    };
    const art = traits.map(([label,value])=>label+': '+value).join('\n');
    const people = characters.map((role,index)=>'Subject '+(index+1)+': '+role.positive+
        (role.negative ? ' Avoid: '+role.negative : ''));
    return {base:['Illustrate using these reference art techniques:\n'+art,
        'Use the style on the requested scene. Derive the people, clothes, objects, viewpoint and layout from the scene below.',
        'Scene to illustrate: '+plan.base,...people,negative && 'Exclusions: '+negative].filter(Boolean).join('\n\n'),
        negative,characters:[]};
}

function fillArtistSlot(template,slot,value,joiner) {
    if (!template) return value;
    if (template.includes(slot)) return template.replaceAll(slot,()=>value);
    return value ? template+joiner+value : template;
}

export function artistPrompt(input,artist,protocol,separateNegative=false) {
    const {positive,negative}=readArtistString(artist);
    const plan = unpackArtPlan(input);
    if (!plan.base?.trim()) throw Error('请填写明确的场景或画面主体。');
    const characters = plan.characters.map((role,index)=>{
        if (!role.positive?.trim()) throw Error('第 ' + (index+1) + ' 个人物分栏缺少可画的人物描述。');
        return {positive:role.positive,negative:role.negative || ''};
    });
    if (protocol==='nai' || protocol==='comfy-tags') {
        const embedded = protocol==='comfy-tags';
        const scene = [plan.base,...(embedded ? characters.map(role=>role.positive) : [])].filter(Boolean).join(', ');
        const exclusions = [plan.negative,...(embedded ? characters.map(role=>role.negative) : [])].filter(Boolean).join(', ');
        return {base:fillArtistSlot(positive,ARTIST_SCENE_SLOT,scene,', '),
            negative:fillArtistSlot(negative,ARTIST_NEGATIVE_SLOT,exclusions,', '),characters:embedded?[]:characters};
    }
    const positionedNegative=negative.includes(ARTIST_NEGATIVE_SLOT);
    const combinedNegative=separateNegative || positionedNegative;
    const subjects = characters.map((role,index)=>
        'Subject ' + (index+1) + ' in the scene. ' + role.positive +
        (!combinedNegative && role.negative ? ' Avoid for this subject: ' + role.negative : ''));
    const scene = positive.includes(ARTIST_SCENE_SLOT)
        ? fillArtistSlot(positive,ARTIST_SCENE_SLOT,[plan.base,...subjects].join('\n\n'),'')
        : ['Art direction for the whole illustration:\n' + positive,
            'Use these cues for the visual treatment. Follow the scene for the subjects, their appearance and actions, framing and focus.',
            'Scene to illustrate: ' + plan.base,...subjects].join('\n\n');
    const exclusions = combinedNegative
        ? fillArtistSlot(negative,ARTIST_NEGATIVE_SLOT,[plan.negative,...characters.map(role=>role.negative)].filter(Boolean).join(', '),', ')
        : negative;
    const base = [scene,!separateNegative && exclusions && 'Style exclusions: ' + exclusions,
        !combinedNegative && plan.negative && 'Scene exclusions: ' + plan.negative].filter(Boolean).join('\n\n');
    return {base,negative:separateNegative?exclusions:'',characters:[]};
}

export function animeProsePrompt(input, style, protocol) {
    const plan = unpackArtPlan(input);
    const base = cleanScene(plan.base);
    if (!base) throw Error('请填写明确的场景或画面主体。');
    const accents = style ? referenceAccents(style) : plan.accents ?? [];
    const negatives = approvedNegative(plan.negative);
    const characters = plan.characters.map((role,index) => {
        const positive = visibleSubject(role,index);
        const negative = approvedNegative(role.negative);
        return 'Subject ' + (index+1) + ' in the scene. ' + positive + (negative ? ' Avoid for this subject: ' + negative : '');
    });
    const focus = plan.userDirected ? DIRECTED_FOCUS_PROSE : plan.characters.length ? DEFAULT_FOCUS_PROSE : '';
    const finish = [DRAWING_FINISH,plan.characters.length ? FIGURE_FINISH : ENVIRONMENT_FINISH,focus,PROVIDER_FINISH[protocol]]
        .filter(Boolean).join(' ');
    return [ART_DIRECTION, ART_PRIORITY, 'Scene to illustrate: ' + base, ...characters, finish,
        accents.length && REFERENCE_LABEL + accents.join(', '),
        negatives && 'Scene exclusions: ' + negatives, ART_EXCLUSIONS].filter(Boolean).join('\n\n');
}
