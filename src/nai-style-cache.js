import {NAI_REFERENCE_PREPROCESS_VERSION} from './nai-reference.js';

const fits=new Set(['contain','cover','balanced']);
const backgrounds=new Set(['#000','#000000','#fff','#ffffff']);
const base64=/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function options(value) {
    if (!value || typeof value!=='object' || Array.isArray(value) || typeof value.v5!=='boolean') {
        throw Error('NAI 画风原图的模型设置无效。');
    }
    const {v5,fit='contain',background='#000'}=value;
    if (!fits.has(fit) || !backgrounds.has(background)) throw Error('NAI 画风原图的适配设置无效。');
    if (value.purpose!==undefined && value.purpose!=='style') throw Error('此缓存仅用于 NAI 画风参考。');
    return {v5,fit,background:background.length===7 ? background : background==='#fff'?'#ffffff':'#000000'};
}

function derivedImage(value) {
    if (typeof value!=='string' || !value || !base64.test(value)) {
        throw Error('NAI 画风原图处理未返回有效的图片编码。');
    }
    return value;
}

/**
 * A small in-memory cache of locally prepared PNGs, never paid Vibe encodings.
 * Read and fingerprint the saved original on every request so a deleted or
 * replaced reference cannot be revived by a stale image-id cache entry.
 */
export function createNaiStyleCache({readImage,prepare,crypto=globalThis.crypto,
    limit=3,maxBytes=12*1024*1024,version=NAI_REFERENCE_PREPROCESS_VERSION}={}) {
    if (typeof readImage!=='function' || typeof prepare!=='function') throw Error('NAI 画风原图缓存缺少读取或处理函数。');
    if (!Number.isInteger(limit) || limit<0 || !Number.isInteger(maxBytes) || maxBytes<0 ||
        typeof version!=='string' || !version.trim()) throw Error('NAI 画风原图缓存设置无效。');
    const entries=new Map();let bytes=0,epoch=0,closed=false;

    function active(signal) {
        signal?.throwIfAborted?.();
        if (signal?.aborted) throw signal.reason ?? Error('已取消 NAI 画风原图处理。');
        if (closed) throw Error('NAI 画风原图缓存已关闭。');
    }
    function clear() {epoch++;entries.clear();bytes=0;}
    function retain(key,value) {
        // Base64 contains ASCII code units. Count two bytes per code unit so
        // the memory budget is conservative for JavaScript string storage.
        const size=value.length*2;
        if (!limit || !maxBytes || size>maxBytes) return;
        const old=entries.get(key);if(old){bytes-=old.size;entries.delete(key);}
        entries.set(key,{value,size});bytes+=size;
        while(entries.size>limit || bytes>maxBytes) {
            const first=entries.keys().next().value;
            bytes-=entries.get(first).size;entries.delete(first);
        }
    }
    async function fingerprint(blob,signal) {
        if (typeof crypto?.subtle?.digest!=='function') return null;
        const input=await blob.arrayBuffer();active(signal);
        const digest=await crypto.subtle.digest('SHA-256',input);active(signal);
        return Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
    }
    return {
        async prepare(imageId,rawOptions,signal) {
            active(signal);
            if (typeof imageId!=='string' || !imageId.trim()) throw Error('请先选择已保存的画风原图。');
            const selected=options(rawOptions),started=epoch;
            const source=await readImage(imageId);active(signal);
            if (!source || typeof source.arrayBuffer!=='function' || !Number.isFinite(source.size) || source.size<=0) {
                throw Error('保存的画风原图不存在或为空，请重新上传。');
            }
            const sourceHash=await fingerprint(source,signal);active(signal);
            const key=sourceHash && JSON.stringify([version,'style',sourceHash,selected.v5,selected.fit,selected.background]);
            const hit=key && entries.get(key);
            if (hit) {
                entries.delete(key);entries.set(key,hit);
                return {naiData:hit.value,sourceHash,cached:true,preprocessVersion:version};
            }
            // Each caller owns its own preparation. Cancelling one concurrent
            // request must not cancel, reject or cache another caller's work.
            const naiData=derivedImage(await prepare(source,selected.v5,{purpose:'style',fit:selected.fit,background:selected.background}));
            active(signal);
            if (key && started===epoch) retain(key,naiData);
            return {naiData,sourceHash,cached:false,preprocessVersion:version};
        },
        clear,
        close(){clear();closed=true;}
    };
}
