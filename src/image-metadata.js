// Read locally embedded generation metadata. This never infers a style from pixels.
const MIB = 1024 * 1024;
const DEFAULT_MAX_BYTES = 32 * MIB;
const DEFAULT_MAX_TEXT = MIB;
const DEFAULT_MAX_PIXELS = 16 * MIB;
const PNG = [137,80,78,71,13,10,26,10];
const textKeys = new Set(['comment','parameters','description','prompt','usercomment','imagedescription','software']);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const present = value => typeof value === 'string' && !!value.trim();
const ascii = bytes => Array.from(bytes, byte => String.fromCharCode(byte)).join('');
const utf8 = bytes => new TextDecoder('utf-8',{fatal:true}).decode(bytes);

function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit=0;bit<8;bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function parametersOf(data) {
    const result = {};
    const numeric = ['seed','steps','width','height','scale','cfg_scale','cfg_rescale','params_version','ucPreset'];
    for (const key of numeric) {
        const value = data[key];
        if ((typeof value === 'number' || typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) &&
            Number.isFinite(Number(value))) result[key] = Number(value);
    }
    for (const key of ['model','sampler','noise_schedule']) {
        if (typeof data[key] === 'string' && data[key].length <= 200 && !/[\r\n\0]/.test(data[key])) result[key] = data[key];
    }
    if (typeof data.qualityToggle === 'boolean') result.qualityToggle = data.qualityToggle;
    return Object.keys(result).length ? result : undefined;
}

function fromObject(data, source, depth=0) {
    if (!record(data) || depth>5) return null;
    const positive = [data.prompt,data.input,data.positive,data.v4_prompt?.caption?.base_caption].find(present);
    if (positive !== undefined) {
        const nested = record(data.parameters) ? data.parameters : {};
        const negative = [data.uc,data.negative_prompt,data.negative,data.v4_negative_prompt?.caption?.base_caption,
            nested.uc,nested.negative_prompt,nested.negative,nested.v4_negative_prompt?.caption?.base_caption]
            .find(value => typeof value === 'string') ?? '';
        const parameters = {...parametersOf(record(data.parameters) ? data.parameters : {}),...parametersOf(data)};
        return {positive,negative,source,...(Object.keys(parameters).length ? {parameters} : {})};
    }
    for (const key of ['parameters','data','metadata','comment','Comment','generation','generation_data','image','extra']) {
        let child = data[key];
        if (typeof child === 'string' && /^\s*\{/.test(child)) {
            try { child=JSON.parse(child); } catch { continue; }
        }
        const found = typeof child==='string' ? fromWebUi(child,source) : fromObject(child,source,depth+1);
        if (found) {
            const parameters={...parametersOf(record(data.parameters)?data.parameters:{}),...parametersOf(data),...found.parameters};
            return {...found,...(Object.keys(parameters).length?{parameters}:{})};
        }
    }
    return null;
}

function fromWebUi(text, source) {
    const settings = [...text.matchAll(/\r?\nSteps:\s*\d+[^\r\n]*(?:\r?\n|$)/g)].at(-1);
    const content = settings ? text.slice(0,settings.index) : text;
    const marker = /\r?\nNegative prompt:[ \t]?/.exec(content);
    if (!settings && !marker) return null;
    const positive = marker ? content.slice(0,marker.index) : content;
    if (!positive.trim()) return null;
    const negative = marker ? content.slice(marker.index+marker[0].length) : '';
    const parameters = {};
    if (settings) {
        const values = settings[0].trim();
        for (const [label,key] of [['Steps','steps'],['Seed','seed'],['CFG scale','scale']]) {
            const value = values.match(new RegExp('(?:^|,\\s*)'+label+':\\s*(-?\\d+(?:\\.\\d+)?)'))?.[1];
            if (value !== undefined && Number.isFinite(Number(value))) parameters[key] = Number(value);
        }
        for (const [label,key] of [['Sampler','sampler'],['Model','model']]) {
            const value = values.match(new RegExp('(?:^|,\\s*)'+label+':\\s*([^,\\r\\n]{1,200})'))?.[1];
            if (value) parameters[key] = value.trim();
        }
        const size = values.match(/(?:^|,\s*)Size:\s*(\d+)x(\d+)/);
        if (size) { parameters.width=Number(size[1]); parameters.height=Number(size[2]); }
    }
    return {positive,negative,source,...(Object.keys(parameters).length ? {parameters} : {})};
}

function fromTexts(entries, format, warn) {
    // A known prompt field wins over a generic Description such as a camera caption.
    for (const [key,text] of entries) {
        if (!['comment','usercomment','parameters','prompt'].includes(key.toLowerCase())) continue;
        const source = format+' '+key;
        if (/^\s*\{/.test(text)) {
            try {
                const found = fromObject(JSON.parse(text),source);
                if (found) return found;
            } catch {
                // A field explicitly named prompt can begin with legal NAI {weight} syntax.
                if (key.toLowerCase()!=='prompt') warn('图片中的 '+key+' JSON 无法读取，已跳过。');
            }
        }
        const webui = fromWebUi(text,source);
        if (webui) return webui;
        if (key.toLowerCase()==='prompt' && present(text)) return {positive:text,negative:'',source};
    }
    const software = entries.find(([key])=>key.toLowerCase()==='software')?.[1] ?? '';
    if (/novelai/i.test(software)) {
        const description = entries.find(([key])=>key.toLowerCase()==='description')?.[1];
        if (present(description)) return {positive:description,negative:'',source:format+' Description'};
    }
    return null;
}

async function inflate(bytes, format, limit) {
    if (typeof DecompressionStream !== 'function') throw Error('当前浏览器不支持读取压缩图片元数据。');
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    const chunks = [];
    let length=0;
    try {
        for (;;) {
            const {done,value} = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length>limit) throw Error('图片元数据解压后超过读取上限，已跳过。');
            chunks.push(value);
        }
    } finally {
        try { await reader.cancel(); } catch { /* A failed decoder is already closed. */ }
        reader.releaseLock();
    }
    const result = new Uint8Array(length);
    let offset=0;
    for (const chunk of chunks) { result.set(chunk,offset); offset+=chunk.length; }
    return result;
}

async function pngTexts(bytes, limit, warn) {
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), entries=[];
    let used=0;
    for (let at=8,count=0;at+12<=bytes.length && count<4096;count++) {
        const size = view.getUint32(at), end=at+12+size;
        if (end>bytes.length) { warn('PNG 元数据块不完整，已停止读取。'); break; }
        const type = ascii(bytes.subarray(at+4,at+8));
        if (type==='IEND') break;
        if (['tEXt','iTXt','zTXt'].includes(type)) {
            const data = bytes.subarray(at+8,at+8+size), zero=data.indexOf(0);
            const key = zero>=1 && zero<=79 ? ascii(data.subarray(0,zero)) : '';
            if (textKeys.has(key.toLowerCase())) {
                if (size>limit || used>=limit) { warn('图片元数据超过读取上限，已跳过。'); break; }
                if (crc32(bytes.subarray(at+4,at+8+size))!==view.getUint32(at+8+size)) {
                    warn('PNG '+key+' 元数据校验失败，已跳过。'); at=end; continue;
                }
                try {
                    let raw;
                    if (type==='tEXt') raw=data.subarray(zero+1);
                    else if (type==='zTXt') {
                        if (data[zero+1]!==0) throw Error('PNG 元数据使用了不支持的压缩方式。');
                        raw=await inflate(data.subarray(zero+2),'deflate',limit-used);
                    } else {
                        const flag=data[zero+1],method=data[zero+2];
                        const languageEnd=data.indexOf(0,zero+3),translatedEnd=data.indexOf(0,languageEnd+1);
                        if (languageEnd<0 || translatedEnd<0 || flag>1 || method!==0) throw Error('PNG 国际文本块格式无效。');
                        raw=data.subarray(translatedEnd+1);
                        if (flag) raw=await inflate(raw,'deflate',limit-used);
                    }
                    used += raw.byteLength;
                    if (used>limit) throw Error('图片元数据超过读取上限，已跳过。');
                    // tEXt is Latin-1 by specification; NovelAI also writes UTF-8 in this field.
                    let text;
                    try { text=utf8(raw); } catch (error) { if (type!=='tEXt') throw error; text=ascii(raw); }
                    entries.push([key,text]);
                } catch (error) { warn(error instanceof TypeError ? 'PNG 文本编码或压缩数据无效，已跳过。' : error.message); }
            }
        }
        at=end;
    }
    return entries;
}

function exifTexts(bytes, limit) {
    if (ascii(bytes.subarray(0,6))==='Exif\0\0') bytes=bytes.subarray(6);
    if (bytes.length<8) return [];
    const order=ascii(bytes.subarray(0,2));
    if (!['II','MM'].includes(order)) return [];
    const little=order==='II',view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=at=>at>=0 && at+2<=bytes.length ? view.getUint16(at,little) : undefined;
    const u32=at=>at>=0 && at+4<=bytes.length ? view.getUint32(at,little) : undefined;
    if (u16(2)!==42) return [];
    const entries=[],visited=new Set();
    let used=0;
    function directory(at,depth=0) {
        if (!Number.isInteger(at) || depth>3 || visited.has(at)) return;
        visited.add(at);
        const count=u16(at);
        if (count===undefined || count>512 || at+2+count*12+4>bytes.length) return;
        for (let i=0;i<count;i++) {
            const entry=at+2+i*12,tag=u16(entry),type=u16(entry+2),count=u32(entry+4);
            if (tag===0x8769 && type===4 && count===1) { directory(u32(entry+8),depth+1); continue; }
            if (![0x9286,0x010e,0x0131].includes(tag) || ![1,2,7].includes(type) || !count || used+count>limit) continue;
            const start=count<=4 ? entry+8 : u32(entry+8);
            if (!Number.isInteger(start) || start+count>bytes.length) continue;
            used+=count;
            let raw=bytes.subarray(start,start+count),text;
            if (tag===0x9286) {
                if (raw.length<8) continue;
                const prefix=ascii(raw.subarray(0,8)); raw=raw.subarray(8);
                try {
                    if (prefix.startsWith('UNICODE')) {
                        const order=raw[0]===0xfe && raw[1]===0xff ? 'utf-16be' :
                            raw[0]===0xff && raw[1]===0xfe ? 'utf-16le' : little?'utf-16le':'utf-16be';
                        text=new TextDecoder(order,{fatal:true}).decode(raw);
                    } else if (prefix.startsWith('ASCII') || prefix==='\0'.repeat(8)) text=utf8(raw);
                    else continue;
                } catch { continue; }
            } else { try { text=utf8(raw); } catch { text=ascii(raw); } }
            text=text.replace(/\0+$/,'');
            entries.push([tag===0x9286?'UserComment':tag===0x010e?'Description':'Software',text]);
        }
    }
    directory(u32(4));
    return entries;
}

function jpegTexts(bytes, limit) {
    const entries=[];
    let used=0;
    for (let at=2,count=0;at+4<=bytes.length && count<512;count++) {
        if (bytes[at++]!==0xff) break;
        while (bytes[at]===0xff) at++;
        const marker=bytes[at++];
        if ([0xda,0xd9].includes(marker)) break;
        if (marker===0x01 || marker>=0xd0 && marker<=0xd7) continue;
        const size=(bytes[at]<<8)|bytes[at+1];
        if (size<2 || at+size>bytes.length) break;
        if (marker===0xe1 && used<limit) {
            const found=exifTexts(bytes.subarray(at+2,at+size),limit-used);
            used+=found.reduce((sum,[,text])=>sum+text.length,0);
            entries.push(...found);
        }
        at+=size;
    }
    return entries;
}

function webpTexts(bytes, limit) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),entries=[];
    let used=0;
    const end=Math.min(bytes.length,view.getUint32(4,true)+8);
    for (let at=12,count=0;at+8<=end && count<512;count++) {
        const type=ascii(bytes.subarray(at,at+4)),size=view.getUint32(at+4,true);
        if (at+8+size>end) break;
        if (type==='EXIF' && used<limit) {
            const found=exifTexts(bytes.subarray(at+8,at+8+size),limit-used);
            used+=found.reduce((sum,[,text])=>sum+text.length,0);
            entries.push(...found);
        }
        at+=8+size+(size%2);
    }
    return entries;
}

async function stealthTexts(bytes, mime, decodePixels, limit, maxPixels, warn) {
    if (typeof decodePixels!=='function') return [];
    const pixels=await decodePixels(bytes,mime),{width,height,data}=pixels ?? {};
    if (!Number.isInteger(width) || !Number.isInteger(height) || width<=0 || height<=0 ||
        width*height>maxPixels || !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
        data.length!==width*height*4) return [];
    const count=width*height;
    let position=0;
    const bit = () => {
        const x=Math.floor(position/height),y=position%height; position++;
        return data[(y*width+x)*4+3]&1;
    };
    const read = length => {
        const result=new Uint8Array(length);
        for (let i=0;i<length;i++) for (let b=0;b<8;b++) result[i]=(result[i]<<1)|bit();
        return result;
    };
    const magic='stealth_pngcomp';
    if (count<magic.length*8+32 || ascii(read(magic.length))!==magic) return [];
    let length=0;
    for (let b=0;b<32;b++) length=length*2+bit();
    if (!length || length%8 || length>limit*8 || position+length>count) {
        warn('图片隐写元数据长度无效或超过读取上限，已跳过。'); return [];
    }
    try {
        const expanded=await inflate(read(length/8),'gzip',limit);
        return [['Comment',utf8(expanded)]];
    } catch (error) { warn(error instanceof TypeError ? '图片隐写元数据无效，已跳过。' : error.message); return []; }
}

/**
 * Embedded metadata only; no network requests or visual inference.
 * decodePixels?(bytes,mime) => {width,height,data:RGBA} enables alpha-channel PNG stealth.
 * No recognized prompt returns null. onWarning? also receives warnings when no prompt survives.
 */
export async function readImageMetadata(source, options={}) {
    const maxBytes=Math.min(DEFAULT_MAX_BYTES,Number(options.maxBytes)||DEFAULT_MAX_BYTES);
    const maxText=Math.min(DEFAULT_MAX_TEXT,Number(options.maxTextBytes)||DEFAULT_MAX_TEXT);
    const maxPixels=Math.min(DEFAULT_MAX_PIXELS,Number(options.maxPixels)||DEFAULT_MAX_PIXELS);
    const warnings=[];
    const warn=message=>{
        if (warnings.length>=12 || warnings.includes(message)) return;
        warnings.push(message);
        try { options.onWarning?.(message); } catch { /* UI callbacks cannot break parsing. */ }
    };
    if (!(source instanceof Uint8Array) && !(source instanceof Blob)) return null;
    if ((source instanceof Blob ? source.size : source.byteLength)>maxBytes) {
        warn('图片超过元数据读取大小上限，已跳过。'); return null;
    }
    try {
        const bytes=source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
        let entries=[],format,mime;
        if (bytes.length>=8 && PNG.every((value,i)=>bytes[i]===value)) {
            format='PNG'; mime='image/png'; entries=await pngTexts(bytes,maxText,warn);
        } else if (bytes.length>=4 && bytes[0]===0xff && bytes[1]===0xd8) {
            format='JPEG'; entries=jpegTexts(bytes,maxText);
        } else if (bytes.length>=12 && ascii(bytes.subarray(0,4))==='RIFF' && ascii(bytes.subarray(8,12))==='WEBP') {
            format='WebP'; entries=webpTexts(bytes,maxText);
        } else return null;
        let result=fromTexts(entries,format,warn);
        if (!result && mime) {
            const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
            const width=bytes.length>=24 ? view.getUint32(16) : 0,height=bytes.length>=24 ? view.getUint32(20) : 0;
            if (width && height && width*height<=maxPixels) {
                try { result=fromTexts(await stealthTexts(bytes,mime,options.decodePixels,maxText,maxPixels,warn),'PNG stealth',warn); }
                catch { warn('图片隐写元数据未能读取，已跳过。'); }
            }
        }
        return result ? {...result,...(warnings.length?{warnings}: {})} : null;
    } catch { warn('图片元数据格式损坏，已跳过。'); return null; }
}
