import assert from 'node:assert/strict';
import test from 'node:test';
import {openaiReferenceMode,openaiReferenceCapacity,buildOpenAIReferenceRequest,isKnownGptImageModel} from '../src/openai-reference.js';

const MIB=1024*1024;
const image=text=>({type:'image/png',blob:new Blob([text],{type:'image/png'}),data:Buffer.from(text).toString('base64')});
const body={model:'gpt-image-2.6-sunburst',prompt:'two women in a garden, use only the art technique from the last image',n:1,size:'auto'};
const original=image('the original uploaded PNG bytes'),identity=image('identity PNG bytes');
const build=(value=body,inputs=[{image:original,style:true}],mode='edits')=>buildOpenAIReferenceRequest(value,inputs,mode);

test('OpenAI reference auto mode only recognizes the known GPT pattern and explicit formats are not guessed',()=>{
    for(const imageModel of ['gpt-image-2.6-flare','gpt-image-1.5','openai/gpt-image-2','chatgpt-image-latest']){
        const connection={imageProtocol:'openai',imageModel};assert.equal(isKnownGptImageModel(imageModel),true);
        assert.equal(openaiReferenceMode(connection),'edits');assert.equal(openaiReferenceCapacity(connection),4);
    }
    for(const imageModel of ['deployment-456','[官]GPT-image-v2','qwen-image-3.0-pro']){
        const connection={imageProtocol:'openai',imageModel};assert.equal(openaiReferenceMode(connection),null);assert.equal(openaiReferenceCapacity(connection),0);
        assert.equal(openaiReferenceMode({...connection,openaiReferenceMode:'edits'}),'edits');
    }
    assert.equal(openaiReferenceMode({imageProtocol:'gemini',openaiReferenceMode:'edits'}),null);
    assert.throws(()=>openaiReferenceMode({imageProtocol:'openai',openaiReferenceMode:'images'}),/方式无效/);
});

test('OpenAI edits preserve exact file bytes, image order, names and source request without setting a multipart header',async()=>{
    const request=build({...body},[{image:identity,subject:1},{image:original,style:true}]);
    assert.equal(request.path,'/images/edits');assert(request.body instanceof FormData);assert.equal(request.headers,undefined);
    const files=request.body.getAll('image[]');assert.deepEqual(files.map(x=>x.name),['character.png','style.png']);
    assert.equal(await files[0].text(),'identity PNG bytes');assert.equal(await files[1].text(),'the original uploaded PNG bytes');
    assert.equal(request.body.get('model'),body.model);assert.equal(request.body.get('prompt'),body.prompt);
    assert.deepEqual(body,{model:'gpt-image-2.6-sunburst',prompt:'two women in a garden, use only the art technique from the last image',n:1,size:'auto'});
});

test('high input fidelity is set only for known GPT 1.5 variants and not injected into 2+, mini or relay aliases',()=>{
    for(const model of ['gpt-image-1.5','openai/gpt-image-1.5','gpt-image-1.5-2026-01-01'])assert.equal(build({...body,model}).body.get('input_fidelity'),'high');
    for(const model of ['gpt-image-2','gpt-image-2.5-flare','gpt-image-2.6-sunburst','gpt-image-1-mini','chatgpt-image-latest','deployment-123'])
        assert.equal(build({...body,model}).body.has('input_fidelity'),false,model);
    assert.equal(build({...body,model:'gpt-image-2',input_fidelity:'high',response_format:'b64_json'}).body.has('input_fidelity'),false);
    assert.equal(build({...body,response_format:'b64_json'}).body.has('response_format'),false,'known GPT routes omit response_format');
    assert.equal(build({...body,model:'deployment-123',response_format:'b64_json'}).body.get('response_format'),'b64_json','explicit relay keeps its chosen response format');
});

test('Qwen-compatible mode uses JSON generations with a scalar image for one reference and an ordered array for several',()=>{
    const config={imageProtocol:'openai',imageModel:'qwen-image-3.0-pro',openaiReferenceMode:'qwen-json'};
    assert.equal(openaiReferenceMode(config),'qwen-json');assert.equal(openaiReferenceCapacity(config),3);
    const source={...body,model:config.imageModel,prompt_extend:true,response_format:'b64_json'};
    const single=build(source,[{image:original,style:true}],'qwen-json');
    assert.equal(single.path,'/images/generations');assert.equal(single.body.image,'data:image/png;base64,'+original.data);
    assert.equal(single.body.prompt_extend,false);assert.equal(single.body.size,'auto');assert.equal(single.body.response_format,'b64_json');
    assert.equal(source.prompt_extend,true);assert.equal(source.image,undefined);
    const several=build(source,[{image:identity},{image:original,style:true}],'qwen-json');
    assert.deepEqual(several.body.image,['data:image/png;base64,'+identity.data,'data:image/png;base64,'+original.data]);
    assert.equal(several.body.images,undefined);assert.equal(several.body.input,undefined);assert.equal(several.body.parameters,undefined);
});

test('Qwen-compatible limits stay within three for 3.0 or custom aliases and four for the known 2.1 family',()=>{
    for(const model of ['qwen-image-3.0-pro','qwen-image-3.0','custom-image-alias']){
        assert.equal(openaiReferenceCapacity({imageProtocol:'openai',imageModel:model,openaiReferenceMode:'qwen-json'}),3);
        assert.throws(()=>build({...body,model},Array(4).fill({image:original}),'qwen-json'),/1～3/);
    }
    for(const model of ['qwen-image-2.1-pro','qwen-image-2.1-turbo']){
        assert.equal(openaiReferenceCapacity({imageProtocol:'openai',imageModel:model,openaiReferenceMode:'qwen-json'}),4);
        assert.equal(build({...body,model},Array(4).fill({image:original}),'qwen-json').body.image.length,4);
        assert.throws(()=>build({...body,model,response_format:'b64_json'},undefined,'qwen-json'),/默认或 URL/);
    }
});

test('Qwen rejects unsupported edit controls, malformed data and invalid output sizes before any network request',()=>{
    const qwen={...body,model:'qwen-image-3.0-pro'};
    for(const extra of [{mask:'x'},{markup:'x'},{stream:true},{partial_images:1}])assert.throws(()=>build({...qwen,...extra},undefined,'qwen-json'),/不支持/);
    for(const size of ['1024*1536','10x10','99999x99999','1x300000',''])assert.throws(()=>build({...qwen,size},undefined,'qwen-json'),/尺寸/);
    assert.equal(build({...qwen,size:'1024x1536'},undefined,'qwen-json').body.size,'1024x1536');
    assert.throws(()=>build(qwen,[{image:{...original,data:'bad://base64'}}],'qwen-json'),/Base64/);
    assert.throws(()=>build(qwen,[{image:{...original,data:btoa('different length')}}],'qwen-json'),/不一致/);
    assert.throws(()=>build(qwen,[{image:{...original,type:'image/jpeg'}}],'qwen-json'),/不一致/);
});

test('reference adapters bound both per-image and combined memory and reject empty or unsupported inputs',()=>{
    assert.throws(()=>build(body,[]),/1～4/);assert.throws(()=>build(body,Array(5).fill({image:original})),/1～4/);
    assert.throws(()=>build(body,undefined,'auto'),/未确认/);
    assert.throws(()=>build({...body,prompt:''}),/提示词/);
    assert.throws(()=>build(body,[{image:{...original,type:'image/gif'}}]),/只支持/);
    const tooBig={...original,blob:{size:51*MIB,type:'image/png',async arrayBuffer(){}}};
    assert.throws(()=>build(body,[{image:tooBig}]),/50 MiB/);
    const large=new Blob([new Uint8Array(23*MIB)],{type:'image/png'}),largeImage={...original,blob:large};
    assert.throws(()=>build(body,Array(3).fill({image:largeImage})),/总大小.*64 MiB/);
    const qwen={...body,model:'qwen-image-2.1-pro'};
    assert.throws(()=>build(qwen,[{image:{...original,blob:{size:11*MIB,type:'image/png',async arrayBuffer(){}}}}],'qwen-json'),/10 MiB/);
    const qwenLarge={...original,blob:new Blob([new Uint8Array(9*MIB)],{type:'image/png'})};
    assert.throws(()=>build(qwen,Array(4).fill({image:qwenLarge}),'qwen-json'),/总大小.*32 MiB/);
});
