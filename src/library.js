function decodedSource(row,kind) {
    if (typeof row?.scope==='string') {
        try { const scope=JSON.parse(row.scope);if(Array.isArray(scope)&&scope.length===3)return scope; } catch {}
    }
    if (typeof row?.poster?.scope==='string') {
        try { return JSON.parse(row.poster.scope); } catch {}
    }
    try {
        const source=kind==='comic' ? JSON.parse(row.sourceKey)[0] : row.source;
        const parsed=JSON.parse(source);
        if(Array.isArray(parsed)&&parsed.length>=5)return parsed.slice(0,3);
    } catch {}
    return null;
}

export function historyMetadata(row,kind='image') {
    const record=kind==='comic'?row?.record:row;
    const scope=decodedSource(row,kind) ?? decodedSource(record,kind);
    return {id:row?.id,kind,scope:scope?JSON.stringify(scope):'',cardScope:scope?JSON.stringify(scope.slice(0,2)):'',
        cardKey:row?.cardKey || record?.cardKey || '',date:row?.date ?? record?.historyAt ?? 0,
        title:String(row?.title || record?.title || row?.poster?.name || ''),
        styleName:row?.styleName || record?.generationBaseline?.requestStyle?.name ||
            record?.panels?.find(panel=>panel.generation?.styleName)?.generation?.styleName || '',
        favorite:!!(row?.favorite || record?.favorite),inserted:!!(row?.inserted || record?.inserted),
        managed:row?.retentionManaged===true || record?.retentionManaged===true};
}

export function historyMatches(row,kind,filter={}) {
    const metadata=historyMetadata(row,kind);
    if (filter.scope && metadata.scope!==filter.scope) return false;
    if (filter.cardKey && metadata.cardKey) { if(metadata.cardKey!==filter.cardKey)return false; }
    else if(filter.cardScope) { if(metadata.cardScope!==filter.cardScope)return false; }
    else if(filter.cardKey) return false;
    if (filter.favorite && !metadata.favorite) return false;
    if (filter.styleName && metadata.styleName!==filter.styleName) return false;
    if (filter.from!=null && metadata.date<Number(filter.from)) return false;
    if (filter.to!=null && metadata.date>Number(filter.to)) return false;
    const query=String(filter.query || '').trim().toLocaleLowerCase();
    return !query || [metadata.title,metadata.styleName,row?.model,kind==='comic'?row?.record?.title:''].some(value=>String(value || '').toLocaleLowerCase().includes(query));
}

export function pictureLibrary(host, name) {
    const imageIds = comic => new Set((comic?.panels ?? []).flatMap(panel => [panel.imageId,panel.previousImageId]).filter(Boolean));
    const currentImages = comic => comic?.panels?.some(panel=>panel.imageId);
    const storedComic = (key,record) => ({id:record.historyId,sourceKey:key,date:record.historyAt,record});
    let database;
    function openDatabase() {
        database ??= new Promise((resolve, reject) => {
            const request = host.indexedDB.open(name, 5);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
                if (!db.objectStoreNames.contains('gallery')) {
                    db.createObjectStore('gallery', {keyPath:'id'}).createIndex('bySource', ['source', 'date', 'id']);
                }
                for (const name of ['identityImages','comics','comicArt']) {
                    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
                }
                const tx = request.transaction;
                const gallery = tx.objectStore('gallery');
                if (!gallery.indexNames.contains('byDate')) gallery.createIndex('byDate','date');
                if (!db.objectStoreNames.contains('comicHistory')) {
                    const history = db.createObjectStore('comicHistory',{keyPath:'id'});
                    history.createIndex('byDate','date');
                    const source = tx.objectStore('comics').openCursor();
                    source.onsuccess = () => {
                        const cursor = source.result;
                        if (!cursor) return;
                        if (currentImages(cursor.value)) {
                            const record = {...cursor.value,historyId:'legacy:'+cursor.primaryKey,historyAt:0};
                            history.put(storedComic(cursor.primaryKey,record));
                            cursor.update(record);
                        }
                        cursor.continue();
                    };
                    const legacy = tx.objectStore('images').openCursor();
                    legacy.onsuccess = () => {
                        const cursor = legacy.result;
                        if (!cursor) return;
                        if (cursor.value.blob && typeof cursor.primaryKey === 'string') {
                            const source = cursor.primaryKey;
                            let index = null;
                            try { index = JSON.parse(source)[3] ?? null; } catch {}
                            gallery.put({...cursor.value,id:'legacy-image:'+source,source,index,date:cursor.value.date || 0});
                            cursor.delete();
                        }
                        cursor.continue();
                    };
                }
            };
            request.onsuccess = () => {
                const db = request.result;
                db.onversionchange = () => { db.close(); database = undefined; };
                resolve(db);
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(Error('请刷新其它已打开的酒馆页面，再读取历史。'));
        }).catch(error => { database = undefined; throw error; });
        return database;
    }
    async function operation(store, mode, handle) {
        const db = await openDatabase();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(store, mode);
            let result;
            transaction.oncomplete = () => resolve(result);
            transaction.onabort = () => reject(transaction.error ?? Error('本机图库操作失败。'));
            try {handle(transaction.objectStore(store), value => { result = value; });}
            catch(error){try{transaction.abort();}catch{}reject(error);}
        });
    }
    const getRecord = (storeName,key) => operation(storeName,'readonly',(store,result) => {
        const request = store.get(key);
        request.onsuccess = () => result(request.result);
    });
    async function commitComic(key,record,revision,images) {
        const db = await openDatabase();
        return new Promise((resolve,reject) => {
            const transaction = db.transaction(['comics','comicArt','comicHistory'],'readwrite');
            const comics = transaction.objectStore('comics'), art = transaction.objectStore('comicArt');
            const history = transaction.objectStore('comicHistory');
            const read = comics.get(key);
            let next;
            let conflict = false;
            read.onsuccess = () => {
                const current = read.result;
                if ((current?.revision ?? 0) !== revision) {
                    conflict = true;
                    transaction.abort();
                    return;
                }
                next = {...record,retentionManaged:record.retentionManaged ?? (current?.historyId===record.historyId?current?.retentionManaged===true:true),revision:revision+1,historyId:record.historyId ?? current?.historyId ?? 'legacy:'+key,
                    historyAt:Date.now()};
                const keep = imageIds(next);
                // A new storyboard starts a new work. Earlier work retains its original images.
                if (current?.historyId === next.historyId || !currentImages(current)) {
                    for (const id of imageIds(current)) if (!keep.has(id)) art.delete(id);
                }
                for (const [id,blob] of images) if (keep.has(id)) art.put(blob,id);
                comics.put(next,key);
                if (currentImages(next)) history.put(storedComic(key,next));
                else history.delete(next.historyId);
            };
            transaction.oncomplete = () => resolve(next);
            transaction.onabort = () => {
                const error = conflict ? Error('此分镜已在另一个窗口修改。重新打开漫画可读取最新版。') :
                    transaction.error ?? Error('本机漫画保存失败。');
                if (conflict) error.comicConflict = true;
                reject(error);
            };
        });
    }
    async function editComicHistory(id,update) {
        const db = await openDatabase();
        return new Promise((resolve,reject)=>{
            const transaction = db.transaction(['comics','comicArt','comicHistory'],'readwrite');
            const comics = transaction.objectStore('comics'), art = transaction.objectStore('comicArt');
            const history = transaction.objectStore('comicHistory');
            const selected = history.get(id);
            selected.onsuccess = () => {
                const entry = selected.result;
                if (!entry) return;
                const active = comics.get(entry.sourceKey);
                active.onsuccess = () => {
                    const current = active.result;
                    const isCurrent = current?.historyId === id;
                    const original = isCurrent ? current : entry.record;
                    const edited = update(original);
                    const keep = imageIds(edited);
                    for (const imageId of imageIds(original)) if (!keep.has(imageId)) art.delete(imageId);
                    if (currentImages(edited)) history.put(storedComic(entry.sourceKey,edited));
                    else history.delete(id);
                    if (isCurrent) comics.put({...edited,revision:current.revision+1},entry.sourceKey);
                };
            };
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error ?? Error('漫画库操作失败。'));
        });
    }
    const clearArt = ({imageId,previousImageId,letterAreas,previousLetterAreas,generation,previousGeneration,...panel}) => panel;
    const scanStore=(storeName)=>operation(storeName,'readonly',(store,result)=>{
        const rows=[],request=store.openCursor();
        request.onsuccess=()=>{const cursor=request.result;if(!cursor)return result(rows);rows.push({key:cursor.primaryKey,value:cursor.value});cursor.continue();};
    });
    function updateGallery(id,changes) {
        return operation('gallery','readwrite',store=>{
            const request=store.get(id);request.onsuccess=()=>{if(request.result)store.put({...request.result,...changes});};
        });
    }
    async function cleanupHistory({before,kind='all',protectedAssets=[]}={}) {
        if (!Number.isFinite(Number(before)) || Number(before)<=0) throw Error('请选择有效的清理时间。');
        if (!['all','image','comic'].includes(kind)) throw Error('请选择有效的图库。');
        const protectedSet=new Set(protectedAssets);
        const safe=(row,type)=>{
            const m=historyMetadata(row,type),prefix=type==='image'?'image:':'comic:';
            return m.managed && m.date>0 && m.date<Number(before) && !m.favorite && !m.inserted &&
                ![...protectedSet].some(value=>value===prefix+m.id || value.startsWith(prefix+m.id+':'));
        };
        const db=await openDatabase();
        return new Promise((resolve,reject)=>{
            const tx=db.transaction(['gallery','comicHistory','comics','comicArt'],'readwrite');
            const stores=Object.fromEntries(['gallery','comicHistory','comics','comicArt'].map(key=>[key,tx.objectStore(key)]));
            const rows={},report={images:0,comics:0,bytes:0};let remaining=3;
            for(const name of ['gallery','comicHistory','comics']){
                rows[name]=[];const request=stores[name].openCursor();
                request.onsuccess=()=>{
                    const cursor=request.result;
                    if(cursor){rows[name].push({key:cursor.primaryKey,value:cursor.value});cursor.continue();return;}
                    if(--remaining) return;
                    const removed=new Set();
                    if(kind!=='comic') for(const {key,value} of rows.gallery) if(safe(value,'image')){
                        stores.gallery.delete(key);report.images++;report.bytes+=value.blob?.size || 0;
                    }
                    if(kind!=='image') for(const {key,value} of rows.comicHistory) if(safe(value,'comic')){
                        stores.comicHistory.delete(key);removed.add(value.id);report.comics++;
                    }
                    const keep=new Set(),candidates=new Set();
                    for(const {value} of rows.comicHistory){
                        for(const id of imageIds(value.record))(removed.has(value.id)?candidates:keep).add(id);
                    }
                    for(const {key,value} of rows.comics){
                        if(removed.has(value.historyId)) stores.comics.put({...value,revision:(value.revision??0)+1,panels:value.panels.map(clearArt)},key);
                        else for(const id of imageIds(value))keep.add(id);
                    }
                    for(const id of candidates) if(!keep.has(id)){
                        const read=stores.comicArt.get(id);read.onsuccess=()=>{report.bytes+=read.result?.size || 0;stores.comicArt.delete(id);};
                    }
                };
            }
            tx.oncomplete=()=>resolve(report);tx.onabort=()=>reject(tx.error || Error('清理失败，图库未改动。'));
        });
    }
    return {
        getComic: key => getRecord('comics',key),
        getComicArt: id => getRecord('comicArt',id),
        commitComic,
        listHistory(kind,offset=0,limit=24,filter={}) {
            return operation(kind==='comic'?'comicHistory':'gallery','readonly',(store,result)=>{
                const rows = [];
                let skipped = 0;
                const request = store.index('byDate').openCursor(null,'prev');
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor || rows.length>limit) return result({rows:rows.slice(0,limit),more:rows.length>limit});
                    if(!historyMatches(cursor.value,kind,filter)){cursor.continue();return;}
                    if(skipped<offset){skipped++;cursor.continue();return;}
                    rows.push(cursor.value);
                    cursor.continue();
                };
            });
        },
        renameComic(id,title) {
            return editComicHistory(id,record=>({...record,title}));
        },
        clearComicPage(id,page,cellCount) {
            return editComicHistory(id,record=>({...record,panels:record.panels.map((panel,index)=>
                Math.floor(index/cellCount)===page ? clearArt(panel) : panel)}));
        },
        dropComic(id) {
            return editComicHistory(id,record=>({...record,panels:record.panels.map(clearArt)}));
        },
        async list(source) {
            const rows = await operation('gallery', 'readonly', (store, result) => {
                const matches = [];
                const bounds = host.IDBKeyRange.bound([source.key, 0, ''], [source.key, Number.MAX_SAFE_INTEGER, '\uffff']);
                const request = store.index('bySource').openCursor(bounds, 'prev');
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor || matches.length >= 30) return result(matches);
                    if (cursor.value.text === source.text) matches.push(cursor.value);
                    cursor.continue();
                };
            });
            if (rows.length) return rows;
            const old = await operation('images', 'readonly', (store, result) => {
                const request = store.get(source.key);
                request.onsuccess = () => result(request.result);
            });
            return old?.blob && old.text === source.text ? [{...old, index:source.index}] : [];
        },
        add(record) {
            return operation('gallery', 'readwrite', store => store.put({...record,retentionManaged:true}));
        },
        getImage: id=>getRecord('gallery',id),
        setFavorite(kind,id,favorite){return kind==='comic'?editComicHistory(id,record=>({...record,favorite:!!favorite})):updateGallery(id,{favorite:!!favorite});},
        markInserted(kind,id,inserted=true){return kind==='comic'?editComicHistory(id,record=>({...record,inserted:!!inserted})):updateGallery(id,{inserted:!!inserted});},
        cleanupHistory,
        async storageSummary(){
            const [gallery,comics,art,references]=await Promise.all(['gallery','comicHistory','comicArt','identityImages'].map(scanStore));
            const bytes=rows=>rows.reduce((n,row)=>n+(row.value.blob?.size ?? row.value.size ?? 0),0);
            return {images:gallery.length,comics:comics.length,imageBytes:bytes(gallery),comicBytes:bytes(art),referenceBytes:bytes(references),
                bytes:bytes(gallery)+bytes(art)+bytes(references),favorites:gallery.filter(row=>historyMetadata(row.value).favorite).length+
                    comics.filter(row=>historyMetadata(row.value,'comic').favorite).length};
        },
        async listMetadata(kind='image'){return (await scanStore(kind==='comic'?'comicHistory':'gallery')).map(row=>historyMetadata(row.value,kind));},
        async putStyleImages(entries){
            if(!Array.isArray(entries)||entries.some(([id,blob])=>typeof id!=='string'||!blob||typeof blob.arrayBuffer!=='function'))throw Error('参考原图格式无效。');
            return operation('identityImages','readwrite',store=>{for(const [id,blob] of entries)store.put(blob,['style',id]);});
        },
        drop(id) {
            return operation('gallery', 'readwrite', store => store.delete(id));
        },
        renameImage(id,title) {
            return operation('gallery','readwrite',store=>{
                const read = store.get(id);
                read.onsuccess = () => { if (read.result) store.put({...read.result,title}); };
            });
        },
        getIdentityImage(key) {
            return operation('identityImages','readonly',(store, result) => {
                const request = store.get(key);
                request.onsuccess = () => result(request.result);
            });
        },
        putIdentityImage(key, image) {
            return operation('identityImages','readwrite',store => store.put(image,key));
        },
        dropIdentityImage(key) {
            return operation('identityImages','readwrite',store => store.delete(key));
        },
        getStyleImage(id) {
            return getRecord('identityImages',['style',id]);
        },
        putStyleImage(id,image) {
            return operation('identityImages','readwrite',store=>store.put(image,['style',id]));
        },
        removeStyleImage(id) {
            return operation('identityImages','readwrite',store=>store.delete(['style',id]));
        },
        close() { database?.then(db => db.close()).catch(() => {}); }
    };
}
