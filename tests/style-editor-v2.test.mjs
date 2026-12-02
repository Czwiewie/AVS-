import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS} from '../src/style-analysis.js';
import {STYLE_FIELDS} from '../src/api.js';
import {workshopPanel} from '../src/panel.js';

const source=readFileSync(new URL('../src/studio.js',import.meta.url),'utf8');
const section=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const editor=new Function('state','deps',`
    const {STYLE_FIELDS,REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS}=deps;
    const text=key=>state.fields[key] || '', activeStyle=()=>state.style;
    const addStyle=(value,replace)=>{state.saved=value;state.replace=replace;}, notify=()=>{};
    ${section('    function saveStyle(','    function readDraw(')}
    return saveStyle;
`);
const populated=new Function('state','deps',`
    const {STYLE_FIELDS,REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS}=deps;
    const savedStyles=()=>state.style?[state.style]:[],activeStyle=()=>state.style;
    const field=key=>state.fields[key]??=( {value:'',textContent:'',replaceChildren(){}} );
    const Option=function(label,value){this.value=value;this.label=label;},DEFAULT_ART_LABEL='默认画风',job=null;
    const setNaiStyleOptions=()=>{},settings=()=>({});
    let draftStyle,draftReference;
    const chosenArtStyle=()=>state.style,drawingStyle=()=>state.style,embeddedView={render(){}},syncArtistChoice=()=>{};
    ${section('    function populateStyles(','    function describeReferenceTransport(')}
    return populateStyles;
`);
const deps={STYLE_FIELDS,REFERENCE_TECHNIQUE_FIELDS,REFERENCE_SIGNATURE_FIELDS};
function fixture(){
    const style={id:'one',name:'source',reference:true,imageId:'original',line:'fine contours',color:'muted',light:'flat',rendering:'cel',composition:'quiet',
        techniques:{eyes:'segmented iris highlights',fabric:'broad flat fold planes'},
        signature:{medium:'flat fills',shadowDesign:'angular shadow shapes'},avoid:['smooth glowing irises'],
        naiTags:{eyes:['segmented highlights']},naiTagsSource:{source:'cache'},embeddedPrompt:{positive:'1.2::artist:exact::,  raw\n'}};
    const fields={styleName:'renamed',stylePositive:'',styleNegative:'',styleAvoid:style.avoid.join('\n')};
    for(const key of STYLE_FIELDS)fields['style-'+key]=style[key];
    for(const key of REFERENCE_TECHNIQUE_FIELDS)fields['technique-'+key]=style.techniques[key]||'';
    for(const key of REFERENCE_SIGNATURE_FIELDS)fields['signature-'+key]=style.signature[key]||'';
    return {style,fields};
}
test('actual editor preserves new observations, original image and exact embedded prompt when renaming',()=>{
    const state=fixture();editor(state,deps)(true);
    for(const key of ['techniques','signature','avoid','naiTags','naiTagsSource','embeddedPrompt'])assert.deepEqual(state.saved[key],state.style[key]);
    assert.equal(state.saved.imageId,'original');assert.equal(state.saved.name,'renamed');assert.equal(state.replace,true);
});
test('actual edits invalidate NAI cache for eyes, signature and omissions without rewriting original template',()=>{
    for(const [key,value]of [['technique-eyes','tiny square lights'],['signature-shadowDesign','sharp angular wedges'],['styleAvoid','smooth glowing irises\nphotographic skin']]){
        const state=fixture();state.fields[key]=value;editor(state,deps)(false);
        assert.equal(state.saved.naiTags,undefined);assert.equal(state.saved.naiTagsSource,undefined);
        assert.deepEqual(state.saved.embeddedPrompt,state.style.embeddedPrompt);
    }
});
test('actual editor rejects oversized omissions rather than silently dropping instructions',()=>{
    const state=fixture();state.fields.styleAvoid=Array(9).fill('a').join('\n');
    assert.throws(()=>editor(state,deps)(true),/最多 8 行/);assert.equal(state.saved,undefined);
});
test('renaming a legacy partial style does not invalidate its existing short-tag cache',()=>{
    const state=fixture();for(const key of ['color','light','rendering','composition']){delete state.style[key];state.fields['style-'+key]='';}
    editor(state,deps)(true);
    assert.deepEqual(state.saved.naiTags,state.style.naiTags);assert.deepEqual(state.saved.naiTagsSource,state.style.naiTagsSource);
});
test('actual selection renderer fills detailed rules then clears them after removing a style',()=>{
    const state={style:fixture().style,fields:{}};const render=populated(state,deps);render();
    assert.equal(state.fields['technique-eyes'].value,'segmented iris highlights');
    assert.equal(state.fields['signature-shadowDesign'].value,'angular shadow shapes');
    assert.equal(state.fields.styleAvoid.value,'smooth glowing irises');
    state.style=null;render();
    for(const key of [...REFERENCE_TECHNIQUE_FIELDS.map(x=>'technique-'+x),...REFERENCE_SIGNATURE_FIELDS.map(x=>'signature-'+x),'styleAvoid'])assert.equal(state.fields[key].value,'',key);
    assert.equal(state.fields.styleReanalyze.disabled,true);
});
test('reference reanalysis is available outside metadata card and saves a separate style',()=>{
    const html=workshopPanel({});assert.match(html,/data-field="styleReanalyze"[^>]*>重新从原图提取/);
    assert.match(source,/action\('styleReanalyze',\(\)=>run\(visualStyleFromSaved\)\)/);
    const reanalyze=section('    async function visualStyleFromSaved(','    async function styleImage(');
    assert.match(reanalyze,/addStyle\([\s\S]*imageId:style\.imageId},false\)/);
    assert.doesNotMatch(reanalyze,/if \(!style\?\.embeddedPrompt/);
});
