import assert from 'node:assert/strict';
import test from 'node:test';
import {artistTemplateInput,createArtistTemplate,artistTemplateStatus,compileArtistTemplate,setArtistTemplatePart} from '../src/artist-template.js';

const classified = (artist,positive,negative=[]) => createArtistTemplate(artist,{
    positive:positive.map((kind,index)=>({index,kind})),negative:negative.map((kind,index)=>({index,kind}))
});

test('source atoms preserve weighted groups, nested brackets and escaped delimiters exactly',()=>{
    const artist={positive:'1girl, 1.25::artist:atelier_(ink), {fine etched lines}::, [soft shading], artist:name\\,suffix, 0.7::[drawn texture]::',negative:''};
    const input=artistTemplateInput(artist);
    assert.deepEqual(input.positive.map(row=>row.text),[
        '1girl',' 1.25::artist:atelier_(ink), {fine etched lines}::',' [soft shading]',
        ' artist:name\\,suffix',' 0.7::[drawn texture]::'
    ]);
    assert.deepEqual(input.positive.map(row=>row.index),[0,1,2,3,4]);
    assert.deepEqual(input.negative,[]);
});

test('prose sentence ends and CJK separators split while numeric decimals stay inside atoms',()=>{
    const input=artistTemplateInput({positive:'Soft painted shading. One woman in a room；muted colors\nfine lines，scale 1.25',negative:''});
    assert.deepEqual(input.positive.map(row=>row.text),[
        'Soft painted shading',' One woman in a room','muted colors','fine lines','scale 1.25'
    ]);
});

test('closing weighted tags can end in years and nested weights open only at token boundaries',()=>{
    for (const text of ['1.2::year 2025::','0.8::artist:foo_2024::','1.2::2025::',
        '1.2::artist:one, 0.8::fine ink lines::, year 2025::']) {
        const artist={positive:text+', artist:name',negative:''};
        assert.deepEqual(artistTemplateInput(artist).positive.map(row=>row.text),[text,' artist:name']);
        assert.equal(compileArtistTemplate(classified(artist,['fixed','fixed'])).positive,
            text+', artist:name, {{scene}}');
    }
    assert.throws(()=>artistTemplateInput({positive:'artist:one 1.2::fine lines::',negative:''}),/语法不完整/);
});

test('incomplete or crossed prompt syntax is rejected instead of silently repaired',()=>{
    for (const positive of ['{artist:one','[artist:one)', '1.2::artist:one', 'artist:one::','artist:one\\','1.2::{artist:one::}']) {
        assert.throws(()=>artistTemplateInput({positive,negative:''}),/画师串语法不完整/,positive);
    }
    assert.throws(()=>artistTemplateInput({positive:'artist:one',negative:'[old room'}),/负面画师串语法不完整/);
});

test('classification must cover every atom once and only use the documented schema',()=>{
    const artist={positive:'artist:one, bedroom',negative:'bad hands'};
    const good={positive:[{index:0,kind:'fixed'},{index:1,kind:'scene'}],negative:[{index:0,kind:'fixed'}]};
    for (const decisions of [
        {...good,positive:[]},
        {...good,positive:[{index:0,kind:'fixed'},{index:0,kind:'scene'}]},
        {...good,positive:[{index:0,kind:'fixed'},{index:2,kind:'scene'}]},
        {...good,positive:[{index:0,kind:'fixed'},{index:1,kind:'unknown'}]},
        {...good,positive:[{index:0,kind:'fixed',text:'rewritten artist'},{index:1,kind:'scene'}]},
        {positive:good.positive},
        {...good,explanation:'extra'},
        {...good,negative:'bad hands'}
    ]) assert.throws(()=>createArtistTemplate(artist,decisions),/画师串/);
    const reversed=createArtistTemplate(artist,{positive:[...good.positive].reverse(),negative:good.negative});
    assert.equal(artistTemplateStatus(reversed),'ready');
    assert.equal(artist.template,undefined);
});

test('old scene atoms leave one dynamic slot and original fixed style bytes survive',()=>{
    const artist={name:'Full prompt',positive:'1girl, silver hair, blue dress, bedroom, smile, 1.2::artist:example::, soft painterly shading',
        negative:'worst quality, bedroom, red hair, malformed hands'};
    const prepared=classified(artist,['scene','scene','scene','scene','scene','fixed','fixed'],['fixed','scene','scene','fixed']);
    assert.equal(artistTemplateStatus(prepared),'ready');
    assert.deepEqual(compileArtistTemplate(prepared),{
        positive:'{{scene}}, 1.2::artist:example::, soft painterly shading',
        negative:'worst quality, {{negative}}, malformed hands'
    });
    assert.equal(prepared.positive,artist.positive);
    assert.equal(prepared.negative,artist.negative);
    assert.deepEqual(prepared.template.source,{positive:artist.positive,negative:artist.negative});
});

test('a scene-only weighted group is removed whole without weighting the replacement scene',()=>{
    const prepared=classified({positive:'1.8::1girl, blue dress, bedroom::, {artist:one}',negative:'0.7::outdoors, red coat::'},
        ['scene','fixed'],['scene']);
    assert.deepEqual(compileArtistTemplate(prepared),{positive:'{{scene}}, {artist:one}',negative:'{{negative}}'});
});

test('pure artist strings append one slot without changing style groups or duplicating separators',()=>{
    const prepared=classified({positive:' 1.2::artist:one, artist:two::, {etched ink},,, ',negative:''},['fixed','fixed']);
    assert.deepEqual(compileArtistTemplate(prepared),{
        positive:' 1.2::artist:one, artist:two::, {etched ink}, {{scene}}',negative:'{{negative}}'
    });
    const gaps=classified({positive:'artist:one\n\nsoft shading',negative:''},['fixed','fixed']);
    assert.equal(compileArtistTemplate(gaps).positive,'artist:one\n\nsoft shading, {{scene}}');
});

test('existing scene slots are normalized once and cannot accidentally be frozen as style',()=>{
    const prepared=classified({positive:'artist:one, {{scene}}, 1.2::{{scene}}::, {{scene}}',negative:'{{negative}}, bad hands, {{negative}}'},
        ['fixed','fixed','fixed','fixed'],['fixed','fixed','fixed']);
    assert.deepEqual(compileArtistTemplate(prepared),{positive:'artist:one, {{scene}}',negative:'{{negative}}, bad hands'});
    const mixed=classified({positive:'artist:one {{scene}}',negative:''},['fixed']);
    assert.equal(artistTemplateStatus(mixed),'review');
    assert.throws(()=>compileArtistTemplate(mixed),/待审核/);
    for (const kind of ['fixed','scene']) assert.throws(()=>setArtistTemplatePart(mixed,'positive',0,kind),/拆开原文.*原串使用/);
    assert.equal(artistTemplateStatus(setArtistTemplatePart(mixed,'positive',0,'review')),'review');
});

test('mixed or uncertain atoms block automatic use and review updates never mutate the source',()=>{
    const artist={positive:'1.2::artist:one, 1girl::, soft shading',negative:''};
    const prepared=classified(artist,['review','fixed']);
    assert.equal(artistTemplateStatus(prepared),'review');
    assert.throws(()=>compileArtistTemplate(prepared),/待审核/);
    const reviewed=setArtistTemplatePart(prepared,'positive',0,'scene');
    assert.equal(artistTemplateStatus(reviewed),'ready');
    assert.equal(compileArtistTemplate(reviewed).positive,'{{scene}}, soft shading');
    assert.equal(artistTemplateStatus(prepared),'review');
    assert.equal(reviewed.positive,artist.positive);
    assert.throws(()=>setArtistTemplatePart(prepared,'positive',99,'fixed'),/不存在/);
    assert.throws(()=>setArtistTemplatePart(prepared,'missing',0,'fixed'),/无效/);
    const noStyle=classified({positive:'1girl, bedroom',negative:''},['scene','scene']);
    assert.equal(artistTemplateStatus(noStyle),'review');
});

test('cache requires matching source and version, while explicit raw mode remains verbatim',()=>{
    const ready=classified({positive:'artist:one, bedroom',negative:'bad hands'},['fixed','scene'],['fixed']);
    assert.equal(artistTemplateStatus(JSON.parse(JSON.stringify(ready))),'ready');
    for (const changed of [
        {...ready,positive:ready.positive+' '},
        {...ready,negative:'other negative'},
        {...ready,template:{...ready.template,version:2}},
        {...ready,template:{...ready.template,decisions:{positive:[],negative:[]}}}
    ]) {
        assert.equal(artistTemplateStatus(changed),'pending');
        assert.throws(()=>compileArtistTemplate(changed),/分析/);
        assert.throws(()=>setArtistTemplatePart(changed,'positive',0,'fixed'),/分析|分类|覆盖/);
    }
    assert.equal(artistTemplateStatus({positive:'artist:one'}),'pending');
    assert.equal(artistTemplateStatus({positive:'{unfinished'}),'pending');
    assert.throws(()=>compileArtistTemplate({positive:'{unfinished'}),/语法不完整/);
    const raw={mode:'raw',positive:'artist:one, 1girl, {unfinished',negative:'old room'};
    assert.equal(artistTemplateStatus(raw),'raw');
    assert.deepEqual(compileArtistTemplate(raw),{positive:raw.positive,negative:raw.negative});
});
