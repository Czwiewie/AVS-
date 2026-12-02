import {artistTemplateInput, artistTemplateStatus} from './artist-template.js';

export function createEmbeddedStyleView({document,field,onClassify,onError,busy=()=>false}) {
    let current, revision=0;

    function render(style) {
        const previous=current;
        current=style;
        const token=++revision, prompt=style?.embeddedPrompt;
        const card=field('metadataCard'), parts=field('metadataParts');
        const positive=field('metadataPositive'), negative=field('metadataNegative'), params=field('metadataParams');
        parts.replaceChildren();
        positive.readOnly=negative.readOnly=true;
        positive.value=prompt?.positive ?? '';
        negative.value=prompt?.negative ?? '';
        params.textContent=style?.metadataParameters ? JSON.stringify(style.metadataParameters,null,2) : '';
        params.hidden=!params.textContent;
        card.hidden=!prompt;
        if (!prompt) {
            card.open=false;
            field('metadataStatus').textContent='';
            return;
        }
        const state=artistTemplateStatus(prompt);
        const messages={
            pending:'待分析。原图提示词按原文展示，分析后只保留画风并替换旧画面。',
            review:'待检查。请检查标出的片段，完成后才能使用内嵌画风。',
            ready:'已就绪。保留的画风按原文使用，旧画面随当前剧情替换。',
            raw:'原文模式。原图提示词中的旧人物与场景也会保留。'
        };
        field('metadataStatus').textContent=(style.metadataSource || 'PNG 内嵌资料')+' · '+(style.metadataImageOnly===true?'仅使用原图。内嵌原文已保存，完成分析后才能用于文字画风。':messages[state]);
        if (previous?.id!==style.id || state==='review') card.open=state==='review';
        if (!['ready','review'].includes(state)) return;
        const fragments=artistTemplateInput(prompt), controls=[];
        let changing=false;
        const lock=()=>{for (const select of controls) select.disabled=changing || busy();};
        for (const kind of ['positive','negative']) {
            for (const fragment of fragments[kind]) {
                const original=prompt.template.decisions[kind].find(row=>row.index===fragment.index)?.kind;
                const row=document.createElement('label'), caption=document.createElement('span');
                const source=document.createElement('pre'), select=document.createElement('select');
                caption.textContent=(kind==='positive'?'正面':'负面')+'片段 '+(fragment.index+1);
                source.className='studio-artist-fragment';
                source.textContent=fragment.text;
                select.dataset.lock='';
                for (const [value,label] of [['fixed','保留画风'],['scene','随剧情替换'],['review','待检查']]) {
                    const option=document.createElement('option');
                    option.value=value;
                    option.textContent=label;
                    select.append(option);
                }
                select.value=original;
                select.onchange=async()=>{
                    const requested=select.value;
                    if (token!==revision || current!==style || changing || busy()) {
                        select.value=original;
                        return;
                    }
                    changing=true;
                    lock();
                    try {
                        const updated=await onClassify(style,kind,fragment.index,requested);
                        if (token===revision) {
                            if (updated?.embeddedPrompt) render(updated);
                            else select.value=original;
                        }
                    } catch(error) {
                        if (token===revision) select.value=original;
                        onError(error);
                    } finally {
                        changing=false;
                        if (token===revision) lock();
                    }
                };
                controls.push(select);
                row.append(caption,source,select);
                parts.append(row);
            }
        }
        lock();
    }

    return {render};
}
