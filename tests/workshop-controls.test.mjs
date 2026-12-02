import assert from 'node:assert/strict';
import test from 'node:test';
import {extractStyle,generate,planScene,rewriteScene} from '../src/api.js';
import {revisionFields} from '../src/revision.js';
import {requestPreview,taskPresetText} from '../src/task-presets.js';

const completion = value => Response.json({choices:[{message:{content:JSON.stringify(value)}}]});
const source={visualText:'她把茶递向窗边。'};
const scene={sourceQuote:source.visualText,base:'stone tearoom',shot:{framing:'medium shot',camera:'eye level',
    focus:'the cup',layout:'the woman at left',lighting:'amber key light'},characters:[{
    id:'p1',positive:'woman with dark blue hair',outfit:'embroidered silk dress',side:'left',depth:'foreground'
}],interactions:[{actor:'p1',action:'lifts a porcelain cup',object:'cup',holder:'p1'}],negative:'extra cups'};
const config={visionBase:'https://fixture.test/v1',visionModel:'fixture',imageProtocol:'openai'};

test('task presets are isolated and their effective requests can be previewed safely',async()=>{
    const original=globalThis.fetch, seen=[];
    const connection={...config,taskPresets:{illustration:'keep the tea visible',style:'describe reflected blue light'},
        onRequest:(kind,path,body)=>seen.push({kind,path,body:requestPreview(body,['hidden-test'])})};
    try {
        globalThis.fetch=async (_url,options)=>{
            const body=JSON.parse(options.body), system=body.messages[0].content;
            if (Array.isArray(body.messages[1].content) && body.messages[1].content.some(part=>part.type==='image_url')) {
                assert.match(system,/describe reflected blue light/);
                assert.doesNotMatch(system,/keep the tea visible/);
                return completion({line:'thin',color:'blue',light:'rim',rendering:'painted',composition:'sparse'});
            }
            assert.match(system,/keep the tea visible/);
            assert.doesNotMatch(system,/describe reflected blue light/);
            return completion(scene);
        };
        await planScene(connection,'hidden-test',source,[]);
        await extractStyle(connection,'hidden-test','data:image/png;base64,secret-image-data');
        assert.equal(seen.length,2);
        assert.equal(seen[0].path,'/chat/completions');
        assert.doesNotMatch(JSON.stringify(seen),/secret-image-data|hidden-test/);
        assert.equal(requestPreview({api_key:'k',plain:'contains hidden-test'},['hidden-test']).api_key,'[已隐藏]');
        assert.equal(taskPresetText({comic:''},'comic'),'');
        assert(taskPresetText({},'comic'));
    } finally {globalThis.fetch=original;}
});

test('rewrite only changes the selected fields even if the model tries to replace locks',async()=>{
    const original=globalThis.fetch;
    const fields=revisionFields(scene).filter(field=>field.group==='framing');
    try {
        globalThis.fetch=async (_url,options)=>{
            const input=JSON.parse(JSON.parse(options.body).messages[1].content);
            assert.deepEqual(input.editable.map(row=>row.path),['shot.framing','shot.camera']);
            return completion({changes:{'shot.framing':'long shot','characters.0.outfit':'black suit','characters.0.side':'right',
                'shot.lighting':'white light',base:'field','__proto__.danger':'ignored'}});
        };
        const revised=await rewriteScene(config,'fixture',scene,fields,'把镜头拉远');
        assert.deepEqual(revised,{...scene,shot:{...scene.shot,framing:'long shot'}});
        assert.equal(scene.shot.framing,'medium shot');
        assert.deepEqual(revisionFields({...scene,shot:undefined}),[]);
        assert(revisionFields({...scene,shot:undefined},true).some(field=>field.path==='characters.0.positive'));
    } finally {globalThis.fetch=original;}
});

test('ComfyUI recovery fetches the accepted job after download fails and never posts twice',async()=>{
    const original=globalThis.fetch, calls=[];
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
    const connection={imageProtocol:'comfy',imageBase:'http://localhost:8188'};
    const request={body:{prompt:{}},comfy:{workflow:{output:'5'}}};
    let recovery,viewFailures=3;
    try {
        globalThis.fetch=async (url,options)=>{
            const path=new URL(url).pathname;
            calls.push([options.method,path]);
            if (path==='/prompt') return Response.json({prompt_id:'accepted-id'});
            if (path==='/history/accepted-id') {
                return Response.json({'accepted-id':{status:{completed:true},outputs:{5:{images:[{filename:'poster.png',type:'output'}]}}}});
            }
            if (viewFailures>0) {viewFailures--;return new Response('',{status:503});}
            return new Response(png,{headers:{'Content-Type':'image/png'}});
        };
        await assert.rejects(generate(connection,'',request,undefined,()=>{}),error=>{
            recovery=error.comfyTask;
            return recovery==='accepted-id';
        });
        const blob=await generate(connection,'',request,undefined,()=>{},recovery);
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);
        assert.deepEqual(calls,[['POST','/prompt'],['GET','/history/accepted-id'],['GET','/view'],
            ['GET','/view'],['GET','/view'],['GET','/history/accepted-id'],['GET','/view']]);
    } finally {globalThis.fetch=original;}
});
