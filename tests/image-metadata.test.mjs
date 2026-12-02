import assert from 'node:assert/strict';
import test from 'node:test';
import {deflateSync,gzipSync} from 'node:zlib';
import {readImageMetadata} from '../src/image-metadata.js';

const enc=new TextEncoder();
const bytes=text=>enc.encode(text);
const cat=(...parts)=>Buffer.concat(parts.map(part=>Buffer.from(part)));
const u32=value=>{ const result=Buffer.alloc(4); result.writeUInt32BE(value); return result; };
function crc32(data) {
    let value=0xffffffff;
    for (const byte of data) {
        value^=byte;
        for (let bit=0;bit<8;bit++) value=(value>>>1)^(0xedb88320&-(value&1));
    }
    return (value^0xffffffff)>>>0;
}
const chunk=(type,data)=>cat(u32(data.length),bytes(type),data,u32(crc32(cat(bytes(type),data))));
function png(chunks=[],width=1,height=1) {
    const ihdr=cat(u32(width),u32(height),[8,6,0,0,0]);
    return cat([137,80,78,71,13,10,26,10],chunk('IHDR',ihdr),...chunks,chunk('IEND',[]));
}
const text=(key,value)=>chunk('tEXt',cat(bytes(key),[0],bytes(value)));
const ztext=(key,value)=>chunk('zTXt',cat(bytes(key),[0,0],deflateSync(bytes(value))));
const itext=(key,value,compressed=false)=>chunk('iTXt',cat(bytes(key),[0,compressed?1:0,0],bytes('zh'),[0],bytes('标题'),[0],compressed?deflateSync(bytes(value)):bytes(value)));

test('PNG NovelAI metadata preserves exact prompt text and exposes only whitelisted parameters',async()=>{
    const positive=' 1.2::artist:example::, {{scene}}, 青色丝绸\n';
    const negative=' [plastic], lowres\n';
    const data={prompt:positive,uc:negative,seed:9,steps:28,model:'nai-diffusion-4-5-full',
        width:832,height:1216,scale:5,qualityToggle:false,api_key:'DO_NOT_EXPORT',
        authorization:'Bearer DO_NOT_EXPORT',reference_image_multiple:['PRIVATE_IMAGE']};
    const result=await readImageMetadata(png([text('Comment',JSON.stringify(data))]));
    assert.equal(result.positive,positive);
    assert.equal(result.negative,negative);
    assert.equal(result.source,'PNG Comment');
    assert.deepEqual(result.parameters,{seed:9,steps:28,width:832,height:1216,scale:5,
        model:'nai-diffusion-4-5-full',qualityToggle:false});
    assert.doesNotMatch(JSON.stringify(result),/DO_NOT_EXPORT|PRIVATE_IMAGE|authorization|api_key/);
});

test('JSON wrappers and NovelAI v4 caption fallback remain local metadata reads',async()=>{
    const examples=[
        {data:{input:'second example',negative_prompt:'second negative',parameters:{seed:5,steps:18}}},
        {metadata:JSON.stringify({positive:'third example',negative:'third negative'})},
        {v4_prompt:{caption:{base_caption:'fourth example',char_captions:[{char_caption:'do not concatenate'}]}},
            v4_negative_prompt:{caption:{base_caption:'fourth negative'}}}
    ];
    for (const [index,data] of examples.entries()) {
        const result=await readImageMetadata(png([itext('Comment',JSON.stringify(data),index===1)]));
        assert.equal(result.positive,['second example','third example','fourth example'][index]);
        assert.equal(result.negative,['second negative','third negative','fourth negative'][index]);
        assert.doesNotMatch(result.positive,/do not concatenate/);
    }
});

test('PNG compressed text, subarray offsets and Blob inputs are supported',async()=>{
    const value=JSON.stringify({input:'golden rim light, a woman',negative_prompt:'lowres'});
    const source=png([ztext('Comment',value)]);
    const padded=cat([1,2,3],source,[4,5]);
    for (const input of [source,padded.subarray(3,-2),new Blob([source],{type:'image/png'})]) {
        const result=await readImageMetadata(input);
        assert.equal(result.positive,'golden rim light, a woman');
        assert.equal(result.negative,'lowres');
    }
});

test('API request wrappers preserve nested negatives and safe parameters',async()=>{
    const wrapped={input:' a wrapped drawing ',model:'nai-diffusion-5-full',
        parameters:{negative_prompt:' nested exclusion ',seed:6,api_key:'NEVER_EXPORT'}};
    const result=await readImageMetadata(png([text('Comment',JSON.stringify(wrapped))]));
    assert.equal(result.positive,wrapped.input);
    assert.equal(result.negative,wrapped.parameters.negative_prompt);
    assert.deepEqual(result.parameters,{seed:6,model:'nai-diffusion-5-full'});
    const webui=await readImageMetadata(png([text('Comment',JSON.stringify({parameters:'drawn costume\nNegative prompt: plastic\nSteps: 20, Seed: 7'}))]));
    assert.equal(webui.positive,'drawn costume');
    assert.equal(webui.negative,'plastic');
    assert.equal(webui.parameters.seed,7);
});

test('WebUI parameters keep multiline prompts and only read selected generation parameters',async()=>{
    const positive='  portrait,\n lace sleeves, {silk}\n';
    const negative=' plastic\n blurry '; 
    const raw=positive+'\nNegative prompt: '+negative+'\nSteps: 24, Sampler: DPM++ 2M, CFG scale: 6.5, Seed: 42, Size: 832x1216, Model: example, API key: SECRET';
    const result=await readImageMetadata(png([text('parameters',raw)]));
    assert.equal(result.positive,positive);
    assert.equal(result.negative,negative);
    assert.equal(result.source,'PNG parameters');
    assert.deepEqual(result.parameters,{steps:24,seed:42,scale:6.5,sampler:'DPM++ 2M',model:'example',width:832,height:1216});
    assert.doesNotMatch(JSON.stringify(result),/SECRET|API key/);
});

test('generic descriptions are not mistaken for generation prompts',async()=>{
    assert.equal(await readImageMetadata(png([text('Description','a camera caption')])),null);
    const result=await readImageMetadata(png([text('Software','NovelAI'),text('Description',' exact drawn prompt ')]));
    assert.equal(result.positive,' exact drawn prompt ');
    assert.equal(result.source,'PNG Description');
    const explicit=await readImageMetadata(png([text('Description','wrong fallback'),text('Software','NovelAI'),
        text('Comment',JSON.stringify({prompt:'explicit source'}))]));
    assert.equal(explicit.positive,'explicit source');
});

test('explicit PNG prompt fields preserve leading NAI weight syntax verbatim',async()=>{
    for (const prompt of [' [artist:example], silk dress\n',' {fine lineart}, soft cel shading\n',
        ' 1.2::artist:example, {fine lineart}::, ribbon\n']) {
        const result=await readImageMetadata(png([text('prompt',prompt)]));
        assert.equal(result.positive,prompt);
        assert.equal(result.negative,'');
        assert.equal(result.source,'PNG prompt');
        assert.equal(result.warnings,undefined);
    }
    for (const key of ['Comment','UserComment']) {
        assert.equal(await readImageMetadata(png([text(key,'[artist:example], a drawn person')])),null);
    }
});

test('ordinary images, graph JSON and unsupported files return null without inventing a prompt',async()=>{
    assert.equal(await readImageMetadata(png()),null);
    assert.equal(await readImageMetadata(bytes('not an image')),null);
    assert.equal(await readImageMetadata(png([text('Comment',JSON.stringify({prompt:{1:{class_type:'KSampler'}}}))])),null);
    assert.equal(await readImageMetadata(null),null);
});

test('corrupt chunks, invalid compressed data and malformed UTF-8 are bounded and skipped',async()=>{
    const warnings=[];
    const good=text('Comment',JSON.stringify({prompt:'accepted'}));
    const corrupt=Buffer.from(good); corrupt[corrupt.length-1]^=1;
    const invalidUtf8=chunk('iTXt',cat(bytes('Comment'),[0,0,0,0,0,0xc3,0x28]));
    const invalidZlib=chunk('zTXt',cat(bytes('Comment'),[0,0,1,2,3]));
    assert.equal(await readImageMetadata(png([corrupt,invalidUtf8,invalidZlib]),{onWarning:value=>warnings.push(value)}),null);
    assert(warnings.length>=2);
    assert.equal(await readImageMetadata(png([good]).subarray(0,30)),null);
    const recovered=await readImageMetadata(png([corrupt,good]));
    assert.equal(recovered.positive,'accepted');
    assert(recovered.warnings.some(value=>value.includes('校验失败')));
});

test('compressed text expansion and input sizes obey caller budgets',async()=>{
    const warnings=[];
    const huge=ztext('Comment',JSON.stringify({prompt:'x'.repeat(6000)}));
    assert.equal(await readImageMetadata(png([huge]),{maxTextBytes:512,onWarning:value=>warnings.push(value)}),null);
    assert(warnings.some(value=>value.includes('上限')));
    assert.equal(await readImageMetadata(png(),{maxBytes:20}),null);
});

function tiff(comment,little=true) {
    const raw=comment instanceof Uint8Array ? Buffer.from(comment) : cat(bytes('ASCII'),[0,0,0],bytes(comment),[0]);
    const result=Buffer.alloc(26+raw.length);
    result.write(little?'II':'MM',0,'ascii');
    const u16=(value,at)=>little?result.writeUInt16LE(value,at):result.writeUInt16BE(value,at);
    const u32=(value,at)=>little?result.writeUInt32LE(value,at):result.writeUInt32BE(value,at);
    u16(42,2); u32(8,4); u16(1,8);
    u16(0x9286,10); u16(7,12); u32(raw.length,14); u32(26,18); u32(0,22);
    raw.copy(result,26);
    return result;
}
const jpeg=exif=>{
    const data=cat(bytes('Exif'),[0,0],exif),size=Buffer.alloc(2);size.writeUInt16BE(data.length+2);
    return cat([0xff,0xd8,0xff,0xe1],size,data,[0xff,0xd9]);
};
const webp=exif=>{
    const chunkSize=Buffer.alloc(4);chunkSize.writeUInt32LE(exif.length);
    const data=cat(bytes('WEBP'),bytes('EXIF'),chunkSize,exif,exif.length%2?[0]:[]);
    const size=Buffer.alloc(4);size.writeUInt32LE(data.length);
    return cat(bytes('RIFF'),size,data);
};

test('JPEG and WebP EXIF UserComment can contain generation metadata',async()=>{
    const raw=JSON.stringify({prompt:'a drawn pearl hairpin',uc:'plastic shine',seed:12,api_key:'hidden'});
    for (const little of [true,false]) {
        for (const [input,source] of [[jpeg(tiff(raw,little)),'JPEG UserComment'],[webp(tiff(raw,little)),'WebP UserComment']]) {
            const result=await readImageMetadata(input);
            assert.equal(result.positive,'a drawn pearl hairpin');
            assert.equal(result.negative,'plastic shine');
            assert.equal(result.source,source);
            assert.deepEqual(result.parameters,{seed:12});
        }
    }
});

test('EXIF offset loops and out-of-range data fail closed',async()=>{
    const invalid=tiff(JSON.stringify({prompt:'not read'}));
    invalid.writeUInt32LE(0xfffffff0,18);
    assert.equal(await readImageMetadata(jpeg(invalid)),null);
    const cyclic=Buffer.from(invalid);
    cyclic.writeUInt16LE(0x8769,10);cyclic.writeUInt16LE(4,12);cyclic.writeUInt32LE(1,14);cyclic.writeUInt32LE(8,18);
    assert.equal(await readImageMetadata(webp(cyclic)),null);
});

test('EXIF Unicode comments respect their byte order marker',async()=>{
    const prompt=' 细腻丝绸与玉饰 ';
    for (const bigEndian of [false,true]) {
        const text=Buffer.from(JSON.stringify({prompt}),'utf16le');
        if (bigEndian) text.swap16();
        const raw=cat(bytes('UNICODE'),[0],bigEndian?[0xfe,0xff]:[0xff,0xfe],text,[0,0]);
        const result=await readImageMetadata(jpeg(tiff(raw,!bigEndian)));
        assert.equal(result.positive,prompt);
    }
});

function stealthPixels(comment,width=128,height=128) {
    const data=new Uint8ClampedArray(width*height*4); data.fill(255);
    const compressed=gzipSync(bytes(comment));
    const stream=cat(bytes('stealth_pngcomp'),u32(compressed.length*8),compressed);
    let position=0;
    for (const byte of stream) for (let bit=7;bit>=0;bit--) {
        const x=Math.floor(position/height),y=position%height;position++;
        data[(y*width+x)*4+3]=254|((byte>>bit)&1);
    }
    return {width,height,data};
}

test('optional pixel decoding reads alpha stealth metadata and preserves original text',async()=>{
    const pixels=stealthPixels(JSON.stringify({Comment:JSON.stringify({prompt:' original stealth prompt ',uc:'stealth negative'})}));
    let calls=0;
    const result=await readImageMetadata(png([],pixels.width,pixels.height),{decodePixels:(input,mime)=>{
        calls++;assert(input instanceof Uint8Array);assert.equal(mime,'image/png');return pixels;
    }});
    assert.equal(calls,1);
    assert.equal(result.positive,' original stealth prompt ');
    assert.equal(result.negative,'stealth negative');
    assert.equal(result.source,'PNG stealth Comment');
});

test('text metadata wins without decoding pixels and oversized rasters never reach the decoder',async()=>{
    let calls=0;
    const decodePixels=()=>{calls++;throw Error('should not run');};
    const result=await readImageMetadata(png([text('Comment',JSON.stringify({prompt:'text winner'}))]),{decodePixels});
    assert.equal(result.positive,'text winner');
    assert.equal(await readImageMetadata(png([],99999,99999),{decodePixels}),null);
    assert.equal(calls,0);
});

test('stealth expansion obeys limits and bad decoded pixel arrays cannot overrun',async()=>{
    const warnings=[];
    const pixels=stealthPixels(JSON.stringify({prompt:'x'.repeat(6000)}));
    assert.equal(await readImageMetadata(png([],pixels.width,pixels.height),{maxTextBytes:512,
        decodePixels:()=>pixels,onWarning:value=>warnings.push(value)}),null);
    assert(warnings.some(value=>value.includes('上限')));
    assert.equal(await readImageMetadata(png(),{decodePixels:()=>({width:1,height:1,data:new Uint8Array(1)})}),null);
});
