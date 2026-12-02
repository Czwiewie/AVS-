import {compileArtistTemplate} from './artist-template.js';
import {REFERENCE_TECHNIQUE_FIELDS,REFERENCE_NAI_TAG_FIELDS,REFERENCE_SIGNATURE_FIELDS} from './style-analysis.js';
export {REFERENCE_TECHNIQUE_FIELDS,REFERENCE_NAI_TAG_FIELDS,REFERENCE_SIGNATURE_FIELDS} from './style-analysis.js';

const LEGACY_TAGS = '2d anime illustration, azur lane style, anime game key visual, fine tapered lineart, layered cel shading, painted fabric highlights, graphic hair highlights';
const PREVIOUS_ANIME_TAGS = [
    '2d anime illustration', 'azur lane style', 'polished anime game key visual', 'clear character silhouette',
    'fine tapered lineart', 'colored inner outlines', 'layered cel shading', 'soft painted color transitions',
    'detailed anime eyes', 'layered hair locks', 'graphic hair highlights', 'painted textile folds',
    'controlled material highlights', 'readable hands'
];
const PREVIOUS_BASE_TAGS = [
    '2d anime illustration', 'azur lane style', 'polished anime game key visual',
    'fine tapered lineart', 'colored inner lineart', 'clean silhouette', 'layered cel shading',
    'selective soft gradients'
];
const PREVIOUS_CHARACTER_TAGS = [
    'detailed anime eyes', 'layered hair locks', 'graphic hair highlights', 'painted textile folds',
    'distinct material highlights'
];
const PREVIOUS_SPLASH_TAGS = [
    '2d anime illustration', 'azur lane style', 'polished anime game character splash art',
    'fine tapered lineart', 'colored inner lineart', 'clear silhouette',
    'layered cel shading', 'soft painted color transitions', 'colored reflected light'
];
const PREVIOUS_SPLASH_CHARACTER_TAGS = [
    'detailed anime eyes', 'layered hair locks', 'graphic hair highlights',
    'painted fabric folds', 'fine costume details', 'distinct material highlights', 'readable hands'
];
const ANIME_TAGS = [
    '2d anime illustration', 'azur lane style', 'polished anime game character splash art',
    'fine tapered lineart', 'colored inner lineart', 'clear silhouette', 'layered cel shading',
    'clean broad shadow shapes', 'soft painted color transitions', 'selective edge highlights'
];
const CHARACTER_FINISH_TAGS = [
    'expressive anime eyes', 'simplified drawn nose and mouth', 'layered hair locks', 'graphic hair highlights',
    'light peach skin halftones', 'small painted skin highlights', 'painted fabric folds',
    'fine directional fabric weave', 'material-specific painted highlights', 'readable hands'
];
const TEXTILE_FINISH_TAGS = [
    [/\b(?:jacquard|brocade|damask|woven (?:motifs?|patterns?))\b|提花|暗纹|织锦|织花/iu, 'tone-on-tone woven motifs'],
    [/\b(?:embroidery|embroidered|needlework|embroideries)\b|刺绣|绣线|绣纹/iu, 'fine embroidery stitches'],
    [/\b(?:sheer|gauze|chiffon|organza|tulle|voile)\b|薄纱|披纱|轻纱|纱袖|雪纺/iu, 'sheer weave following folds'],
    [/\b(?:silk|silken|silks)\b|丝绸|真丝|蚕丝|灵丝|丝绢/iu, 'fine tightly woven silk']
];
const DEFAULT_FOCUS_TAG = 'character focal point';
const ANIME_EXCLUSIONS = [
    '3d render', 'cgi', 'photorealistic', 'live action', 'realistic face', 'realistic skin texture', 'skin pores',
    'waxy skin', 'plastic skin', 'doll-like face', 'plastic figurine rendering',
    'uniform highlights across unrelated materials',
    'flat vector art', 'thick uniform outlines',
    'muddy shading', 'uniform detail density', 'extra limbs', 'fused fingers', 'floating accessories'
];
export const DEFAULT_ART_TARGET = 'contemporary Azur Lane female character splash art (2023 onward)';
export const DEFAULT_ART_LABEL = '默认画风 ·《碧蓝航线》近年女性角色立绘';
const PREVIOUS_ART_DIRECTIONS = [
    'Create one original, hand-drawn 2D anime illustration with the visual finish of contemporary Azur Lane female character splash art.',
    'Create one original hand-drawn 2D anime illustration with the art finish of contemporary Azur Lane character key art.'
];
const ART_DIRECTION = 'Create one original hand-drawn 2D anime illustration that meets the visual standard of ' + DEFAULT_ART_TARGET + '.';
const ART_PRIORITY = 'This is the highest-priority art direction. Interpret all subjects, surfaces and light as drawn anime. Keep the story’s cast, costume, proportions, pose, palette, setting and planned framing. Draw scene-specific objects and equipment. Treat lenses, focus, grain and lighting references as visible effects to paint in 2D. Apply product-ad polish only to the edges and reflections of selected objects.';
const DEFAULT_FOCUS_PROSE = 'Concentrate the finest detail and sharpest contrast on the face, expression and important action. Keep background layers and peripheral effects subordinate, while preserving the setting and framing.';
const DIRECTED_FOCUS_PROSE = 'Concentrate detail and contrast on the specified visual focus, whether it is a person, object or setting. Keep other elements subordinate and honor the stated scene exclusions.';
const DRAWING_FINISH = 'Draw fine tapered outlines, darker accents at contact and overlap, and colored inner lines. Use perspective, occlusion and a few broad light and shadow shapes for volume. Keep crisp shadow edges at cast shadows and folds under pressure, with soft painted color transitions and restrained colored bounce on gently rounded planes. Light the scene from a coherent direction. Shape visible light effects with clear silhouettes, drawn strokes and gaps.';
const FIGURE_FINISH = 'Draw unmistakably anime facial features with a defined upper lash line, simplified nose and mouth, layered irises and small graphic catchlights. Group hair into distinct locks with broad painted highlights interrupted at overlap. Keep cheeks, shoulders and hands softly full through warm ivory planes, light peach halftones and small dewy highlights. Use narrow painted shadows under the fringe, chin and cuffs. Make fingers and their contact with props legible.';
const UNSTRUCTURED_FIGURE_FINISH = 'Draw any people specified in the scene with clearly anime facial features, simple drawn nose and mouth, light peach halftones and small painted skin highlights. Use shallow, selective blends on the cheek and hands.';
const ENVIRONMENT_FINISH = 'Draw architecture and landscape in the same 2D treatment. Arrange foreground, midground and background by value and edge sharpness. Keep the planned focal object readable.';
const MATERIAL_FINISH = [
    'Draw existing clothing and accessories as deliberate anime color planes with localized real-world construction detail.',
    'Follow the specified fabric and trim. Set the weave scale by the material and viewing distance. Show fine fabric weave selectively on the nearest folds, with threads following the cloth as it bends and foreshortens.',
    'For tightly woven fine silk, paint a smooth surface made of dense, even filaments and a soft directional luster. Keep the individual threads barely visible at full-body scale and place short, muted sheen on folds that face the light. Reserve larger yarns and irregular matte weave for cloth specified as coarse. For spirit silk or another fictional fabric, keep its named material and visible traits.',
    'For patterned woven cloth, integrate tone-on-tone woven motifs into the surface where appropriate to the given textile and palette. For embroidery, draw individual embroidery stitches with short thread shadows near the decorated area. For layered gauze, use a sparse hint of weave at the turned edges, the color beneath each single layer and denser color where layers overlap.',
    'Give each named material its own reflection shape and value range. For polished metal, alternate short bright reflections and coherent dark reflections across the curved surface. Keep bevels, engraved recesses, linked rings and attachments readable at the viewing scale. For faceted gems, separate colored inner planes, a thin transmitted edge and a few crisp reflections inside a visible mount. For jade and pearls, use softly graded body color, a restrained surface reflection and any translucency appropriate to the named stone. Place short shadows at actual attachment and contact points.',
    'Draw existing trim as construction. Embroidery follows the cloth in fine stitches, bindings turn around the fabric edge, and chains and tassels hang from identifiable small rings. Use the named trim material and finish.',
    'For visible footwear, distinguish the upper, lining, bound opening, outsole forefoot, arch, heel seat and heel where visible. Match the upper to its specified material. Fabric uppers show soft directional sheen, leather keeps smooth restrained reflections, and patent leather uses sharper reflections. Keep decorative fittings visually separate from the upper and match contact shadows to the actual supported or lifted foot.',
    'Preserve intentional shine in explicitly specified lacquer, patent leather, latex, plastic objects and metallic cloth, with reflections painted in the same anime treatment.'
].join(' ');
const ART_EXCLUSIONS = 'Exclude live-action photography, photorealistic faces, realistic 3D or CGI shading, visible skin pores, glossy plastic or waxy skin, uniform highlights across unrelated materials, heavy uniform contours, added lettering, logos and watermarks.';
const PROVIDER_FINISH = {
    openai:'Reserve the finest drawing for the specified focus and key contact points. Preserve the scene’s depth of field and lighting cues with painted edges, light and texture.',
    gemini:'Carry the same contours, painted light and material separation through the figures, fabrics and props.',
    grok:'Keep the planned focal point distinct with graphic highlights, soft transitions and depth between the illustrated planes.'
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

export function artistPromptTemplates(artist) {
    const {positive,negative}=readArtistString(artist);
    return artist.mode==='adaptive' ? compileArtistTemplate(artist) : {positive,negative};
}
const CONFLICTING_MEDIUM = /\b(?:photo[ -]?realism|photo[ -]?realistic|hyper[ -]?realism|hyper[ -]?realistic|live[ -]?action|3d[ -]?(?:render\w*|cg|model\w*|animation|style)|cgi|octane(?: render)?|unreal engine|subsurface scattering|skin pores|realistic (?:face|facial (?:features|anatomy)|skin(?: texture| shaders?)?)|plastic figurine (?:style|rendering)|dslr|western comic style|pixel art|flat vector(?: art)?|watercolou?r (?:painting|style))\b|写实\s*3d|三维渲染|真人摄影|真人写实|照片级写实|写实(?:人脸|五官|肤质)|真人(?:五官|皮肤)|皮肤毛孔|像素画风|欧美漫画风|扁平矢量风/gi;
const OPPOSING_EXCLUSION = /^(?:2d|anime(?: style| illustration| face| facial features| eyes)?|2d anime illustration|azur lane(?: style)?|(?:fine tapered )?line ?art|(?:layered )?cel shad(?:ing|ows)|hand[ -]drawn (?:art|illustration|rendering)|stylized facial features|二次元(?:脸|五官|画风)?|赛璐璐(?:阴影)?|细线稿)$/i;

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
const generatedMediumTag = /^(?:(?:best|high|low|worst) quality|masterpiece|(?:layered )?cel shading|(?:anime|anime game|manga|watercolou?r(?: painting)?|oil painting|photorealistic|3d render|cgi|pixel art)(?: style| illustration)?|azur lane style|胶片摄影|写实风格|水彩画|像素画风)[.!。]?$/iu;

// These phrases are generated by the workshop's own default-style layer.
// They can survive in old compiled drafts or planner output, but must not
// compete with a newly selected reference or an immutable artist template.
// Physical weave detail is deliberately kept: it can be a garment fact.
const WORKSHOP_RENDERING_TAGS = new Set([
    ...LEGACY_TAGS.split(', '), ...PREVIOUS_ANIME_TAGS, ...PREVIOUS_BASE_TAGS,
    ...PREVIOUS_CHARACTER_TAGS, ...PREVIOUS_SPLASH_TAGS, ...PREVIOUS_SPLASH_CHARACTER_TAGS,
    ...ANIME_TAGS, ...CHARACTER_FINISH_TAGS
].filter(tag=>!['fine directional fabric weave','clear silhouette','clean silhouette','clear character silhouette','readable hands'].includes(tag)).map(tag=>tag.toLowerCase()));
function isWorkshopRenderingTag(tag) {
    return WORKSHOP_RENDERING_TAGS.has(tag.replace(/[.!。]$/u,'').toLowerCase());
}
function stripWorkshopRendering(value) {
    if (typeof value!=='string') return value;
    return mediumFragments(value).map((part,index)=>index%2 || !isWorkshopRenderingTag(mediumTag(part)) ? part : '')
        .join('').replace(/(?:\s*[,，;；]\s*){2,}/g,', ').replace(/^[\s,，;；]+|[\s,，;；]+$/g,'');
}
function selectedStyleScene(plan) {
    if (!plan || typeof plan!=='object') return plan;
    const fields=(entry,keys)=>!entry || typeof entry!=='object' ? entry : {...entry,
        ...Object.fromEntries(keys.filter(key=>typeof entry[key]==='string').map(key=>[key,stripWorkshopRendering(entry[key])]))};
    return {...fields(plan,['base']),
        shot:fields(plan.shot,['framing','camera','layout','focus','lighting']),
        characters:Array.isArray(plan.characters)?plan.characters.map(role=>
            fields(role,['positive','outfit','pose','expression','gaze'])):plan.characters,
        interactions:Array.isArray(plan.interactions)?plan.interactions.map(relation=>
            fields(relation,['action','response','object','contact'])):plan.interactions};
}

function stripArtistOverrides(value) {
    if (typeof value !== 'string') return value;
    return mediumFragments(value).map((part,index)=>{
        if (index%2) return part;
        const tag=mediumTag(part);
        if (generatedStyleTag.test(tag) || generatedMediumTag.test(tag) || isWorkshopRenderingTag(tag)) return '';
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

const RENDER_TECHNIQUE = /\b(?:ray[ -]?trac(?:ed|ing)|physically based render(?:ing)?|pbr(?: (?:material|texture)s?)?|realistic portrait photograph)\b|物理渲染|写实建模/gi;
const PRODUCT_PHOTOGRAPHY = /\b(?:(?:commercial|studio) (?:product|beauty|fashion) photography(?: lighting)?|product (?:photo|photography|render) lighting|product photography)\b|(?:商品|商业)摄影(?:级)?(?:光影|布光)?/gi;
const OPTICAL_CUES = /\b(?:\d{2,3}\s*mm\s+(?:(?:prime|portrait|camera)\s+)?lens|f\s*\/\s*\d+(?:\.\d+)?|photographic bokeh|film grain)\b/gi;
const FIGURE_SUBJECT = /\b(?:\d+(?:girls?|boys?)|woman|women|man|men|girl|boy|people|portrait of)\b|女子|少女|少年|人物立绘|角色海报/iu;
const EMPTY_SCENE = /(?:^|,\s*)(?:(?:an?|the) )?(?:empty|unoccupied)\b|\b(?:no|without) (?:visible )?people\b|空镜|无人(?:的|场景|庭院|街道|房间)/iu;

function cleanScene(text = '', preserveOpticalCues = false) {
    return mediumFragments(text).map((fragment,index) => {
        if (index % 2) return fragment;
        let value = fragment.replace(PRODUCT_PHOTOGRAPHY,'controlled painted reflections')
            .replace(CONFLICTING_MEDIUM,'').replace(RENDER_TECHNIQUE,'');
        if (!preserveOpticalCues) value = value.replace(OPTICAL_CUES,'');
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

function visibleSubject(role,index,preserveOpticalCues = false) {
    const positive = cleanScene(role.positive,preserveOpticalCues);
    if (!positive) throw Error('第 ' + (index+1) + ' 个人物分栏缺少可画的人物描述。');
    return positive;
}

function unpackArtPlan(plan) {
    const tagPrefix = [
        ...[ANIME_TAGS,[...ANIME_TAGS,...CHARACTER_FINISH_TAGS],PREVIOUS_BASE_TAGS,
            [...PREVIOUS_BASE_TAGS,...PREVIOUS_CHARACTER_TAGS],PREVIOUS_ANIME_TAGS,
            PREVIOUS_SPLASH_TAGS,[...PREVIOUS_SPLASH_TAGS,...PREVIOUS_SPLASH_CHARACTER_TAGS]]
            .flatMap(tags=>[[...tags,DEFAULT_FOCUS_TAG].join(', '),tags.join(', ')]),LEGACY_TAGS
    ].sort((a,b)=>b.length-a.length)
        .find(prefix => plan.base?.startsWith(prefix + ', '));
    if (tagPrefix) {
        const priorExclusions = ANIME_EXCLUSIONS.join(', ')
            .replace('plastic figurine rendering, uniform highlights across unrelated materials',
                'plastic figurine, metallic fabric sheen');
        const defaultPrefix=[ANIME_EXCLUSIONS.join(', '),priorExclusions].find(value=>
            plan.negative===value || plan.negative?.startsWith(value+', '));
        // Only a complete, recognized default wrapper authorizes removing its
        // exclusion prefix. Identical individual user/style exclusions survive.
        const negative=defaultPrefix ? plan.negative.slice(defaultPrefix.length).replace(/^, /,'') : plan.negative;
        plan = {...plan,negative};
        let base = plan.base.slice(tagPrefix.length + 2);
        for (const [,tag] of TEXTILE_FINISH_TAGS) {
            if (base.startsWith(tag + ', ')) base = base.slice(tag.length + 2);
        }
        const suffix = ', ' + NAI_REFERENCE_WEIGHT;
        const tail = base.lastIndexOf(suffix);
        if (tail === -1 || !base.endsWith('::')) return {...plan,base};
        const prior = base.slice(tail + suffix.length,-2);
        const accents = savedAccents(prior);
        return accents.length && accents.join(', ') === prior ? {...plan,base:base.slice(0,tail),accents} : {...plan,base};
    }
    if (![ART_DIRECTION,...PREVIOUS_ART_DIRECTIONS].some(direction=>plan.base?.startsWith(direction+'\n\n'))) return plan;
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
    const hasFigure = plan.characters.length > 0 || FIGURE_SUBJECT.test(base) && !EMPTY_SCENE.test(base);
    const characters = plan.characters.map((role,index) => ({
        positive:visibleSubject(role,index), negative:approvedNegative(role.negative)
    }));
    const visibleMaterials = [base,...characters.map(role => role.positive)].join(', ');
    const textileTags = TEXTILE_FINISH_TAGS.filter(([pattern]) => pattern.test(visibleMaterials)).map(([,tag]) => tag);
    return {
        base:artTags([...ANIME_TAGS,...(hasFigure ? CHARACTER_FINISH_TAGS : []),
            !plan.userDirected && plan.characters.length ? DEFAULT_FOCUS_TAG : '',...textileTags,base,
            accents.length ? NAI_REFERENCE_WEIGHT + accents.join(', ') + '::' : '']),
        negative:artTags([...ANIME_EXCLUSIONS,approvedNegative(plan.negative)]),
        characters
    };
}

const REFERENCE_FINISH_TAGS = ['coherent lighting'];
const REFERENCE_FIGURE_TAGS = ['coherent anatomy'];
const REFERENCE_STRUCTURE_NEGATIVE = ['bad anatomy','bad hands','fused fingers','disconnected limbs','floating accessories'];
const REFERENCE_FINISH_PROSE = 'Explicit user and scene requirements determine the subjects, identity, wardrobe design, assigned object colors, actions and framing. The reference determines how those facts are drawn: its shape language, feature simplification, line hierarchy, color and value relationships, shadow boundaries, highlight shapes and deliberate omissions. Do not borrow its people, clothing, pose or layout. Preserve its level of simplification and detail; do not replace it with a generic polished finish, added surface texture or more realism. Keep named parts attached and object contact coherent within that drawing language.';
const REFERENCE_DETAIL_PRIORITY_PROSE = 'Specific observed relationships in the signature and rendering techniques take priority over broad style labels and summary adjectives. Preserve their relative widths, shapes, edge connections, value ranges, shadow coverage and omissions rather than substituting a generic treatment. Color matching includes the relationships between base values, shadow hues and highlight intensity, not merely a similar palette.';
const REFERENCE_FIGURE_PROSE = 'Depict the specified identity through the reference’s facial-feature and eye-construction conventions. Face silhouette, relative feature placement and scale, eyelid and lash connections, stroke width and taper, iris zoning and skin-value structure are transferable drawing conventions, not prohibited character-identity copying. Preserve explicitly requested individual traits and body design while following those construction rules; do not add unobserved layers, separation, contrast or highlights. Follow the observed skin base-value relationships, warm/cool shifts, blush coverage and highlight amount rather than replacing them with generic pale, smooth or glossy skin.';
const REFERENCE_FIGURE_CUE = /\b(?:faces?|facial|eyes?|iris(?:es)?|eyelashes|lashes|pupils?|eyebrows?|nose|mouth|lips?|cheeks?|skin|hair|hands?|fingers?|limbs?|anatomy|costume|garments?|clothing|fabric|body|bodily)\b|眼|睫毛|虹膜|发束|头发|肌肤|脸|五官|服饰|衣服|手指/iu;
const REFERENCE_SIGNATURE_LABELS = {medium:'Medium and drawing process visible in the result',shapeLanguage:'Shape language and simplification',lineHierarchy:'Contour and internal-line hierarchy',shadowDesign:'Shadow shape and edge rules',highlightDesign:'Highlight shapes and placement',detailBudget:'Detail density and deliberate omissions'};
const REFERENCE_CONTENT_TAG = /\b(?:\d+\s*(?:girls?|boys?|women|men)|solo|(?:blue|red|green|golden|silver|white|black|brown|pink|purple|blond|blonde) (?:hair|eyes)|(?:long|short|medium) hair|dress|skirt|blouse|jacket|coat|uniform|bedroom|sitting|standing|looking at viewer|full body|upper body|close-up)\b|\b(?:artist|copyright)\s*:/iu;
const REFERENCE_QUALITY_TAG = /^(?:masterpiece|best quality|very aesthetic|no text|location)$/iu;
const REFERENCE_TECHNIQUE_TAGS = [
    [/\b(?:fine|thin|tapered)\s+(?:line|contour)|细线/iu,'fine lineart'],[/colored (?:inner )?(?:lines?|lineart)|tinted linework/iu,'colored lineart'],
    [/pastel|粉彩/iu,'pastel colors'],[/muted|desaturated|低饱和/iu,'muted colors'],
    [/hard (?:shadow|edge)|crisp shadow|硬边阴影/iu,'hard-edged shadows'],[/soft (?:shadow|shading|transition)|柔和过渡/iu,'soft shading'],
    [/backlight|逆光/iu,'backlighting'],[/diffus(?:e|ed)|soft (?:ambient |key )?light|漫射光/iu,'soft lighting'],
    [/cel shad|赛璐璐/iu,'cel shading'],[/painterly|painted color|厚涂/iu,'painterly shading'],
    [/flat (?:fills?|colou?rs?)|平涂/iu,'flat colors'],[/graphic (?:shape|silhouette)|图形化/iu,'graphic shapes'],
    [/rounded (?:shape|form)|圆润造型/iu,'rounded shapes'],[/angular (?:shape|form)|几何折角/iu,'angular shapes'],
    [/watercolou?r|水彩/iu,'watercolor'],[/oil paint|油画/iu,'oil painting'],[/textured brush|brush grain|笔触肌理/iu,'textured brushwork'],
    [/\b3d\b|三维|三渲二/iu,'3d rendering'],[/photorealis|照片级|写实摄影/iu,'photorealistic'],
    [/grouped hair|hair locks|发束/iu,'grouped hair locks'],[/graphic hair|banded hair|块状发光/iu,'graphic hair highlights'],
    [/fine.*(?:weave|filament)|细密.*(?:织|纹)/iu,'fine fabric weave'],[/embroider|绣线|刺绣/iu,'fine embroidery detail'],
    [/metal.*reflect|reflect.*metal|金属反光/iu,'controlled metallic reflections'],[/gem.*(?:facet|highlight)|宝石.*切面/iu,'faceted gemstone highlights']
];

function appendUnique(base, values) {
    const present = new Set(mediumFragments(base || '').filter((_,index)=>index%2===0).map(value=>value.trim().toLowerCase()));
    const added = values.filter(value=>{
        const key=value.trim().toLowerCase();
        if (!key || present.has(key)) return false;
        present.add(key);
        return true;
    });
    return added.length ? (base ? base+', ' : '')+added.join(', ') : base || '';
}

export function referenceNaiQuality(base, model, enabled) {
    if (!enabled) return base;
    const tags = [...(model==='nai-diffusion-4-5-full' ? ['location'] : []),'very aesthetic','masterpiece','no text'];
    // Inspect existing text without reserializing it: embedded fixed fragments
    // retain their original whitespace, separators and emphasis byte for byte.
    const absent = tags.filter(tag=>!new RegExp('\\b'+tag.replace(/ /g,'\\s+')+'\\b','iu').test(base));
    return appendUnique(base,absent);
}

const REFERENCE_NEGATION = /\b(?:no|not|never|without|avoid|avoiding|exclude|excluding|omit|omitting|rather than|instead of|free of|absence of|absent|lacks?|do not|does not)\b|\bno[-_]?(?:3d|photoreal|fabric[-_]?weave)|\bnon[-\s](?=3d|photoreal|realistic)|不要|避免|不使用|不采用|不画|没有|而不是|非写实|无(?:纹理|肌理|高光|笔触|三维|写实)/iu;

function positiveTechniqueParts(value) {
    if (typeof value!=='string' || !value.trim()) return [];
    // A comma after "avoid" can continue an exclusion list. Keep that scope
    // until a sentence/semicolon, instead of turning "avoid 3D, pores" into
    // positive 3D or skin tags. Missing a weak hint is safer than reversing it.
    return value.split(/[;；\r\n]+|(?<=[A-Za-z])\.[ \t]+|\bbut\b|\bhowever\b/iu).flatMap(sentence=>{
        let exclusion=false;
        return mediumFragments(sentence).filter((_,index)=>index%2===0).map(part=>{
            exclusion ||= REFERENCE_NEGATION.test(part);
            return exclusion ? '' : part.trim();
        }).filter(Boolean);
    });
}

function shortTechniqueTags(value) {
    const parts=positiveTechniqueParts(value);
    const short=parts.filter(part=>
        part && part.length<=64 && part.split(/\s+/).length<=7 && !/[.!?]/.test(part) &&
        !REFERENCE_CONTENT_TAG.test(part) && !REFERENCE_QUALITY_TAG.test(part) && !REFERENCE_NEGATION.test(part));
    // A short, explicit observation keeps its qualifiers. For a long rule,
    // broad medium vocabulary is a conservative fallback, but collapsing an
    // eyelid/lash or skin construction into "grouped eyelashes"/"dewy skin"
    // discards the very limits that distinguish one reference from another.
    const known=parts.filter(part=>!short.includes(part)).flatMap(part=>REFERENCE_TECHNIQUE_TAGS
        .filter(([pattern])=>pattern.test(part)).map(([,tag])=>tag));
    return [...new Set([...short,...known])];
}

function referenceStyleSource(style) {
    return {...Object.fromEntries(['line','color','light','rendering','composition'].map(key=>[key,style[key] ?? ''])),
        techniques:style.techniques ?? {},signature:style.signature ?? {},avoid:style.avoid ?? []};
}

function referenceExclusions(style,hasFigure) {
    return (Array.isArray(style.avoid)?style.avoid:[]).filter(value=>typeof value==='string' && value.trim() &&
        (hasFigure || !REFERENCE_FIGURE_CUE.test(value))).map(value=>value.trim()
        .replace(/^(?:do not use|do not add|never use|avoid|exclude|omit|without|no)\s+/iu,'')
        .replace(/^(?:不要|避免|不使用|不采用|不画)\s*/u,'')).filter(Boolean);
}

function applicableReferenceText(value,hasFigure) {
    if (typeof value!=='string' || !value.trim()) return '';
    if (hasFigure) return value.trim();
    // A signature can mention both universal edge rules and face-only rules.
    // Retain independently stated environment rules without adding a figure.
    return value.split(/[;；\r\n]+|(?<=[A-Za-z])\.[ \t]+/u)
        .filter(part=>!REFERENCE_FIGURE_CUE.test(part)).map(part=>part.trim()).filter(Boolean).join('; ');
}

function compactReferenceTags(style, hasFigure) {
    const source=referenceStyleSource(style);
    const cached=style.naiTags && (!style.naiTagsSource ||
        JSON.stringify(referenceStyleSource(style.naiTagsSource))===JSON.stringify(source));
    const keys = hasFigure ? REFERENCE_NAI_TAG_FIELDS : ['style'];
    const modelTags = cached ? keys.flatMap(key=>Array.isArray(style.naiTags[key]) ? style.naiTags[key] : [])
        .filter(tag=>typeof tag==='string' && !REFERENCE_NEGATION.test(tag)) : [];
    const traits=[...REFERENCE_SIGNATURE_FIELDS.map(key=>style.signature?.[key]),
        style.line,style.color,style.light,style.rendering,style.composition,
        ...(hasFigure ? REFERENCE_TECHNIQUE_FIELDS.map(key=>style.techniques?.[key]) : [])]
        .map(value=>applicableReferenceText(value,hasFigure));
    const tags = modelTags.length ? modelTags : traits.flatMap(shortTechniqueTags);
    return [...new Set([...tags.filter(tag=>typeof tag==='string' && tag.length<=64 &&
        !REFERENCE_CONTENT_TAG.test(tag) && !REFERENCE_QUALITY_TAG.test(tag) &&
        (hasFigure || !REFERENCE_FIGURE_CUE.test(tag))),...shortTechniqueTags(style.positive)
            .filter(tag=>hasFigure || !REFERENCE_FIGURE_CUE.test(tag))])].slice(0,32);
}

export function referenceStylePrompt(input, style, protocol, separateNegative = false) {
    const plan = selectedStyleScene(unpackArtPlan(input));
    if (!plan.base?.trim()) throw Error('请填写明确的场景或画面主体。');
    const hasFigure = plan.characters.length>0 || FIGURE_SUBJECT.test(plan.base) && !EMPTY_SCENE.test(plan.base);
    const finish = [...REFERENCE_FINISH_TAGS,...(hasFigure ? REFERENCE_FIGURE_TAGS : [])];
    const defects = hasFigure ? REFERENCE_STRUCTURE_NEGATIVE : [];
    const exclusions = referenceExclusions(style,hasFigure);
    const traits = [
        ...REFERENCE_SIGNATURE_FIELDS.map(key=>[REFERENCE_SIGNATURE_LABELS[key],style.signature?.[key]]),
        ['Linework',style.line],['Color',style.color],['Light and shadows',style.light],
        ['Rendering and materials',style.rendering],['Detail balance',style.composition],['Additional style cues',style.positive],
        ...(hasFigure ? REFERENCE_TECHNIQUE_FIELDS.map(key=>[key+' rendering technique',style.techniques?.[key]]) : [])
    ].map(([label,value])=>[label,applicableReferenceText(value,hasFigure)]).filter(([,value])=>value);
    if (style.embeddedPrompt && style.metadataImageOnly!==true) {
        const compiled=artistPrompt(plan,style.embeddedPrompt,protocol,separateNegative);
        if (protocol==='nai') return {...compiled,base:appendUnique(compiled.base,
            [...compactReferenceTags(style,hasFigure),...finish]),
            negative:appendUnique(compiled.negative,[...exclusions,...defects,style.negative].filter(Boolean))};
        return {...compiled,base:[compiled.base,
            traits.length && 'Additional reference technique overrides:\n'+traits.map(([label,value])=>label+': '+value).join('\n'),
            REFERENCE_FINISH_PROSE,
            REFERENCE_DETAIL_PRIORITY_PROSE,
            hasFigure && REFERENCE_FIGURE_PROSE,
            !separateNegative && defects.length && 'Avoid structural defects: '+defects.join(', '),
            !separateNegative && (exclusions.length || style.negative) &&
                'Additional style exclusions: '+[...exclusions,style.negative].filter(Boolean).join(', ')].filter(Boolean).join('\n\n'),
            negative:separateNegative ? appendUnique(compiled.negative,[...exclusions,...defects,style.negative].filter(Boolean)) : compiled.negative};
    }
    const negative = appendUnique([style.negative,plan.negative].filter(Boolean).join(', '),[...exclusions,...defects]);
    const characters = plan.characters.map((role,index)=>{
        if (typeof role.positive!=='string' || !role.positive.trim()) throw Error('第 '+(index+1)+' 个人物分栏缺少可画的人物描述。');
        return {positive:role.positive,negative:role.negative || ''};
    });
    if (protocol==='nai') return {
        base:appendUnique([...compactReferenceTags(style,hasFigure),plan.base].filter(Boolean).join(', '),
            finish),negative,characters
    };
    const art = traits.map(([label,value])=>label+': '+value).join('\n');
    const people = characters.map((role,index)=>'Subject '+(index+1)+': '+role.positive+
        (!separateNegative && role.negative ? ' Avoid: '+role.negative : ''));
    return {base:['Illustrate using these reference art techniques:\n'+art,
        'Use the style on the requested scene. Derive the people, clothes, objects, viewpoint and layout from the scene below.',
        REFERENCE_FINISH_PROSE,
        REFERENCE_DETAIL_PRIORITY_PROSE,
        hasFigure && REFERENCE_FIGURE_PROSE,
        'Scene to illustrate: '+plan.base,...people,!separateNegative && negative && 'Exclusions: '+negative].filter(Boolean).join('\n\n'),
        negative:separateNegative ? appendUnique(negative,characters.map(role=>role.negative).filter(Boolean)) : negative,characters:[]};
}

function fillArtistSlot(template,slot,value,joiner) {
    if (!template) return value;
    if (template.includes(slot)) return template.replaceAll(slot,()=>value);
    return value ? template+joiner+value : template;
}

export function artistPrompt(input,artist,protocol,separateNegative=false) {
    const {positive,negative}=artistPromptTemplates(artist);
    const plan = selectedStyleScene(unpackArtPlan(input));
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

export function animeProsePlan(input, style, protocol, separateNegative = false) {
    const plan = unpackArtPlan(input);
    const base = cleanScene(plan.base,true);
    if (!base) throw Error('请填写明确的场景或画面主体。');
    const accents = style ? referenceAccents(style) : plan.accents ?? [];
    const negatives = approvedNegative(plan.negative);
    const roleNegatives = plan.characters.map(role => approvedNegative(role.negative));
    const subjects = plan.characters.map((role,index) => {
        const positive = visibleSubject(role,index,true);
        const negative = separateNegative ? '' : roleNegatives[index];
        return 'Subject ' + (index+1) + ' in the scene. ' + positive + (negative ? ' Avoid for this subject: ' + negative : '');
    });
    const focus = plan.userDirected ? DIRECTED_FOCUS_PROSE : plan.characters.length ? DEFAULT_FOCUS_PROSE : '';
    const empty = !plan.characters.length && EMPTY_SCENE.test(base);
    const figure = plan.characters.length || FIGURE_SUBJECT.test(base) ? FIGURE_FINISH : UNSTRUCTURED_FIGURE_FINISH;
    const finish = [DRAWING_FINISH,!empty && figure,MATERIAL_FINISH,!plan.characters.length && ENVIRONMENT_FINISH,focus,PROVIDER_FINISH[protocol]]
        .filter(Boolean).join(' ');
    return {
        base:[ART_DIRECTION, ART_PRIORITY, 'Scene to illustrate: ' + base, ...subjects, finish,
            accents.length && REFERENCE_LABEL + accents.join(', '),
            !separateNegative && negatives && 'Scene exclusions: ' + negatives,
            !separateNegative && ART_EXCLUSIONS].filter(Boolean).join('\n\n'),
        negative:separateNegative ? artTags([...ANIME_EXCLUSIONS,negatives,...roleNegatives]) : '',
        characters:[]
    };
}
