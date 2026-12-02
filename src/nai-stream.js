/* Adapted from AVS R2.10's NovelAI MessagePack decoder. */
const NAI_FRAME_LIMIT = 64 * 1024 * 1024;

function missingFinal() {
    throw Error('NovelAI 图像流缺少最终帧，未保存预览图。');
}

function finalImage(event, readError, name = '') {
    if (event?.error || event?.event_type === 'error' || name === 'error') throw readError(event?.error || event);
    if ((event?.event_type || name) !== 'final') return;
    if (!event?.image) throw Error('NovelAI 最终帧的图片字段无效。');
    return {frame:event.image};
}

function readNaiValue(bytes) {
    let cursor = 0, nodes = 0;
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const decoder = new TextDecoder();
    function take(length) {
        if (length > bytes.length - cursor) throw Error('NovelAI 图像帧数据截断。');
        const part = bytes.subarray(cursor,cursor+length);
        cursor += length;
        return part;
    }
    function number(length, accessor) {
        const offset = cursor;
        take(length);
        return Number(view[accessor](offset,false));
    }
    function string(length) { return decoder.decode(take(length)); }
    function array(length, depth) {
        if (length > 100000) throw Error('NovelAI 图像帧数组过大。');
        return Array.from({length}, () => read(depth + 1));
    }
    function map(length, depth) {
        if (length > 10000) throw Error('NovelAI 图像帧对象过大。');
        const value = Object.create(null);
        for (let i = 0; i < length; i++) {
            const key = read(depth+1);
            if (typeof key !== 'string') throw Error('NovelAI 图像帧的字段无效。');
            value[key] = read(depth+1);
        }
        return value;
    }
    function read(depth = 0) {
        if (depth > 30 || ++nodes > 200000) throw Error('NovelAI 图像帧结构过深。');
        const code = number(1,'getUint8');
        if (code < 0x80) return code;
        if (code < 0x90) return map(code-0x80,depth);
        if (code < 0xa0) return array(code-0x90,depth);
        if (code < 0xc0) return string(code-0xa0);
        if (code >= 0xe0) return code-0x100;
        switch (code) {
            case 0xc0: return null;
            case 0xc2: return false;
            case 0xc3: return true;
            case 0xc4: return take(number(1,'getUint8'));
            case 0xc5: return take(number(2,'getUint16'));
            case 0xc6: return take(number(4,'getUint32'));
            case 0xca: return number(4,'getFloat32');
            case 0xcb: return number(8,'getFloat64');
            case 0xcc: return number(1,'getUint8');
            case 0xcd: return number(2,'getUint16');
            case 0xce: return number(4,'getUint32');
            case 0xcf: return number(8,'getBigUint64');
            case 0xd0: return number(1,'getInt8');
            case 0xd1: return number(2,'getInt16');
            case 0xd2: return number(4,'getInt32');
            case 0xd3: return number(8,'getBigInt64');
            case 0xd9: return string(number(1,'getUint8'));
            case 0xda: return string(number(2,'getUint16'));
            case 0xdb: return string(number(4,'getUint32'));
            case 0xdc: return array(number(2,'getUint16'),depth);
            case 0xdd: return array(number(4,'getUint32'),depth);
            case 0xde: return map(number(2,'getUint16'),depth);
            case 0xdf: return map(number(4,'getUint32'),depth);
            default: throw Error('NovelAI 图像帧包含未支持的 MessagePack 字段。');
        }
    }
    const value = read();
    if (cursor !== bytes.length) throw Error('NovelAI 图像帧包含多余数据。');
    return value;
}

function hasMessagePackPrefix(bytes) {
    // Length-prefixed event map, including relays returning octet-stream.
    if (bytes.length < 5) return false;
    const length = new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0);
    if (!length || length > NAI_FRAME_LIMIT) return false;
    const marker = bytes[4];
    return (marker >= 0x80 && marker <= 0x8f) || marker === 0xde || marker === 0xdf;
}

function messagePackParser(readError) {
    const header = new Uint8Array(4), view = new DataView(header.buffer);
    let headerBytes = 0, frameLength = 0, frameBytes = 0, frame;
    return {
        push(bytes) {
            let cursor = 0;
            while (cursor < bytes.length) {
                if (!frameLength) {
                    const count = Math.min(4 - headerBytes,bytes.length - cursor);
                    header.set(bytes.subarray(cursor,cursor + count),headerBytes);
                    headerBytes += count;
                    cursor += count;
                    if (headerBytes < 4) break;
                    frameLength = view.getUint32(0);
                    if (!frameLength || frameLength > NAI_FRAME_LIMIT) throw Error('NovelAI 图像流帧长度无效。');
                    headerBytes = 0;
                }
                const count = Math.min(frameLength - frameBytes,bytes.length - cursor);
                const part = bytes.subarray(cursor,cursor + count);
                cursor += count;
                if (!frameBytes && count === frameLength) frame = part;
                else if (count) {
                    if (!frame || frameBytes + count > frame.length) {
                        const size = Math.min(frameLength,Math.max(4096,frameBytes + count,(frame?.length || 0) * 2));
                        const expanded = new Uint8Array(size);
                        if (frame) expanded.set(frame.subarray(0,frameBytes));
                        frame = expanded;
                    }
                    frame.set(part,frameBytes);
                }
                frameBytes += count;
                if (frameBytes < frameLength) continue;
                const image = finalImage(readNaiValue(frame),readError);
                frame = undefined;
                frameLength = frameBytes = 0;
                if (image) return image;
            }
        },
        finish() {
            if (headerBytes || frameLength) throw Error('NovelAI 图像流结束前有帧被截断。');
            return missingFinal();
        }
    };
}

function eventStreamParser(readError) {
    const decoder = new TextDecoder();
    let name = '', data = [], lineParts = [], lineBatch = [], skipLF = false;
    function append(text) {
        if (!text) return;
        lineBatch.push(text);
        if (lineBatch.length === 1024) {
            lineParts.push(lineBatch.join(''));
            lineBatch = [];
        }
    }
    function line(text) {
        if (text.startsWith('event:')) name = text.slice(6).trim();
        if (text.startsWith('data:')) {
            if (data.length === 8192) throw Error('NovelAI SSE 图像流事件行数过多。');
            data.push(text.slice(5).replace(/^ /,''));
        }
        if (text) return;
        const value = data.join('\n'), kind = name;
        data = [];
        name = '';
        if (!value || value === '[DONE]') return;
        let event;
        try { event = JSON.parse(value); }
        catch { throw kind === 'error' ? readError(value) : Error('NovelAI SSE 图像流返回了无效的 JSON 事件。'); }
        return finalImage(event,readError,kind);
    }
    function consume(text) {
        if (!text) return;
        const start = skipLF && text[0] === '\n' ? 1 : 0;
        let cursor = start;
        skipLF = false;
        for (const match of text.slice(start).matchAll(/\r\n|[\r\n]/g)) {
            const position = start + match.index;
            append(text.slice(cursor,position));
            if (lineBatch.length) lineParts.push(lineBatch.join(''));
            const image = line(lineParts.join(''));
            lineParts = [];
            lineBatch = [];
            if (image) return image;
            cursor = position + match[0].length;
            skipLF = match[0] === '\r' && cursor === text.length;
        }
        append(text.slice(cursor));
    }
    return {
        push:bytes => consume(decoder.decode(bytes,{stream:true})),
        finish() {
            return consume(decoder.decode()) ?? missingFinal();
        }
    };
}

export function naiStreamParser(contentType, readError) {
    let stream = /msgpack/i.test(contentType) ? messagePackParser(readError) :
        /^text\/event-stream(?:\s*;|$)/i.test(contentType) ? eventStreamParser(readError) : undefined;
    const prefix = new Uint8Array(5);
    let prefixBytes = 0;
    return {
        get streaming() { return !!stream; },
        push(bytes) {
            if (stream) return stream.push(bytes);
            if (prefixBytes === prefix.length) return;
            const count = Math.min(prefix.length - prefixBytes,bytes.length);
            prefix.set(bytes.subarray(0,count),prefixBytes);
            prefixBytes += count;
            if (prefixBytes === prefix.length && hasMessagePackPrefix(prefix)) {
                stream = messagePackParser(readError);
                return stream.push(prefix) ?? stream.push(bytes.subarray(count));
            }
        },
        finish() { return stream?.finish(); }
    };
}

export function finalNaiFrame(bytes, contentType, readError) {
    const parser = naiStreamParser(contentType,readError);
    const result = parser.push(bytes);
    if (parser.streaming) return result ?? parser.finish();
}
