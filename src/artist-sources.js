import {MODELS} from './api.js';
import {ARTIST_NAME_LIMIT, readArtistString} from './anime-art.js';

export const ARTIST_SOURCES = {
    v45:{
        name:'NovelAI V4.5 画师串配方库',
        href:'https://github.com/2332239652/novelai-assistant/blob/master/artist-strings.md',
        note:'中文整串、权重及适用版本。'
    },
    v5:{
        name:'NovelAI V5 Full 画师串登记册',
        href:'https://github.com/2332239652/novelai-assistant/blob/master/v5-confirmed-artist-strings.md',
        note:'中文整串与作者记录的试画参数。'
    },
    gallery:{
        name:'TAGs · 画师标签图鉴',
        href:'https://tags.gallery/en/novelai-artists',
        note:'按画师名查标签，查看样图并复制标签。'
    },
    discord:{
        name:'NovelAI Discord 社区',
        href:'https://discord.gg/novelai',
        note:'交流区，可搜索 artist mix 或用户分享的生图提示词。'
    }
};

export function artistSourceFor(protocol,model) {
    if (protocol !== 'nai') return ARTIST_SOURCES.gallery;
    return model === MODELS[1] ? ARTIST_SOURCES.v5 : ARTIST_SOURCES.v45;
}

export function decodeArtistFile(filename,content) {
    const type = /\.(txt|json)$/i.exec(filename);
    if (!type) throw Error('请选择 TXT 或 JSON 画师串文件。');
    const raw = content.replace(/^\uFEFF/,'');
    if (type[1].toLowerCase()==='txt') {
        const title = filename.slice(0,-type[0].length).trim().slice(0,ARTIST_NAME_LIMIT);
        return readArtistString({name:title || '导入画师串',positive:raw});
    }
    let value;
    try { value = JSON.parse(raw); }
    catch { throw Error('画师串 JSON 格式不正确。'); }
    if (value && typeof value==='object' && !Array.isArray(value) && !Object.hasOwn(value,'positive')) {
        value = {...value,positive:value.prompt};
    }
    if (!value || Array.isArray(value) || typeof value.name!=='string' || typeof value.positive!=='string' ||
        (Object.hasOwn(value,'negative') && typeof value.negative!=='string')) {
        throw Error('画师串 JSON 须包含名称 name、正面词 positive（或 prompt）及可选负面词 negative，请查看使用说明中的文件示例。');
    }
    return readArtistString(value);
}
