import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {generate, makeImageRequest, supportsStyleImage} from '../src/api.js';

// Exercise actual HTTP serialization; the local responder returns a fixed PNG,
// never calls a paid model and cannot establish stylistic quality or attention.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const fingerprint=data=>createHash('sha256').update(data).digest('hex');
const attachment=label=>{
    const bytes=Buffer.concat([png,Buffer.from(label)]);
    return {bytes,image:{type:'image/png',data:bytes.toString('base64'),blob:new Blob([bytes],{type:'image/png'})}};
};
const styleInput=attachment('uploaded original style bytes');
const identities=[1,2,3].map(subject=>({...attachment('identity '+subject),subject}));
const references=identities.map(({image,subject})=>({image,subject}));
const style={name:'uploaded style',reference:true,line:'tapered ink contours',color:'restrained blue palette'};
const plan={base:'two adult women at a moonlit window',characters:[{positive:'adult woman, black hair'},{positive:'adult woman, red hair'}]};

async function fixture(t,{reject=false}={}) {
    const requests=[];
    const server=createServer(async(req,res)=>{
        try {
            const chunks=[];for await(const chunk of req)chunks.push(chunk);
            const bytes=Buffer.concat(chunks),contentType=req.headers['content-type'];
            let body;
            if(contentType?.startsWith('multipart/form-data')){
                const data=await new Request('http://localhost'+req.url,{method:'POST',headers:{'Content-Type':contentType},body:bytes}).formData();
                const images=[];
                for(const file of data.getAll('image[]'))images.push({name:file.name,type:file.type,hash:fingerprint(Buffer.from(await file.arrayBuffer()))});
                body={model:data.get('model'),prompt:data.get('prompt'),images,fields:[...data.keys()]};
            } else body=JSON.parse(bytes.toString());
            requests.push({url:req.url,headers:req.headers,body});
            res.writeHead(reject?400:200,{'Content-Type':'application/json'});
            res.end(JSON.stringify(reject?{error:{message:'fixture edit refusal'}}:{data:[{b64_json:png.toString('base64')}]}));
        } catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:error.message}}));}
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    return {requests,base:'http://127.0.0.1:'+server.address().port+'/v1'};
}

test('GPT Image 2.5 and 2.6 really serialize the saved original bytes as multipart files on the edit endpoint',async t=>{
    const local=await fixture(t);
    for(const imageModel of ['gpt-image-2','gpt-image-2.5-sunburst','gpt-image-2.6-flare','chatgpt-image-latest']){
        const config={imageProtocol:'openai',imageModel,imageBase:local.base,otherReply:'b64_json'};
        assert.equal(supportsStyleImage(config),true);
        const request=makeImageRequest(config,plan,style,{seed:8},references,{image:styleInput.image});
        const result=await generate(config,'LOCAL-TEST-ONLY',request,AbortSignal.timeout(2000),()=>{});
        assert.equal(result.type,'image/png');
        const wire=local.requests.at(-1);
        assert.equal(wire.url,'/v1/images/edits');assert.match(wire.headers['content-type'],/^multipart\/form-data; boundary=/);
        assert.equal(wire.headers.authorization,'Bearer LOCAL-TEST-ONLY');assert.equal(wire.headers.cookie,undefined);
        assert.equal(wire.body.model,imageModel);
        assert.deepEqual(wire.body.images.map(x=>x.hash),[...identities.map(x=>fingerprint(x.bytes)),fingerprint(styleInput.bytes)]);
        assert.deepEqual(wire.body.images.map(x=>x.name),['character.png','character.png','character.png','style.png']);
        assert.equal(wire.body.fields.includes('response_format'),false);
        assert.equal(wire.body.fields.includes('input_fidelity'),false,'2+ always use native high input fidelity; do not send an unsupported knob');
        assert.match(wire.body.prompt,/image 4 supplies illustration technique only/);
    }
    assert.equal(local.requests.length,4);
});

test('Grok single-image edit sends the original pixels in JSON, not multipart or a local blob URL',async t=>{
    const local=await fixture(t),config={imageProtocol:'grok',imageModel:'grok-imagine-image-2.0',imageBase:local.base};
    const request=makeImageRequest(config,plan,style,{seed:8},[],{image:styleInput.image});
    await generate(config,'LOCAL-TEST-ONLY',request,AbortSignal.timeout(2000),()=>{});
    assert.equal(local.requests.length,1);
    const wire=local.requests[0];assert.equal(wire.url,'/v1/images/edits');assert.equal(wire.headers['content-type'],'application/json');
    assert.equal(wire.body.image.type,'image_url');assert.equal(wire.body.images,undefined);
    assert.equal(fingerprint(Buffer.from(wire.body.image.url.split(',')[1],'base64')),fingerprint(styleInput.bytes));
    assert.match(wire.body.prompt,/style image is the visual authority/);assert.doesNotMatch(wire.body.prompt,/Retain facial identity/);
});

test('Grok multi-image edit preserves identity and style byte order and their prompt mapping across HTTP',async t=>{
    const local=await fixture(t),config={imageProtocol:'grok',imageModel:'grok-imagine-image-2.0',imageBase:local.base};
    const request=makeImageRequest(config,plan,style,{seed:8},references,{image:styleInput.image});
    await generate(config,'LOCAL-TEST-ONLY',request,AbortSignal.timeout(2000),()=>{});
    const wire=local.requests[0];assert.equal(wire.url,'/v1/images/edits');assert.equal(wire.body.image,undefined);
    assert.deepEqual(wire.body.images.map(x=>fingerprint(Buffer.from(x.url.split(',')[1],'base64'))),
        [...identities.map(x=>fingerprint(x.bytes)),fingerprint(styleInput.bytes)]);
    assert.match(wire.body.prompt,/image 1 depicts subject 1; image 2 depicts subject 2; image 3 depicts subject 3; image 4 supplies illustration technique only/);
    assert.match(wire.body.prompt,/Do not copy its people, costume, props or poster layout/);
});

test('image-edit failures never silently retry as text generation or submit the paid job twice',async t=>{
    for(const protocol of ['openai','grok']){
        const local=await fixture(t,{reject:true});
        const config={imageProtocol:protocol,imageModel:protocol==='grok'?'grok-imagine-image-2.0':'gpt-image-2.6-sunburst',imageBase:local.base};
        const request=makeImageRequest(config,plan,style,{seed:8},[],{image:styleInput.image});
        await assert.rejects(generate(config,'LOCAL-TEST-ONLY',request,AbortSignal.timeout(2000),()=>{}),/HTTP 400.*fixture edit refusal/);
        assert.equal(local.requests.length,1);assert.equal(local.requests[0].url,'/v1/images/edits');
    }
});

test('unverified aliases do not acquire image-input capability just because a model name sounds visual',()=>{
    for(const imageModel of ['deployment-visual-v3','[官]GPT-image-latest','grok-imagine-custom']){
        assert.equal(supportsStyleImage({imageProtocol:'openai',imageModel}),false);
    }
});

test('explicit compatible alias transports deliver the same original bytes through edits and Qwen JSON over real HTTP',async t=>{
    for(const [openaiReferenceMode,imageModel]of [['edits','custom-image-deployment'],['qwen-json','qwen-image-3.0-pro']]){
        const local=await fixture(t),config={imageProtocol:'openai',imageModel,imageBase:local.base,openaiReferenceMode};
        const people=openaiReferenceMode==='qwen-json'?references.slice(0,2):references;
        const request=makeImageRequest(config,plan,style,{seed:8},people,{image:styleInput.image});
        const result=await generate(config,'LOCAL-TEST-ONLY',request,AbortSignal.timeout(2000),()=>{});
        assert.equal(result.type,'image/png');assert.equal(local.requests.length,1);
        const wire=local.requests[0];
        const hashes=openaiReferenceMode==='edits'?wire.body.images.map(x=>x.hash):wire.body.image.map(uri=>fingerprint(Buffer.from(uri.split(',')[1],'base64')));
        assert.deepEqual(hashes,[...identities.slice(0,people.length).map(x=>fingerprint(x.bytes)),fingerprint(styleInput.bytes)]);
        assert.equal(wire.url,openaiReferenceMode==='edits'?'/v1/images/edits':'/v1/images/generations');
        if(openaiReferenceMode==='qwen-json'){
            assert.equal(wire.headers['content-type'],'application/json');assert.equal(wire.body.prompt_extend,false);
            assert.equal(request.referenceUsage.method,'qwen-compatible-json');
        }else assert.match(wire.headers['content-type'],/^multipart\/form-data; boundary=/);
        assert.equal(request.styleImage,true);assert.match(wire.body.prompt,/supplies illustration technique only/);
    }
});
