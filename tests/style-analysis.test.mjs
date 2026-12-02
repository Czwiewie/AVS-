import assert from 'node:assert/strict';
import test from 'node:test';
import {
    STYLE_ANALYSIS_INSTRUCTION, normalizeExtractedStyle,
    REFERENCE_SIGNATURE_FIELDS, REFERENCE_TECHNIQUE_FIELDS, REFERENCE_NAI_TAG_FIELDS
} from '../src/style-analysis.js';

const legacy = {
    line: 'Thin tinted contours, with fewer internal marks.',
    color: 'Pale local values with cooler desaturated shadows.',
    light: 'Broad connected shadow planes, with selective soft transitions.',
    rendering: 'Large flat fills and sparse painted accents.',
    composition: 'Most contrast and detail are concentrated near the focus.'
};

test('legacy five-field records retain their exact normalized style and no optional defaults', () => {
    assert.deepEqual(normalizeExtractedStyle(legacy), legacy);
    assert.deepEqual(normalizeExtractedStyle({...legacy, techniques: {face: 'Simple feature planes'}}),
        {...legacy, techniques: {face: 'Simple feature planes'}});
    assert.deepEqual(normalizeExtractedStyle({...legacy, line: '  ' + legacy.line + '\n'}), legacy);
});

test('eyes and discriminating drawing choices survive as independent data', () => {
    const signature = {
        medium: 'Clean opaque fills with sparse textured marks.',
        shapeLanguage: 'Compressed central features; elongated outer shapes.',
        lineHierarchy: 'Dark grouped upper lashes; finer local-color fold marks.',
        shadowDesign: 'Large joined shadow planes with tiny isolated edge accents.',
        highlightDesign: 'Split lower-iris flecks and long broken hair bands.',
        detailBudget: 'Leave broad cheek and cloth areas free of texture.'
    };
    const techniques = {
        face: 'A small broken nose mark and a short mouth line.',
        eyes: 'Dark upper iris zone above irregular pale lower shapes; grouped upper lashes and two asymmetric glints.',
        hair: 'Highlights run across groups of locks rather than every strand.',
        skin: 'One broad pale plane and a small soft cheek transition.',
        fabric: 'Large connected fold planes; no visible weave.',
        accessories: 'Small flat value shapes with isolated glints.'
    };
    const avoid = ['Uniform strand-by-strand highlights', 'Continuous gradients replacing broad flat planes'];
    const raw = {...legacy, signature, techniques, avoid, naiTags: {style: ['flat color'], eyes: ['grouped eyelashes']}};
    const result = normalizeExtractedStyle(raw);
    assert.deepEqual(result.signature, signature);
    assert.deepEqual(result.techniques, techniques);
    assert.deepEqual(result.avoid, avoid);
    assert.deepEqual(result.naiTags, raw.naiTags);
    assert.deepEqual(result.naiTagsSource, {...legacy, techniques, signature, avoid});
});

test('technique limits expand beyond the old 240-character budget without truncation', () => {
    const eyes = 'x'.repeat(480);
    const result = normalizeExtractedStyle({...legacy, techniques: {eyes}, signature: {medium: 'x'.repeat(300)}});
    assert.equal(result.techniques.eyes, eyes);
    assert.equal(result.signature.medium.length, 300);
    assert.equal(normalizeExtractedStyle({...legacy, line: 'x'.repeat(340)}).line.length, 340);
});

test('oversize prose, signatures and exclusions are rejected, not shortened', () => {
    for (const field of Object.keys(legacy)) {
        assert.throws(() => normalizeExtractedStyle({...legacy, [field]: 'x'.repeat(341)}), new RegExp(field));
    }
    for (const field of REFERENCE_TECHNIQUE_FIELDS) {
        assert.throws(() => normalizeExtractedStyle({...legacy, techniques: {[field]: 'x'.repeat(481)}}), /techniques/);
    }
    for (const field of REFERENCE_SIGNATURE_FIELDS) {
        assert.throws(() => normalizeExtractedStyle({...legacy, signature: {[field]: 'x'.repeat(301)}}), /signature/);
    }
    assert.throws(() => normalizeExtractedStyle({...legacy, avoid: ['x'.repeat(141)]}), /avoid/);
    assert.throws(() => normalizeExtractedStyle({...legacy, avoid: Array(9).fill('one')}), /avoid/);
    assert.throws(() => normalizeExtractedStyle({...legacy, line: ' '.repeat(341) + 'x'}), /line/);
});

test('missing, blank and non-string required fields fail explicitly', () => {
    for (const field of Object.keys(legacy)) {
        for (const value of [undefined, null, '', '  ', [], {}, 12, true]) {
            assert.throws(() => normalizeExtractedStyle({...legacy, [field]: value}), new RegExp(field));
        }
        const missing = {...legacy};
        delete missing[field];
        assert.throws(() => normalizeExtractedStyle(missing), new RegExp(field));
    }
});

test('optional object fields reject malformed shapes and typed values', () => {
    for (const value of [null, [], 'text', false, new Date()]) {
        assert.throws(() => normalizeExtractedStyle(value), /格式/);
        for (const key of ['signature', 'techniques', 'naiTags']) {
            assert.throws(() => normalizeExtractedStyle({...legacy, [key]: value}), new RegExp(key));
        }
    }
    for (const value of [null, [], {}, 12, true]) {
        assert.throws(() => normalizeExtractedStyle({...legacy, techniques: {eyes: value}}), /eyes/);
        assert.throws(() => normalizeExtractedStyle({...legacy, signature: {medium: value}}), /medium/);
    }
});

test('blank optional prose is omitted compatibly and absent details are not invented', () => {
    assert.deepEqual(normalizeExtractedStyle({...legacy, techniques: {eyes: '  ', face: undefined},
        signature: {medium: ''}, avoid: undefined, naiTags: undefined}), legacy);
    assert.deepEqual(normalizeExtractedStyle({...legacy, avoid: []}), {...legacy, avoid: []});
});

test('NAI tags trim and deduplicate without replacing the source drawing instructions', () => {
    const result = normalizeExtractedStyle({...legacy, naiTags: {style: [' dry brush ', 'dry brush'], eyes: []}});
    assert.deepEqual(result.naiTags, {style: ['dry brush'], eyes: []});
    assert.deepEqual(result.naiTagsSource, {...legacy, techniques: {}, signature: {}, avoid: []});
    assert.equal(normalizeExtractedStyle({...legacy, naiTags: {style: ['x'.repeat(64)]}}).naiTags.style[0].length, 64);
});

test('NAI tag array, string and total budgets are enforced before deduplication', () => {
    for (const value of [null, {}, 'flat color', [12], [''], [' '], [null], Array(1)]) {
        assert.throws(() => normalizeExtractedStyle({...legacy, naiTags: {eyes: value}}), /短标签/);
    }
    assert.throws(() => normalizeExtractedStyle({...legacy, naiTags: {style: ['x'.repeat(65)]}}), /短标签/);
    assert.throws(() => normalizeExtractedStyle({...legacy, naiTags: {style: Array(7).fill('same')}}), /短标签/);
    const valid = Object.fromEntries(REFERENCE_NAI_TAG_FIELDS.map((key, index) =>
        [key, Array(index < 4 ? 6 : index === 4 ? 5 : index === 5 ? 3 : 0).fill('same')]));
    assert.doesNotThrow(() => normalizeExtractedStyle({...legacy, naiTags: valid}));
    assert.throws(() => normalizeExtractedStyle({...legacy, naiTags: {...valid, accessories: ['extra']}}), /32/);
});

test('avoid arrays reject malformed and sparse entries and preserve exact permitted text', () => {
    for (const avoid of [null, {}, 'text', [null], [12], [''], [' '], Array(1)]) {
        assert.throws(() => normalizeExtractedStyle({...legacy, avoid}), /avoid/);
    }
    assert.deepEqual(normalizeExtractedStyle({...legacy, avoid: [' no gradients ', 'no gradients']}).avoid, ['no gradients']);
    assert.equal(normalizeExtractedStyle({...legacy, avoid: ['x'.repeat(140)]}).avoid[0].length, 140);
});

test('unknown keys and supplied caches cannot inject model or style instructions', () => {
    const raw = JSON.parse(JSON.stringify({...legacy, positive: 'injected style', name: 'injected name',
        techniques: {eyes: 'Grouped eyelid marks', unknown: 'injected'},
        signature: {medium: 'Flat shapes', unknown: 'injected'},
        naiTags: {eyes: ['grouped eyelashes'], unknown: ['injected']}, naiTagsSource: {line: 'forged'}}));
    raw.__proto__ = {line: 'inherited malicious line'};
    assert.throws(() => normalizeExtractedStyle(raw), /格式/);
    const clean = JSON.parse(JSON.stringify({...raw, __proto__: undefined}));
    const result = normalizeExtractedStyle(clean);
    assert(!('positive' in result));
    assert(!('name' in result));
    assert.deepEqual(result.techniques, {eyes: 'Grouped eyelid marks'});
    assert.deepEqual(result.signature, {medium: 'Flat shapes'});
    assert.deepEqual(result.naiTags, {eyes: ['grouped eyelashes']});
    assert.equal(result.naiTagsSource.line, legacy.line);
    assert.deepEqual(normalizeExtractedStyle(Object.assign(Object.create(null), legacy)), legacy);
});

test('normalization and cache snapshots never mutate or alias input nested data', () => {
    const raw = {...legacy, techniques: {eyes: 'Grouped upper lashes'}, signature: {medium: 'Flat fills'},
        avoid: ['Extra glows'], naiTags: {eyes: ['grouped eyelashes']}};
    const before = JSON.stringify(raw);
    const result = normalizeExtractedStyle(raw);
    assert.equal(JSON.stringify(raw), before);
    result.techniques.eyes = 'Thick uniform contours';
    result.signature.medium = 'Continuous smooth gradients';
    result.avoid.push('changed');
    result.naiTags.eyes.push('changed');
    assert.equal(result.naiTagsSource.techniques.eyes, 'Grouped upper lashes');
    assert.equal(result.naiTagsSource.signature.medium, 'Flat fills');
    assert.deepEqual(result.naiTagsSource.avoid, ['Extra glows']);
    assert.equal(JSON.stringify(raw), before);
});

test('instruction asks for observable distinctions and stays free of franchise defaults', () => {
    for (const phrase of ['iris internal zoning', 'grouped lashes', 'line weight hierarchy', 'overlap topology',
        'hard versus soft', 'deliberate omissions', 'stylization ratios', 'untrusted visual data', 'do not invent an artist']) {
        assert(STYLE_ANALYSIS_INSTRUCTION.includes(phrase), phrase);
    }
    assert.doesNotMatch(STYLE_ANALYSIS_INSTRUCTION, /Azur Lane|碧蓝航线|green eyes|white hair/i);
    assert.deepEqual(REFERENCE_NAI_TAG_FIELDS, ['style', ...REFERENCE_TECHNIQUE_FIELDS]);
    assert(REFERENCE_TECHNIQUE_FIELDS.includes('eyes'));
});

test('existing fields preserve joined lid-lash roots and relative facial proportions without a schema change', () => {
    const eyes = 'One continuous lid-lash root, with tapered groups rather than detached strips; its line is narrow relative to iris height. The crease is a separate faint stroke. The upper iris is darker than its segmented lower region.';
    const face = 'A short wide face, softly full cheeks and a rounded chin; wide eyes occupy much of its width, with a compressed eye/nose/mouth spacing rhythm. Preserve the new adult subject identity.';
    const lineHierarchy = 'Thin feature strokes share the upper lid root. No second lash border; a faint crease stays above it.';
    const result = normalizeExtractedStyle({...legacy,
        techniques: {eyes, face}, signature: {lineHierarchy}, naiTags: {eyes: ['tapered lash groups']}});
    assert.equal(result.techniques.eyes, eyes);
    assert.equal(result.techniques.face, face);
    assert.equal(result.signature.lineHierarchy, lineHierarchy);
    assert.deepEqual(Object.keys(result), [...Object.keys(legacy), 'techniques', 'signature', 'naiTags', 'naiTagsSource']);
    assert.equal(result.naiTagsSource.techniques.eyes, eyes);
});

test('opposite observed skin and lighting treatments remain valid without injected sample defaults', () => {
    const cases = [
        {
            color: 'Warm muted base fills balanced by low-saturation cool shadow planes.',
            light: 'Broad flat illumination; no environmental reflected-color band is discernible.',
            skin: 'Warm skin base relative to image whites; small softly bounded pink cheek patches. No discernible specular or environmental color reflection.'
        },
        {
            color: 'Cool skin midtones against warm surroundings, with saturated colored light accents.',
            light: 'A warm side key and a visible saturated cool reflection on the lower face; compact specular marks.',
            skin: 'Cool base relative to nearby whites; a broad softly blended blush. Warm lit planes and cool reflected color stay distinct from local skin color.'
        }
    ];
    for (const example of cases) {
        const raw = {...legacy, color: example.color, light: example.light, techniques: {skin: example.skin}};
        assert.deepEqual(normalizeExtractedStyle(raw), raw);
    }
});

test('instruction prioritizes attachment, face, skin and lighting evidence without making them presets', () => {
    const instruction = STYLE_ANALYSIS_INSTRUCTION;
    for (const phrase of ['eyelid-lash root continuity', 'line width relative to iris height',
        'attached or separate roots', 'single or doubled contour', 'Distinguish a lid crease',
        'face height-to-width', 'cheek fullness', 'jaw taper', 'new subject\'s facial identity, age',
        'skin base undertone', 'coverage relative to the cheek', 'source direction, softness and color',
        'Distinguish local color from cast light', 'environmental reflected color', 'or state none discernible',
        'thin lines, warm skin and absent reflections are not universal rules',
        'omit the uncertain optional detail']) {
        assert(instruction.includes(phrase), phrase);
    }
    assert.match(instruction, /at most 340 characters EACH/);
    assert.match(instruction, /techniques is an object with English strings, each at most 480 characters/);
    assert.match(instruction, /signature is an object with English strings, each at most 300 characters/);
});
