export const REFERENCE_IMAGE_MAX_BYTES=16*1024*1024;

/** Fingerprint the unchanged original, including across browser Blob realms. */
export async function fingerprintReference(blob,crypto,expectedHash,signal) {
    signal?.throwIfAborted();
    let size;
    try {size=Object.getOwnPropertyDescriptor(Blob.prototype,'size').get.call(blob);}
    catch {throw Error('画风原图须为有效的 Blob 图片文件。');}
    if (!size || size>REFERENCE_IMAGE_MAX_BYTES) throw Error('画风原图不存在、为空或超过 16 MiB。');
    const expected=expectedHash==null?null:typeof expectedHash==='string' && /^[a-f0-9]{64}$/i.test(expectedHash)?expectedHash.toLowerCase():undefined;
    if (expected===undefined) throw Error('历史原图指纹格式无效，请重新选择原图后开始新任务。');
    if (typeof crypto?.subtle?.digest!=='function') {
        if(expected)throw Error('当前浏览器无法核对历史原图，请重新选择原图后开始新任务。');
        return null;
    }
    let digest;
    try {
        const bytes=await Blob.prototype.arrayBuffer.call(blob);
        signal?.throwIfAborted();
        digest=await crypto.subtle.digest('SHA-256',bytes);
        signal?.throwIfAborted();
    } catch(error) {
        signal?.throwIfAborted();
        throw Error('无法计算画风原图指纹，请检查浏览器的图片与加密功能。',{cause:error});
    }
    const hashBytes=new Uint8Array(digest);
    if(hashBytes.length!==32)throw Error('无法计算有效的画风原图指纹。');
    const actual=Array.from(hashBytes,value=>value.toString(16).padStart(2,'0')).join('');
    if(expected && actual!==expected)throw Error('历史记录使用的画风原图已被替换，请重新选择原图。');
    return actual;
}
