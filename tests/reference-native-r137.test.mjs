import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {makeImageRequest,generate,supportsStyleImage,identityImageLimit} from '../src/api.js';
import {NATIVE_IMAGE_PROVIDERS,nativeImageReferenceCapacity,nativeImageOptions,nativeImageBody,
    geminiImageTransport,geminiImagePath,geminiReferenceBody,geminiFinalImage} from '../src/image-providers.js';
import {qwenBody} from '../src/qwen-provider.js';
import {seedreamBody} from '../src/seedream-provider.js';
import {minimaxBody,minimaxImagePath} from '../src/minimax-provider.js';

// Fixed image responses verify request transport, not inference or style fidelity.
const png64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=';
const png=Buffer.from(png64,'base64');
const crc32=bytes=>{
    let crc=0xffffffff;
    for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    return (crc^0xffffffff)>>>0;
};
function pixels(label){
    // A valid ancillary chunk makes each otherwise identical test PNG distinct.
    // This catches reusing the character bytes in place of the style image.
    const data=Buffer.from('fixture\0'+label),type=Buffer.from('tEXt'),length=Buffer.alloc(4),crc=Buffer.alloc(4);
    length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([type,data])));
    const bytes=Buffer.concat([png.subarray(0,-12),length,type,data,crc,png.subarray(-12)]);
    return {type:'image/png',data:bytes.toString('base64'),blob:new Blob([bytes],{type:'image/png'})};
}
const identities=[1,2].map(subject=>({subject,image:pixels('subject-'+subject)}));
const reference={image:pixels('style-pixels-only')};
const style={name:'original reference',reference:true,imageId:'native-style-fixture',line:'delicate cobalt line hierarchy'};
const plan={base:'two women in a quiet room',characters:[
    {positive:'adult woman with long black hair',outfit:'white silk robe'},
    {positive:'adult woman with chestnut hair',outfit:'blue silk robe'}
]};
const expected=[...identities.map(x=>x.image),reference.image];
const routes=[
    {imageProtocol:'gemini',imageModel:'gemini-nano-banana-2.1',path:'/interactions'},
    {imageProtocol:'qwen',imageModel:'qwen-image-3.0-pro',path:'/api/v1/services/aigc/multimodal-generation/generation'},
    {imageProtocol:'seedream',imageModel:'dola-seedream-5-5-261028',path:'/images/generations'},
    {imageProtocol:'minimax',imageModel:'MiniMax-H3-Image',path:'/images/edits'}
];
async function serverFor(t,handle){
    const errors=[];
    const server=createServer((req,res)=>Promise.resolve(handle(req,res)).catch(error=>{
        errors.push(error);res.writeHead(500,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'fixture assertion failed'}}));
    }));
    server.listen(0,'127.0.0.1');await once(server,'listening');
    t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
    return {base:'http://127.0.0.1:'+server.address().port,errors};
}
function imageList(protocol,body){
    if(protocol==='gemini')return body.input.filter(x=>x.type==='image').map(x=>'data:'+x.mime_type+';base64,'+x.data);
    if(protocol==='qwen')return body.input.messages[0].content.filter(x=>x.image).map(x=>x.image);
    if(protocol==='seedream')return Array.isArray(body.image)?body.image:[body.image];
    return body.images.map(x=>x.image_url);
}
for(const route of routes)test('native original pixels survive real HTTP transport: '+route.imageProtocol,async t=>{
    let calls=0;
    const fixture=await serverFor(t,async(req,res)=>{
        calls++;assert.equal(req.method,'POST');assert.equal(req.url,route.imageProtocol==='minimax'?'/v1'+route.path:route.path);
        assert.equal(req.headers['content-type'],'application/json');
        assert.equal(req.headers.cookie,undefined);
        if(route.imageProtocol==='gemini'){
            assert.equal(req.headers['x-goog-api-key'],'wire-fixture');assert.equal(req.headers.authorization,undefined);
        }else assert.equal(req.headers.authorization,'Bearer wire-fixture');
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        const body=JSON.parse(Buffer.concat(chunks).toString());
        const transmitted=imageList(route.imageProtocol,body);
        assert.deepEqual(transmitted,expected.map(x=>'data:'+x.type+';base64,'+x.data));
        for(let i=0;i<transmitted.length;i++)assert.deepEqual(Buffer.from(transmitted[i].split(',')[1],'base64'),Buffer.from(await expected[i].blob.arrayBuffer()));
        assert.equal(new Set(transmitted).size,3,'style pixels remain distinct from both identity images');
        const prompt=route.imageProtocol==='gemini'?body.input.find(x=>x.type==='text').text:
            route.imageProtocol==='qwen'?body.input.messages[0].content.find(x=>x.text).text:body.prompt;
        assert.match(prompt,/image 1 depicts subject 1; image 2 depicts subject 2; image 3 supplies illustration technique only/);
        assert.match(prompt,/Do not copy its people, costume, props or poster layout/);
        assert.doesNotMatch(prompt,/azur lane/i);
        assert.equal(body.parameters?.director_reference_images,undefined);
        if(route.imageProtocol==='gemini')assert.equal(body.input.at(-1).text,'The preceding image is only a style reference.');
        if(route.imageProtocol==='qwen')assert.equal(body.parameters.prompt_extend,false);
        if(route.imageProtocol==='minimax')assert.equal(body.disable_prompt_enhanced,undefined,'image-edit enhancement cannot be falsely disabled');
        const output=route.imageProtocol==='gemini'?{status:'completed',steps:[{type:'model_output',content:[{type:'image',data:png64}]}]}:
            route.imageProtocol==='qwen'?{output:{choices:[{message:{content:[{image:'data:image/png;base64,'+png64}]}}]}}:
            {data:[{b64_json:png64}]};
        res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(output));
    });
    const protocol=route.imageProtocol,connection={...route,imageProvider:'other',imageBase:fixture.base,
        [protocol+'Aspect']:'2:3',[protocol+'Resolution']:'2K'};
    const request=makeImageRequest(connection,plan,style,{seed:18},identities,reference);
    assert.equal(request.styleImage,true);
    const blob=await generate(connection,'wire-fixture',request,new AbortController().signal,()=>{});
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);
    assert.equal(calls,1);assert.deepEqual(fixture.errors,[]);
});

test('every advertised native reference model keeps the style pixels within its conservative image budget',()=>{
    for(const protocol of ['gemini','qwen','seedream','minimax']){
        for(const imageModel of Object.keys(NATIVE_IMAGE_PROVIDERS[protocol].models)){
            const connection={imageProtocol:protocol,imageModel,imageProvider:'other'};
            if(protocol==='minimax' && imageModel.startsWith('image-01')){
                assert.equal(supportsStyleImage(connection),false,'legacy MiniMax supports a face reference, not style-reference images');
                continue;
            }
            assert.equal(supportsStyleImage(connection),true,protocol+'/'+imageModel);
            const options=nativeImageOptions(protocol,imageModel);
            connection[protocol+'Resolution']=options.resolutions.includes('2K')?'2K':options.resolutions[0];
            const request=makeImageRequest(connection,plan,style,{seed:18},identities,reference);
            assert.equal(request.styleImage,true);
            const images=imageList(protocol,request.body);
            assert.equal(images.at(-1),'data:image/png;base64,'+reference.image.data);
            assert.equal(images.length,Math.min(identities.length,identityImageLimit(connection,plan.characters.length,true))+1);
            assert(images.length<=nativeImageReferenceCapacity(protocol,imageModel));
        }
    }
});

test('native protocols reject unsupported or over-capacity image arrays instead of submitting invalid references',()=>{
    const image=reference.image;
    assert.throws(()=>qwenBody({imageModel:'qwen-image-3.0-pro'},'scene',Array(4).fill(image)),/参考图数量/);
    assert.throws(()=>qwenBody({imageModel:'qwen-image-3.0-2026-12-01'},'scene',[image]),/未核实/);
    assert.throws(()=>seedreamBody({imageModel:'ep-custom'},'scene',[image]),/尚未确认/);
    assert.throws(()=>minimaxBody({imageModel:'MiniMax-H3-Image'},'scene',Array(5).fill(image)),/最多发送四张/);
    assert.equal(minimaxImagePath('MiniMax-H3-Image',true),'/images/edits');
    assert.equal(minimaxImagePath('MiniMax-H3-Image-Highspeed',true),'/images/edits');
});

test('Gemini chooses one explicit transport and validates the known model rather than retrying another API',()=>{
    const model='gemini-nano-banana-2.1';
    assert.equal(geminiImageTransport({imageModel:model}),'interactions');
    assert.equal(geminiImagePath({imageModel:model}),'/interactions');
    assert.equal(geminiImageTransport({imageModel:model,geminiTransport:'generateContent'}),'generateContent');
    assert.equal(geminiImageTransport({imageModel:model,imageBase:'https://relay.test/v1beta/models/'+model+':generateContent'}),'generateContent');
    assert.equal(geminiImageTransport({imageModel:model,geminiBase:'https://relay.test/v1beta/models/'+model+':generateContent/'}),'generateContent');
    assert.equal(geminiImagePath({imageModel:model,geminiTransport:'generateContent'}),'/models/'+model+':generateContent');
    assert.throws(()=>geminiImagePath({imageModel:'unknown-imagery',geminiTransport:'generateContent'}),/支持的模型/);
    assert.throws(()=>geminiImageTransport({geminiTransport:'automatic-retry'}),/请选择/);
});

test('Gemini generateContent uses independent native fields and preserves all original PNG bytes',()=>{
    const connection={imageModel:'gemini-nano-banana-2.1',geminiTransport:'generateContent',geminiAspect:'3:4',geminiResolution:'2K'};
    const body=nativeImageBody('gemini',connection,'scene in a new layout');
    assert.deepEqual(body.generationConfig,{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:'3:4',imageSize:'2K'}});
    assert.equal(body.model,undefined);assert.equal(body.input,undefined);assert.equal(body.response_format,undefined);assert.equal(body.store,undefined);
    const request=geminiReferenceBody(connection,body,'scene in a new layout',[...identities,{...reference,style:true}]);
    const parts=request.contents[0].parts;
    assert.equal(request.contents[0].role,'user');
    assert.deepEqual(parts.filter(x=>x.inlineData).map(x=>x.inlineData),expected.map(image=>({mimeType:image.type,data:image.data})));
    assert.equal(parts.at(-1).text,'The preceding image is only a style reference.');
    assert.equal(request.input,undefined);
    const legacy=nativeImageBody('gemini',{...connection,imageModel:'gemini-2.5-flash-image',geminiResolution:'1K'},'scene');
    assert.equal(legacy.generationConfig.imageConfig.imageSize,undefined,'legacy image model must not receive an unsupported output-size field');
});

test('Gemini reference serialization preserves original JPEG and WebP rather than transcoding them',()=>{
    // Valid 2×2 RGB fixtures generated once, kept fixed for byte comparison.
    const originals=[
        {type:'image/jpeg',data:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwClRRRXrnmn/9k='},
        {type:'image/webp',data:'UklGRjQAAABXRUJQVlA4ICgAAACwAQCdASoCAAIAAUAmJZACdLoABDAAAP7lCv/O1sMQVL/Qo2US+YAA'}
    ];
    for(const geminiTransport of ['interactions','generateContent'])for(const image of originals){
        const connection={imageModel:'gemini-nano-banana-2.1',geminiTransport};
        const body=geminiReferenceBody(connection,nativeImageBody('gemini',connection,'scene'),'scene',[{image,style:true}]);
        const sent=geminiTransport==='generateContent'?body.contents[0].parts.find(x=>x.inlineData).inlineData:
            body.input.find(x=>x.type==='image');
        assert.equal(sent.mimeType ?? sent.mime_type,image.type);assert.equal(sent.data,image.data);
        assert.deepEqual(Buffer.from(sent.data,'base64'),Buffer.from(image.data,'base64'));
    }
});

test('Gemini generateContent decodes only final non-thought image content',()=>{
    const thought=reference.image.data,final=png64;
    const payload={candidates:[{finishReason:'STOP',content:{parts:[
        {thought:true,inlineData:{mimeType:'image/png',data:thought}},
        {text:'The final image follows.'},
        {inlineData:{mimeType:'image/png',data:final}}
    ]}}]};
    assert.equal(geminiFinalImage(payload),final);
    assert.equal(geminiFinalImage({candidates:[{finishReason:'STOP',content:{parts:[{thought:true,inlineData:{mimeType:'image/png',data:thought}}]}}]}),null);
    assert.equal(geminiFinalImage({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{inlineData:{mimeType:'image/png',data:final}}]}}]}),null);
    assert.equal(geminiFinalImage({candidates:[{finishReason:'STOP',content:{parts:[{inline_data:{mime_type:'image/webp',data:final}}]}}]}),final);
    assert.equal(geminiFinalImage({candidates:[{content:{parts:[{inlineData:{mimeType:'text/plain',data:final}}]}}]}),null);
    assert.equal(geminiFinalImage({status:'in_progress',candidates:payload.candidates}),null);
});

test('Gemini generateContent sends original pixels through HTTP and reads the final candidate image',async t=>{
    const connection={imageProtocol:'gemini',imageProvider:'other',imageModel:'gemini-nano-banana-2.1',
        geminiTransport:'generateContent',geminiAspect:'2:3',geminiResolution:'2K'};
    let calls=0;
    const fixture=await serverFor(t,async(req,res)=>{
        calls++;assert.equal(req.url,'/models/gemini-nano-banana-2.1:generateContent');
        assert.equal(req.headers['x-goog-api-key'],'wire-fixture');assert.equal(req.headers.authorization,undefined);
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        const body=JSON.parse(Buffer.concat(chunks).toString());
        assert.equal(body.model,undefined);assert.equal(body.input,undefined);assert.equal(body.response_format,undefined);
        assert.deepEqual(body.contents[0].parts.filter(x=>x.inlineData).map(x=>x.inlineData.data),expected.map(x=>x.data));
        assert.deepEqual(body.generationConfig.imageConfig,{aspectRatio:'2:3',imageSize:'2K'});
        res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[
            {thought:true,inlineData:{mimeType:'image/png',data:reference.image.data}},
            {inlineData:{mimeType:'image/png',data:png64}}
        ]}}]}));
    });
    connection.imageBase=fixture.base;
    const request=makeImageRequest(connection,plan,style,{seed:18},identities,reference);
    assert.equal(request.path,geminiImagePath(connection));assert.equal(request.styleImage,true);
    assert.equal(request.model,connection.imageModel);
    const blob=await generate(connection,'wire-fixture',request,new AbortController().signal,()=>{});
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);assert.equal(calls,1);assert.deepEqual(fixture.errors,[]);
});

test('a full Gemini generateContent URL preserves its transport and follows the selected model without duplicated paths',async t=>{
    let calls=0;
    const fixture=await serverFor(t,async(req,res)=>{
        calls++;assert.equal(req.url,'/v1beta/models/gemini-nano-banana-2.1:generateContent');
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        const body=JSON.parse(Buffer.concat(chunks).toString());
        assert.equal(body.input,undefined);assert.equal(body.model,undefined);
        assert.equal(body.contents[0].parts.filter(x=>x.inlineData).at(-1).inlineData.data,reference.image.data);
        res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{inlineData:{mimeType:'image/png',data:png64}}]}}]}));
    });
    const connection={imageProtocol:'gemini',imageProvider:'other',imageModel:'gemini-nano-banana-2.1',
        imageBase:fixture.base+'/v1beta/models/gemini-3-pro-image:generateContent'};
    assert.equal(geminiImageTransport(connection),'generateContent');
    const request=makeImageRequest(connection,plan,style,{seed:18},[],reference);
    const blob=await generate(connection,'wire-fixture',request,new AbortController().signal,()=>{});
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);assert.equal(calls,1);assert.deepEqual(fixture.errors,[]);
    const pure=makeImageRequest(connection,plan,null,{seed:18});
    assert.equal(pure.path,'/models/gemini-nano-banana-2.1:generateContent');
    assert.equal(pure.model,connection.imageModel);assert.equal(pure.body.input,undefined);
    assert.equal(pure.body.contents[0].parts[0].text,pure.prompt);
});
