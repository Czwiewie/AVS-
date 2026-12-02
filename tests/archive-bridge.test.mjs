import assert from 'node:assert/strict';
import test from 'node:test';
import {appearance,optionalLooks} from '../src/scene.js';
import {posterCharacter} from '../src/poster.js';
import {planScene} from '../src/api.js';

const characterId='yue-1';
const roster=[{character_id:characterId,name:'月婵',active:true}];
const source={index:10,latest:true,visualText:'月婵走入阁楼，白色裙摆随风轻摇。',speaker:'叙述者'};
const profile=()=>({character_id:characterId,name:'月婵',identity:{sex:'female'},status:{},
    visual59:{groups:{overview:{'肤色与肌肤质感':{fact:'暖象牙肤色',prose:'肌肤光滑，颊侧带浅桃色。'}},
        beauty:{'发色发质':{fact:'乌黑长发'}},
        body:{'肩颈与锁骨':{fact:'修长脖颈，锁骨清晰'},'背部手臂与手部':{prose:'手指细长，指节圆润。'}},
        clothing:{'上身外衣':{fact:'细密轻薄的白色丝绸'}}}},
    ng_items:[{slot:'耳饰',name:'成对月玉耳坠',wear_state:'partial',condition:'intact',
        design:{fact:'白玉雕月，细金链',prose:'玉片微透，细金链沿耳侧垂落。'},members:[
            {member_id:'left',label:'左耳',wear_state:'worn',condition:'intact',location:{label:'左耳垂'}},
            {member_id:'right',label:'右耳',wear_state:'not_worn',location:{label:'桌面'}}]}]});

function liveBridge(runtime={last_processed_message_id:8},options={}) {
    const calls=[];
    return {calls,async fullInspector(id) {
        calls.push(id || 'summary');
        return {runtime,characters:roster,selected:profile()};
    },async historyIndex(){return [];},...options};
}

test('latest reply without a node reads last-known V4.2.1 details and reports the read',async()=>{
    const bridge=liveBridge(), reports=[];
    const [person]=await optionalLooks(bridge,source,{},true,1000,undefined,state=>reports.push(state));
    assert.deepEqual(bridge.calls,['summary',characterId]);
    assert.equal(person.facts.beauty['发色发质'],'乌黑长发');
    assert.match(person.facts.body['肩颈与锁骨'],/锁骨/);
    assert.match(person.facts.body['背部手臂与手部'],/指节圆润/);
    assert.deepEqual(person.archiveSource,{kind:'last_known',messageId:8,timing:'before this reply'});
    assert.deepEqual(reports,[{status:'read',count:1}]);
});

test('nearest earlier snapshot is preferred and a passage never reads the reply end state',async()=>{
    const historyReads=[];
    const bridge=liveBridge({last_processed_message_id:15}, {
        async historyIndex(){return [{message_id:15,node_key:'future'},{message_id:10,node_key:'end'},
            {message_id:7,node_key:'prior'}];},
        async historyDetail(key) {
            historyReads.push(key);
            return {characters:[{...profile(),id:characterId,v59:profile().visual59}]};
        }
    });
    const [whole]=await optionalLooks(bridge,{...source,index:11});
    assert.deepEqual(whole.archiveSource,{kind:'snapshot',messageId:10,timing:'before this reply'});
    const [passage]=await optionalLooks(bridge,{...source,passage:{start:0,end:4},selectedText:'月婵走入阁楼'});
    assert.deepEqual(passage.archiveSource,{kind:'snapshot',messageId:7,timing:'before this reply'});
    assert.deepEqual(historyReads,['end','prior']);
    assert.deepEqual(bridge.calls,['summary','summary']);
});

test('old replies and unsafe or newer current archives never supply future clothes',async()=>{
    for (const [selected,runtime] of [
        [{...source,latest:false},{last_processed_message_id:8}],
        [source,{last_processed_message_id:11}],
        [source,{last_processed_message_id:8,rebuild_required:true}],
        [source,{last_processed_message_id:8,requires_sync:true}],
        [{...source,passage:{start:0,end:4},selectedText:'月婵走入阁楼'},{last_processed_message_id:10}]
    ]) {
        const bridge=liveBridge(runtime), reports=[];
        const [person]=await optionalLooks(bridge,selected,{},true,1000,undefined,value=>reports.push(value));
        assert.deepEqual(person.facts,{});
        assert.deepEqual(person.items,[]);
        assert.equal(person.archiveSource,undefined);
        assert.deepEqual(bridge.calls,['summary']);
        assert.deepEqual(reports,[{status:'empty',count:0}]);
    }
});

test('partial pairs retain their design and member states in scene and poster inputs',()=>{
    const view=profile(), detail=appearance(view);
    assert.match(detail.facts.overview['肤色与肌肤质感'],/浅桃色/);
    assert.match(detail.items[0].design,/玉片微透/);
    assert.equal(detail.items[0].wearState,'partial');
    assert.deepEqual(detail.items[0].members.map(row=>[row.label,row.wearState,row.location]),
        [['左耳','worn','左耳垂'],['右耳','not_worn','桌面']]);
    const poster=posterCharacter({characters:roster,selected:view},characterId);
    assert.equal(poster.worn[0].wearState,'partial');
    assert.deepEqual(poster.worn[0].members,detail.items[0].members);
});

test('archive detail has bounded group and item budgets and does not expose unworn design',()=>{
    const view=profile();
    for (const group of Object.values(view.visual59.groups)) {
        for (const rec of Object.values(group)) {rec.fact='事实'.repeat(2000);rec.prose='文学'.repeat(2000);}
    }
    view.ng_items=Array.from({length:32},(_,index)=>({slot:'耳饰',name:'饰品'+index,
        wear_state:index===31 ? 'not_worn' : 'worn',design:{fact:'设计'.repeat(2000),prose:'精描'.repeat(2000)}}));
    const reduced=appearance(view);
    assert.ok(Object.values(reduced.facts).flatMap(Object.values).reduce((sum,value)=>sum+value.length,0)<=11300);
    assert.ok(reduced.items.reduce((sum,item)=>sum+(item.design?.length || 0),0)<=9000);
    assert.equal(reduced.items.at(-1).design,undefined);
});

test('read outcomes distinguish disabled, unavailable, timeout and a failed bridge',async()=>{
    const checks=[];
    await optionalLooks(undefined,source,{},false,1,undefined,state=>checks.push(state));
    await optionalLooks(undefined,source,{},true,1,undefined,state=>checks.push(state));
    await optionalLooks({fullInspector:()=>new Promise(()=>{})},source,{},true,1,undefined,state=>checks.push(state));
    await optionalLooks({fullInspector:async()=>{throw Error('档案存储暂不可用');}},source,{},true,1,undefined,state=>checks.push(state));
    assert.deepEqual(checks.map(row=>row.status),['disabled','unavailable','timeout','error']);
    assert.match(checks[3].message,/档案存储暂不可用/);
    const result=await optionalLooks(liveBridge(),source,{},true,1000,undefined,()=>{throw Error('display failed');});
    assert.equal(result[0].facts.beauty['发色发质'],'乌黑长发');
});

test('archive appearance and member states actually reach the prompt model request',async()=>{
    const looks=await optionalLooks(liveBridge(),source);
    const originalFetch=globalThis.fetch;
    try {
        globalThis.fetch=async (_url,request)=>{
            const input=JSON.parse(JSON.parse(request.body).messages[1].content);
            assert.match(input.optionalAppearance[0].facts.body['肩颈与锁骨'],/锁骨/);
            assert.equal(input.optionalAppearance[0].items[0].members[1].wearState,'not_worn');
            assert.match(input.optionalAppearance[0].items[0].design,/白玉/);
            assert.deepEqual(input.optionalAppearance[0].archiveSource,
                {kind:'last_known',messageId:8,timing:'before this reply'});
            return Response.json({choices:[{message:{content:JSON.stringify({sourceQuote:source.visualText,
                base:'one woman enters a pavilion',characters:[{id:'p1',positive:'long black hair',outfit:'white silk robe'}]})}}]});
        };
        await planScene({imageProtocol:'openai',visionBase:'https://archive.test/v1',visionModel:'test'},'test-key',source,looks);
    } finally {globalThis.fetch=originalFetch;}
});
