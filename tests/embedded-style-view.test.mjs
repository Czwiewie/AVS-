import assert from 'node:assert/strict';
import test from 'node:test';
import {createEmbeddedStyleView} from '../src/embedded-style-view.js';
import {artistTemplateStatus,createArtistTemplate,setArtistTemplatePart} from '../src/artist-template.js';

// This DOM boundary rejects HTML insertion and retains the actual text and
// event handlers, so tests exercise the view rather than inspecting its source.
class Element {
    constructor(tag) {this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.value='';this.text='';}
    set innerHTML(_) {throw Error('HTML insertion is forbidden');}
    set textContent(value) {this.text=String(value);this.children=[];}
    get textContent() {return this.text+this.children.map(child=>child.textContent).join('');}
    append(...children) {this.children.push(...children);}
    replaceChildren(...children) {this.text='';this.children=[...children];}
}

function fixture(options={}) {
    const fields=Object.fromEntries(Object.entries({metadataCard:'details',metadataStatus:'p',metadataPositive:'textarea',
        metadataNegative:'textarea',metadataParams:'pre',metadataParts:'div'}).map(([name,tag])=>[name,new Element(tag)]));
    const created=[], errors=[];
    const document={createElement(tag){const element=new Element(tag);created.push(element);return element;}};
    const view=createEmbeddedStyleView({document,field:name=>fields[name],onClassify:()=>{},onError:error=>errors.push(error),...options});
    const selects=()=>fields.metadataParts.children.flatMap(row=>row.children.filter(child=>child.tagName==='SELECT'));
    const fragments=()=>fields.metadataParts.children.flatMap(row=>row.children.filter(child=>child.tagName==='PRE'));
    return {view,fields,created,errors,selects,fragments};
}

function style(positive='artist:atelier, 1girl',negative='bad hands',kinds=['fixed','scene'],negativeKinds=['fixed']) {
    return {id:'reference-a',metadataSource:'PNG Comment',embeddedPrompt:createArtistTemplate({positive,negative},{
        positive:kinds.map((kind,index)=>({index,kind})),negative:negativeKinds.map((kind,index)=>({index,kind}))
    })};
}

test('embedded source and parameters are displayed as inert original text, then cleared when absent',()=>{
    const {view,fields,created,fragments}=fixture();
    const source=style('<img src=x onerror=alert(1)>, 1girl','<svg onload=alert(2)>');
    source.metadataSource='<script>alert(3)</script>';
    source.metadataParameters={sampler:'<img src=x>',steps:28,seed:10};
    view.render(source);
    assert.equal(fields.metadataCard.hidden,false);
    assert.equal(fields.metadataPositive.value,source.embeddedPrompt.positive);
    assert.equal(fields.metadataNegative.value,source.embeddedPrompt.negative);
    assert.equal(fields.metadataPositive.readOnly,true);
    assert.equal(fields.metadataNegative.readOnly,true);
    assert.match(fields.metadataStatus.textContent,/^<script>alert\(3\)<\/script> · 已就绪/);
    assert.equal(fields.metadataParams.textContent,JSON.stringify(source.metadataParameters,null,2));
    assert.equal(fragments()[0].textContent,'<img src=x onerror=alert(1)>');
    assert(!created.some(element=>['SCRIPT','IMG','SVG'].includes(element.tagName)));
    view.render({id:'visual-only'});
    assert.equal(fields.metadataCard.hidden,true);
    assert.equal(fields.metadataPositive.value,'');
    assert.equal(fields.metadataNegative.value,'');
    assert.equal(fields.metadataParams.textContent,'');
    assert.equal(fields.metadataStatus.textContent,'');
    assert.equal(fields.metadataParts.children.length,0);
});

test('pending source remains readable without exposing stale classification controls',()=>{
    const {view,fields,selects}=fixture();
    const source=style();
    view.render(source);
    assert.equal(selects().length,3);
    const changed={...source,embeddedPrompt:{...source.embeddedPrompt,positive:'changed source'}};
    view.render(changed);
    assert.match(fields.metadataStatus.textContent,/PNG Comment · 待分析/);
    assert.equal(fields.metadataPositive.value,'changed source');
    assert.equal(selects().length,0);
    assert.equal(fields.metadataParams.hidden,true);
});

test('classifying a fragment passes the original style and index, then reflects the core result',async()=>{
    const calls=[];
    const {view,fields,selects}=fixture({onClassify:(source,field,index,kind)=>{
        calls.push([source,field,index,kind]);
        return {...source,embeddedPrompt:setArtistTemplatePart(source.embeddedPrompt,field,index,kind)};
    }});
    const source=style();
    view.render(source);
    const choice=selects()[1];
    choice.value='review';
    await choice.onchange();
    assert.deepEqual(calls,[[source,'positive',1,'review']]);
    assert.equal(selects()[1].value,'review');
    assert.match(fields.metadataStatus.textContent,/待检查/);
    assert.equal(fields.metadataCard.open,true);
    assert.equal(source.embeddedPrompt.template.decisions.positive[1].kind,'scene');
});

test('a weighted style group containing a scene slot stays under review when core rejects approval',async()=>{
    const {view,fields,errors,selects,fragments}=fixture({onClassify:(source,field,index,kind)=>
        ({...source,embeddedPrompt:setArtistTemplatePart(source.embeddedPrompt,field,index,kind)})});
    const source=style('1.2::artist:atelier, {{scene}}::, {fine lines}','',['fixed','fixed'],[]);
    assert.equal(artistTemplateStatus(source.embeddedPrompt),'review');
    view.render(source);
    const choice=selects()[0];
    assert.equal(choice.value,'review');
    assert.equal(fragments()[0].textContent,'1.2::artist:atelier, {{scene}}::');
    choice.value='fixed';
    await choice.onchange();
    assert.equal(choice.value,'review');
    assert.equal(errors.length,1);
    assert.match(errors[0].message,/同时包含画风文字和场景占位符/);
    assert.match(fields.metadataStatus.textContent,/待检查/);
    assert.equal(artistTemplateStatus(source.embeddedPrompt),'review');
});

test('busy state disables all classifiers and blocks programmatic changes',async()=>{
    let blocked=true,called=0;
    const {view,selects}=fixture({busy:()=>blocked,onClassify:()=>{called++;}});
    const source=style();
    view.render(source);
    assert(selects().every(select=>select.disabled && Object.hasOwn(select.dataset,'lock')));
    const choice=selects()[0];
    choice.value='scene';
    await choice.onchange();
    assert.equal(called,0);
    assert.equal(choice.value,'fixed');
    blocked=false;
    view.render(source);
    assert(selects().every(select=>!select.disabled));
});

test('async classification locks controls, restores failures, and cannot replace a newly selected style',async()=>{
    let resolve;
    const pending=new Promise(done=>{resolve=done;});
    const {view,fields,selects}=fixture({onClassify:()=>pending});
    const first=style();
    view.render(first);
    selects()[1].value='fixed';
    const updating=selects()[1].onchange();
    assert(selects().every(select=>select.disabled));
    const next={...style('artist:other','',['fixed'],[]),id:'reference-b'};
    view.render(next);
    resolve({...first,embeddedPrompt:setArtistTemplatePart(first.embeddedPrompt,'positive',1,'fixed')});
    await updating;
    assert.equal(fields.metadataPositive.value,'artist:other');
    assert.equal(selects().length,1);
    assert.equal(selects()[0].value,'fixed');

    let reject;
    const failed=fixture({onClassify:()=>new Promise((_resolve,rejection)=>{reject=rejection;})});
    failed.view.render(first);
    const choice=failed.selects()[1];
    choice.value='fixed';
    const failing=choice.onchange();
    const error=Error('save failed');
    reject(error);
    await failing;
    assert.equal(choice.value,'scene');
    assert.equal(choice.disabled,false);
    assert.deepEqual(failed.errors,[error]);
});
