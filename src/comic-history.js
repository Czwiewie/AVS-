import {comicSpec, drawComicPage, comicPageAsset, comicPageBlob} from './comics.js';
import {sourceAt} from './scene.js';

export function createComicHistory({host,field,library,confirm,download,writeDetails,changed,insert,context,historyFilter=()=>({})}) {
    const {document,Option,URL} = host;
    const limit = 24;
    const covers = [];
    let offset = 0, current, page = 0, loadVersion = 0, paintVersion = 0, managing = false,searchTimer,pendingFilter=false;
    const modal = () => field('comicLibrary');
    const status = text => { field('comicHistoryStatus').textContent = text; };
    function releaseCovers() {
        for (const url of covers.splice(0)) URL.revokeObjectURL(url);
    }
    function panelRange() {
        const spec = comicSpec(current.record.layout,current.record.pages);
        const start = page*spec.cells.length;
        return {spec,start,panels:current.record.panels.slice(start,start+spec.cells.length)};
    }
    function showMetadata() {
        const {panels} = panelRange();
        const panel = panels[Number(field('comicHistoryPanel').value)];
        const previous = field('comicHistoryVersion').value === 'previous';
        field('comicHistoryParams').replaceChildren();
        const prompt = field('comicHistoryPrompt');
        const data = previous ? panel?.previousGeneration : panel?.generation;
        if (!panel?.imageId) prompt.textContent = '这格还没有生成。';
        else if (!data) prompt.textContent = '这格由旧版生成，当时没有保存实际生图请求。\n\n分镜画面描述\n'+(panel.scene?.base ?? '—');
        else writeDetails(data,field('comicHistoryParams'),prompt);
    }
    async function pageCanvas(saved,number) {
        const canvas = document.createElement('canvas');
        const spec = comicSpec(saved.record.layout,saved.record.pages);
        await drawComicPage(host,canvas,spec,number,saved.record.panels,id=>library.getComicArt(id));
        return canvas;
    }
    function originalFloor(saved) {
        if (!context) return;
        try {
            const [key,,,text]=JSON.parse(saved.sourceKey);
            const index=saved.record.sourceIndex ?? JSON.parse(key)[3];
            if (!Number.isInteger(index)) return;
            const source=sourceAt(context(),index);
            if (source.key===key && source.text===text) return source.index;
        } catch { /* The user can choose a floor in the current chat. */ }
    }
    function showPage() {
        const saved = current, number = page, version = ++paintVersion;
        const {panels,start} = panelRange();
        const populated = panels.some(panel=>panel.imageId);
        field('comicHistoryDownload').disabled = !populated;
        field('comicHistoryInsert').disabled = !populated;
        field('comicHistoryClearPage').disabled = !populated;
        field('comicHistoryPanel').replaceChildren(...panels.map((panel,i)=>new Option(
            '第 '+(start+i+1)+' 格'+(panel.imageId ? '' : ' · 未生成'),String(i))));
        field('comicHistoryPanel').value = String(Math.max(0,panels.findIndex(panel=>panel.imageId)));
        chooseVersion();
        const target = field('comicHistoryCanvas');
        target.hidden = true;
        void pageCanvas(saved,number).then(canvas=>{
            if (!modal().open || version!==paintVersion) return;
            target.width = canvas.width;
            target.height = canvas.height;
            target.getContext('2d').drawImage(canvas,0,0);
            target.hidden = false;
        }).catch(error=>{ if (modal().open && version===paintVersion) status('读取漫画页失败 · '+error.message); });
    }
    function chooseVersion() {
        field('comicHistoryVersion').value = 'current';
        const panel = panelRange().panels[Number(field('comicHistoryPanel').value)];
        field('comicHistoryVersionLabel').hidden = !panel?.previousImageId;
        showMetadata();
    }
    function select(item,keepPage) {
        current = item;
        field('comicHistoryDetail').hidden = !item;
        field('comicFavorite').disabled=!item || managing;
        field('comicFavorite').textContent=item?.record?.favorite?'取消收藏':'收藏';
        if (!item) return;
        const {record} = item;
        const spec = comicSpec(record.layout,record.pages);
        if (!keepPage) page = Math.floor(record.panels.findIndex(panel=>panel.imageId)/spec.cells.length);
        field('comicHistoryPage').replaceChildren(...Array.from({length:record.pages},(_,i)=>
            new Option('第 '+(i+1)+' 页',String(i))));
        field('comicHistoryPage').value = String(page);
        field('comicHistoryName').value = record.title ?? '';
        showPage();
    }
    async function refresh() {
        const request = ++loadVersion;
        status('读取漫画库…');
        try {
            const {rows,more} = await library.listHistory('comic',offset,limit,historyFilter());
            if (!modal().open || request!==loadVersion) return;
            if (!rows.length && offset) { offset=Math.max(0,offset-limit); return refresh(); }
            const buttons = rows.map(item=>{
                const button = document.createElement('button');
                button.type = 'button';
                const thumb = document.createElement('img');
                thumb.alt = '';
                const label = document.createElement('span'), {record} = item;
                const count = record.panels.filter(panel=>panel.imageId).length;
                label.textContent = (record.title || '未命名漫画')+' · '+count+'/'+record.panels.length+' 格';
                button.title = item.date ? new Date(item.date).toLocaleString() : '旧版作品';
                button.append(thumb,label);
                button.onclick = () => {
                    if (managing) return;
                    select(item,false);
                    field('comicHistoryDetail').scrollIntoView({block:'start'});
                };
                const first = record.panels.find(panel=>panel.imageId);
                if (first) void library.getComicArt(first.imageId).then(blob=>{
                    if (!blob || !modal().open || request!==loadVersion) return;
                    const url = URL.createObjectURL(blob);
                    covers.push(url);
                    thumb.src = url;
                }).catch(()=>{});
                return button;
            });
            releaseCovers();
            field('comicHistoryCards').replaceChildren(...buttons);
            field('comicHistoryPrev').hidden = !offset;
            field('comicHistoryNext').hidden = !more;
            status(rows.length ? '选择漫画查看已保存的画格' : '还没有生成的漫画。');
            const keep = rows.find(item=>item.id===current?.id);
            select(keep ?? rows[0],!!keep);
        } catch (error) {
            if (modal().open && request===loadVersion) status('无法打开漫画库 · '+error.message);
        }
    }
    async function manage(action) {
        if (!current || managing) return;
        managing = true;
        field('comicFavorite').disabled=true;
        try { await action(current); }
        catch(error) { if (modal().open) status(error.message); }
        finally {
            managing = false;field('comicFavorite').disabled=!current;
            if(pendingFilter){pendingFilter=false;offset=0;if(modal().open)void refresh();}
        }
    }
    function bind() {
        field('closeComicLibrary').onclick = () => modal().close();
        field('openComicLibrary').onclick = () => {
            offset=0;
            modal().showModal();
            void refresh();
        };
        modal().addEventListener('close',()=>{
            clearTimeout(searchTimer);
            pendingFilter=false;
            loadVersion++; paintVersion++;
            current=undefined;
            field('comicHistoryCards').replaceChildren();
            field('comicHistoryCanvas').width=0;
            releaseCovers();
        });
        field('comicHistoryPrev').onclick = () => { if (!managing) { offset=Math.max(0,offset-limit); void refresh(); } };
        field('comicHistoryNext').onclick = () => { if (!managing) { offset+=limit; void refresh(); } };
        const filterChanged=()=>{if(managing){pendingFilter=true;return;}clearTimeout(searchTimer);offset=0;void refresh();};
        for(const name of ['comicHistoryScope','comicHistorySearch','comicHistoryFavorites'])field(name).onchange=filterChanged;
        field('comicHistorySearch').oninput=()=>{
            clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(modal().open)filterChanged();},180);
        };
        field('comicFavorite').onclick=()=>manage(async saved=>{
            const favorite=!saved.record.favorite;
            await library.setFavorite('comic',saved.id,favorite);
            changed?.();await refresh();
            if(modal().open)status(favorite?'已收藏这部漫画。':'已取消收藏。');
        });
        field('comicHistoryPage').onchange = () => { page=Number(field('comicHistoryPage').value); showPage(); };
        field('comicHistoryPanel').onchange = chooseVersion;
        field('comicHistoryVersion').onchange = showMetadata;
        field('comicHistoryBack').onclick = () => field('comicHistoryCards').scrollIntoView({block:'start'});
        field('comicHistoryDownload').onclick = () => manage(async saved=>{
            const number = page;
            const spec=comicSpec(saved.record.layout,saved.record.pages);
            const blob=await comicPageBlob(host,spec,number,saved.record.panels,id=>library.getComicArt(id));
            const title = (saved.record.title || 'AVS-comic').replace(/[\\/:*?"<>|]/g,'_');
            download(blob,title+'-第'+(number+1)+'页.png');
        });
        field('comicHistoryInsert').onclick = () => manage(saved=>{
            const number=page, label=(saved.record.title || '漫画')+' · 第 '+(number+1)+' 页';
            const spec=comicSpec(saved.record.layout,saved.record.pages);
            insert({label,asset:comicPageAsset(saved.record,number,saved.id),floor:originalFloor(saved),
                load:()=>comicPageBlob(host,spec,number,saved.record.panels,id=>library.getComicArt(id))});
        });
        field('comicHistoryRename').onsubmit = event => {
            event.preventDefault();
            void manage(async saved=>{
                const name = field('comicHistoryName').value.trim();
                if (!name) throw Error('请输入漫画名称。');
                await library.renameComic(saved.id,name);
                changed();
                await refresh();
            });
        };
        field('comicHistoryClearPage').onclick = () => manage(async saved=>{
            const number = page, {spec} = panelRange();
            if (!await confirm('删除第 '+(number+1)+' 页现有画格及其出图记录？',
                {title:'删除本页画格',accept:'删除',danger:true})) return;
            await library.clearComicPage(saved.id,number,spec.cells.length);
            changed();
            await refresh();
        });
        field('comicHistoryDelete').onclick = () => manage(async saved=>{
            if (!await confirm('删除这部漫画的全部已生成画格及其出图记录？',
                {title:'删除漫画',accept:'删除',danger:true})) return;
            await library.dropComic(saved.id);
            changed();
            await refresh();
        });
    }
    return {bind,refresh,close() { clearTimeout(searchTimer);if (modal()?.open) modal().close(); releaseCovers(); }};
}
