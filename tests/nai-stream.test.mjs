import assert from 'node:assert/strict';
import test from 'node:test';
import {availableModels, decodeImage, generate, makeImageRequest, MODELS} from '../src/api.js';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b9ioAAAAASUVORK5CYII=','base64');
const preview = Buffer.from([255,216,255,224]);
const encoder = new TextEncoder();
const config = {imageProtocol:'nai',imageProvider:'official',imageBase:'https://image.example',
    imageModel:MODELS[0],naiModel:MODELS[0]};
const plan = {base:'A lantern on a bridge',characters:[],negative:''};
const options = {seed:42};

function messagePackFrame(kind, bytes) {
    const event = Buffer.concat([Buffer.from([0x82,0xaa]),Buffer.from('event_type'),Buffer.from([0xa0 + kind.length]),
        Buffer.from(kind),Buffer.from([0xa5]),Buffer.from('image'),Buffer.from([0xc4,bytes.length]),bytes]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(event.length);
    return Buffer.concat([length,event]);
}

function openResponse(parts, contentType, signal, cancelled) {
    const stream = new ReadableStream({
        start(controller) {
            for (const bytes of parts) controller.enqueue(bytes);
            signal.addEventListener('abort',()=>controller.error(new DOMException('Aborted','AbortError')),{once:true});
        },
        cancel:cancelled
    });
    return new Response(stream,{headers:{'Content-Type':contentType}});
}

async function assertFinal(blob) {
    assert.equal(blob.type,'image/png');
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()),image);
}

test('official NAI decodes split MessagePack frames and releases the response after the final image',async t => {
    const chunks = Buffer.concat([messagePackFrame('intermediate',preview),messagePackFrame('final',image)]);
    let cancelled = false;
    const fetch = t.mock.method(globalThis,'fetch',async (url,init) => {
        assert.equal(url,'https://image.example/ai/generate-image-stream');
        assert.equal(JSON.parse(init.body).parameters.stream,'msgpack');
        return openResponse([chunks.subarray(0,2),chunks.subarray(2,4),chunks.subarray(4,27),
            chunks.subarray(27,chunks.length-7),chunks.subarray(chunks.length-7)],
        'application/octet-stream',init.signal,()=>{cancelled = true;});
    });
    await assertFinal(await generate(config,'test-token',makeImageRequest(config,plan,null,options),AbortSignal.timeout(500),()=>{}));
    assert.equal(fetch.mock.callCount(),1);
    assert.equal(cancelled,true);
});

test('an explicitly configured stream URL preserves its prefix and handles a final SSE image',async t => {
    const relay = {...config,imageProvider:'other',imageBase:'https://relay.example/v1/nai/ai/generate-image-stream/',
        naiModel:MODELS[1],imageModel:'relay-retains-this-alias'};
    const base64 = image.toString('base64');
    const before = encoder.encode('\uFEFF:heartbeat\r\ndata: {"event_type":"intermediate","image":"data:image/jpeg;base64,' +
        preview.toString('base64') + '"}\r\n\r\n');
    const after = encoder.encode('event: final\r\ndata: {\r\ndata: "image": "data:image/png;base64,' + base64 + '"\r\ndata: }\r\n\r\n');
    const urls = [];
    let cancelled = false;
    t.mock.method(globalThis,'fetch',async (url,init) => {
        urls.push(String(url));
        if (init.method !== 'POST') return Response.json({data:[{id:'relay-retains-this-alias'}]});
        const body = JSON.parse(init.body);
        assert.equal(body.model,'relay-retains-this-alias');
        assert.equal(body.parameters.params_version,4);
        assert.equal(body.parameters.stream,'msgpack');
        return openResponse([before.subarray(0,2),before.subarray(2,before.length-3),before.subarray(before.length-3),
            after.subarray(0,13),after.subarray(13,after.length-1),after.subarray(after.length-1)],
        'text/event-stream; charset=utf-8',init.signal,()=>{cancelled = true;});
    });
    await assertFinal(await generate(relay,'test-token',makeImageRequest(relay,plan,null,options),AbortSignal.timeout(500),()=>{}));
    assert.equal(cancelled,true);
    assert.deepEqual(await availableModels(relay.imageBase,'test-token',AbortSignal.timeout(500),'/ai/generate-image'),['relay-retains-this-alias']);
    assert.deepEqual(urls,['https://relay.example/v1/nai/ai/generate-image-stream','https://relay.example/v1/nai/models']);
});

test('stream errors and incomplete streams do not return previews or post again',async t => {
    const intermediate = JSON.stringify({event_type:'intermediate',image:preview.toString('base64')});
    await assert.rejects(decodeImage(encoder.encode('data: ' + intermediate + '\n\n'),{contentType:'text/event-stream'}),/缺少最终帧/);
    await assert.rejects(decodeImage(messagePackFrame('final',image).subarray(0,-1),{contentType:'application/msgpack'}),/帧被截断/);
    const fetch = t.mock.method(globalThis,'fetch',async () => new Response('event: error\ndata: {"message":"bad test-token"}\n\n',
        {headers:{'Content-Type':'text/event-stream'}}));
    await assert.rejects(generate(config,'test-token',makeImageRequest(config,plan,null,options),undefined,()=>{}),/bad \*\*\*/);
    assert.equal(fetch.mock.callCount(),1);
});
