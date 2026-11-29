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
            handle(transaction.objectStore(store), value => { result = value; });
            transaction.oncomplete = () => resolve(result);
            transaction.onabort = () => reject(transaction.error ?? Error('本机图库操作失败。'));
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
                next = {...record,revision:revision+1,historyId:record.historyId ?? current?.historyId ?? 'legacy:'+key,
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
    return {
        getComic: key => getRecord('comics',key),
        getComicArt: id => getRecord('comicArt',id),
        commitComic,
        listHistory(kind,offset=0,limit=24) {
            return operation(kind==='comic'?'comicHistory':'gallery','readonly',(store,result)=>{
                const rows = [];
                let skipped = !offset;
                const request = store.index('byDate').openCursor(null,'prev');
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor || rows.length>limit) return result({rows:rows.slice(0,limit),more:rows.length>limit});
                    if (!skipped) {
                        skipped = true;
                        cursor.advance(offset);
                        return;
                    }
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
            return operation('gallery', 'readwrite', store => store.put(record));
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
        close() { database?.then(db => db.close()).catch(() => {}); }
    };
}
