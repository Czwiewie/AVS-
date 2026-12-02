import {RECIPE_ROUTES, recipeRoute, snapshotRecipe, readRecipe, decodeRecipeFile, encodeRecipeFile, comparableRecipe} from './recipes.js';
import {comicPanelOptions,comicSpec} from './comics.js';
import {createComicView} from './comic-view.js';
import {createComicHistory} from './comic-history.js';
import {SHOT_FIELDS, SHOT_ROLE_FIELDS, SHOT_ACTION_FIELDS, SHOT_SIDES, SHOT_DEPTHS, SHOT_ROLE_LIMITS, normalizeShot} from './shots.js';
import {NAI_REFERENCE_DEFAULTS, prepareNaiPortrait,prepareNaiReference} from './nai-reference.js';
import {archiveScope} from './identity.js';
import {FANDOM_WORK_TYPES, adaptedDrawingCard, configuredFandomWorks, fandomCardKey, mergeFandomLooks, readDrawingCanon, scopeFandom} from './fandom.js';
import {sourceAt, prose, optionalLooks, priorContext, passageRanges, withPassage} from './scene.js';
import {MODELS, MODEL_NAMES, OFFICIAL_NAI, IMAGE_PATHS, STYLE_FIELDS, SAMPLERS, DRAW_DEFAULTS, knownNaiModel, isGptImageModel, endpoint, extractStyle, analyzeArtistTemplate, searchFandom, planScene, planComic, planPoster, rewriteScene, scanComicArt, generate, generatedImageInfo, drawOptions, compileImagePrompt, makeImageBody, makeImageRequest, identityImageLimit, supportsStyleImage, availableModels} from './api.js';
import {NATIVE_IMAGE_PROVIDERS, nativeImageOptions} from './image-providers.js';
import {pictureLibrary,historyMatches} from './library.js';
import {createAcademyFeedback} from './theme.js';
import {chatPresetManager, presetNames, visionPreset} from './presets.js';
import {workshopPanel, CANVASES} from './panel.js';
import {DRAW_BRIEF_FIELDS, readDrawBrief} from './planning.js';
import {DEFAULT_ART_LABEL, readArtistString, REFERENCE_TECHNIQUE_FIELDS} from './anime-art.js';
import {REFERENCE_SIGNATURE_FIELDS} from './style-analysis.js';
import {artistSourceFor, decodeArtistFile} from './artist-sources.js';
import {artistTemplateInput, artistTemplateStatus, setArtistTemplatePart} from './artist-template.js';
import {readImageMetadata} from './image-metadata.js';
import {createEmbeddedStyleView} from './embedded-style-view.js';
import {importComfyWorkflow, comfyWorkflowChoices, comfySeedBinding, validateComfyWorkflow, testComfyConnection, checkComfyWorkflow} from './comfyui.js';
import {createChatArtView} from './chat-art.js';
import {posterCharacters, posterCharacter, posterOptions} from './poster.js';
import {TASK_PRESETS, taskPresetText, requestPreview} from './task-presets.js';
import {createRevisionView} from './revision-view.js';
import {createStyleProfilesView} from './style-profiles-view.js';
import {createWorkQueue} from './work-queue.js';
import {createWorkQueueView} from './work-queue-view.js';
import {createAutomaticDrawing} from './automatic-drawing.js';
import {createStorageView} from './storage-view.js';
import {createComfyProfilesView} from './comfy-profiles-view.js';
import {applyComfyProfile,captureCurrentComfyProfile} from './comfy-profiles.js';
import {createInlineTools} from './inline-tools.js';
import {createImageEditor} from './image-editor.js';
import {makeInpaintRequest,inpaintSupport,prepareEditInstruction} from './inpaint.js';
import {createNaiVibeStore,prepareNaiVibes,applyNaiVibes,assertNaiVibeCompatible} from './nai-vibe.js';
import {createVibeView} from './vibe-view.js';
import {fingerprintReference} from './reference-image.js';
import {geminiImageTransport,geminiImagePath} from './image-providers.js';
import {createNaiStyleCache} from './nai-style-cache.js';

export function installStudio(host, owner, kind, css) {
    const {document, Option, MutationObserver, Image, URL} = host;
    const slot = '__AVS_ILLUSTRATION_STUDIO__', legacy = '__AVS_VISUAL_WORKSHOP_R2__', version = '1.3.9';
    const existing = host[slot];
    if (existing) {
        const order = version.localeCompare(existing.version ?? '', 'en', {numeric:true});
        if (order < 0 || (order === 0 && (existing.kind === 'extension' || existing.owner === owner))) return existing;
    }
    existing?.dispose();
    const previousBridge = host[legacy];
    const listeners = [];
    const localStyle = css ? document.createElement('style') : null;
    if (localStyle) { localStyle.textContent = css; document.head.append(localStyle); }
    const viewportStyle = document.createElement('style');
    document.head.append(viewportStyle);
    const viewport = host.visualViewport;
    function syncDialogViewport() {
        const width = viewport?.width || host.innerWidth;
        const height = viewport?.height || host.innerHeight;
        viewportStyle.textContent = ':root {'
            + '--avs-visible-top:' + (viewport?.offsetTop ?? 0) + 'px;'
            + '--avs-visible-left:' + (viewport?.offsetLeft ?? 0) + 'px;'
            + '--avs-visible-width:' + width + 'px;'
            + '--avs-visible-height:' + height + 'px;}';
    }
    syncDialogViewport();
    host.addEventListener('resize', syncDialogViewport);
    for (const name of ['resize','scroll']) viewport?.addEventListener(name, syncDialogViewport);
    listeners.push(() => {
        host.removeEventListener('resize', syncDialogViewport);
        for (const name of ['resize','scroll']) viewport?.removeEventListener(name, syncDialogViewport);
        viewportStyle.remove();
    });
    const id = 'avs-illustration-studio';
    const defaults = {visionBase:'https://api.openai.com/v1', visionModel:'', naiBase:OFFICIAL_NAI,
        comfyBase:'http://127.0.0.1:8188',comfyPromptMode:'tags',
        naiModel:MODELS[0], imageProvider:'official', otherProtocol:'openai', otherBase:'', otherModel:'', otherSize:'auto', otherReply:'default',
        grokBase:NATIVE_IMAGE_PROVIDERS.grok.base, grokModel:'grok-imagine-image-2.0', grokAspect:'2:3', grokResolution:'1K', grokQuality:'auto',
        geminiTransport:'interactions',geminiBase:NATIVE_IMAGE_PROVIDERS.gemini.base, geminiModel:'gemini-nano-banana-2.1', geminiAspect:'2:3', geminiResolution:'1K',
        seedreamBase:NATIVE_IMAGE_PROVIDERS.seedream.base,seedreamModel:'doubao-seedream-5-5-261028',seedreamAspect:'2:3',seedreamResolution:'2K',seedreamWatermark:'default',
        qwenBase:NATIVE_IMAGE_PROVIDERS.qwen.base,qwenModel:'qwen-image-3.0-pro',qwenAspect:'2:3',qwenResolution:'2K',
        minimaxBase:NATIVE_IMAGE_PROVIDERS.minimax.base,minimaxModel:'MiniMax-H3-Image',minimaxAspect:'2:3',minimaxResolution:'2K',minimaxWatermark:'default'};
    const nativeProtocols = Object.keys(NATIVE_IMAGE_PROVIDERS);
    const keyKinds = ['vision','nai','other','comfy',...nativeProtocols];
    const styleNames = {line:'线条',color:'色彩',light:'明暗与光照',rendering:'上色与材质',composition:'画面疏密'};
    const techniqueNames={face:'面部与脸型绘法',eyes:'眼睛、眼睑与睫毛绘法',hair:'头发绘法',skin:'肤色与肌肤绘法',fabric:'布料绘法',accessories:'配饰绘法'};
    const signatureNames={medium:'整体画法',shapeLanguage:'形状与简化方式',lineHierarchy:'线条轻重',shadowDesign:'阴影怎么画',highlightDesign:'高光怎么画',detailBudget:'细节疏密与省略'};
    const builtInPresets = [
        {id:'portrait', name:'剧情竖幅', draw:{width:832,height:1216}},
        {id:'landscape', name:'宽幅场景', draw:{width:1344,height:768}},
        {id:'draft', name:'快速构图', draw:{width:768,height:768,steps:16}},
    ];
    const pictures = pictureLibrary(host, id);
    const naiStyleCache=createNaiStyleCache({readImage:async imageId=>referenceBlob(await pictures.getStyleImage(imageId)),
        prepare:(blob,v5,options)=>prepareNaiReference(host,blob,v5,options),crypto:host.crypto});
    const feedback = createAcademyFeedback(host);
    const uniqueId = () => host.crypto.randomUUID?.() ?? Array.from(host.crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8,'0')).join('');
    const temporaryPictures = new Map();
    const fandomCache = new Map();
    let dialog, observer, entry, job, phase, activePage = 'draw', disposed = false, refreshVersion = 0;
    let previewUrl, historyUrl, detail, previewRow, rows = [], draftAnchor = null;
    let posterUrl, posterPreview, posterPeople = [], posterScope = '', posterRevision = 0;
    let historyRows = [], historyOffset = 0, historyVersion = 0, historyManaging = false;
    let pickedPassage, pickingSource, recovery, passageStart = -1;
    let briefSource, briefRetry;
    let lastNaiPortrait, draftStyle, draftReference, draftUserDirected = false, artistDraftTemplate, qualityTouched=false;
    const thumbnailUrls = [];
    const roleBindings = new WeakMap();
    const requestLog = {};
    let fandomFormCard,styleProfiles,workQueue,queueView,automatic,storageView,comfyProfiles,vibeStore,vibeView,imageEditor,inlineTools;
    let applyingProfile=false;
    const field = key => dialog.querySelector('[data-field="' + key + '"]');
    const text = key => field(key).value.trim();
    const checked = key => field(key).checked;
    const settings = () => (context().extensionSettings[id] ??= {...defaults});
    const save = () => context().saveSettingsDebounced();
    const embeddedView=createEmbeddedStyleView({document,field,busy:()=>!!job,onError:error=>notify(error.message,'warning'),
        onClassify:(style,part,index,kind)=>{
            const current=activeStyle();
            if (job || current?.id!==style.id || current.embeddedPrompt!==style.embeddedPrompt) throw Error('当前画风已变化，请重新检查。');
            const prepared=setArtistTemplatePart(current.embeddedPrompt,part,index,kind);
            return saveEmbeddedStyle(current,prepared);
        }});
    const revisions = createRevisionView({document,field,settings,save,run,
        cardKey:()=>fandomCardKey(context()),rewrite:rewriteSelected});
    const comicView = createComicView({
        host,field,library:pictures,uniqueId,
        isActive:() => dialog?.open && activePage === 'comic' && !disposed,
        busy:() => !!job,sceneSelection,matches,requestPlan:compileComic,renderImage:drawComicPanel,
        scanArt:scanComicPageArt,autoScan:()=>checked('comicAutoScan'),
        generationOptions:comicGenerationOptions,run,stage,status:setStatus,recoverPhase,openRevision:revisions.open,insert:chatArtOpen,
        confirm:feedback.confirm,download:downloadBlob
    });
    const chatArt = createChatArtView({host,field,context,busy:()=>!!job,uniqueId,confirm:feedback.confirm,onInserted:markInsertedArt});
    const comicHistory = createComicHistory({host,field,context,library:pictures,confirm:feedback.confirm,
        download:downloadBlob,writeDetails:writeImageDetails,changed:()=>comicView.invalidate(),insert:chatArt.open,
        historyFilter:()=>galleryFilter('comic')});
    function chatArtOpen(image) { return chatArt.open(image); }
    async function markInsertedArt(image) {
        try {
            const asset=image.asset ?? '';
            if (asset.startsWith('image:')) await pictures.markInserted('image',asset.slice(6));
            else if (asset.startsWith('comic:')) {
                const match=/^comic:(.*):\d+:[\da-f]+$/.exec(asset);
                if (match) await pictures.markInserted('comic',match[1]);
            }
        } catch(error) {
            settings().storagePreferences={...settings().storagePreferences,retentionDays:0};save();
            void storageView?.refresh();
            throw Error('正文已保存，但图库保护标记失败，已关闭自动清理。'+error.message);
        }
    }
    function setStatus(message, level = 'info') {
        field('status').textContent = message;
        field('status').dataset.level = level;
    }
    function context() {
        const current = host.SillyTavern?.getContext?.();
        if (!current) throw Error('酒馆页面尚未就绪，请等待聊天加载。');
        return current;
    }
    function notify(message, type = 'success') {
        setStatus(message, type);
        if (checked('toasts')) feedback.notice(message, type, 'AVS 视觉工坊');
    }
    function stage(name, complete = null, total = 1) {
        phase = name;
        field('progressBox').hidden = false;
        field('progressText').textContent = name;
        field('progress').max = total;
        if (complete === null) field('progress').removeAttribute('value');
        else field('progress').value = complete;
    }

    function keyStorage(storageName) {
        const fallback = new Map();
        return {
            get(key) { try { return host[storageName].getItem(key) ?? fallback.get(key); } catch { return fallback.get(key); } },
            set(key, value) {
                try {
                    if (value) host[storageName].setItem(key, value);
                    else host[storageName].removeItem(key);
                    fallback.delete(key);
                } catch {
                    if (value) fallback.set(key, value);
                    else fallback.delete(key);
                }
            }
        };
    }
    const sessionKeys = keyStorage('sessionStorage'), rememberedKeys = keyStorage('localStorage');
    const keyId = (kind, url) => id + '|' + kind + '|' + url.trim();
    function readKey(kind, url) {
        const name = keyId(kind, url);
        return sessionKeys.get(name) || rememberedKeys.get(name) || '';
    }
    function writeKey(kind, url, key) {
        const name = keyId(kind, url);
        sessionKeys.set(name,key);
        rememberedKeys.set(name,checked('remember') ? key : '');
    }
    function migrateImageConnection(stored) {
        if (stored.imageProvider || !stored.naiBase) return;
        let official = false;
        try { official = new URL(stored.naiBase).origin === OFFICIAL_NAI; } catch { /* Keep the prior address for editing. */ }
        if (stored.naiBase === OFFICIAL_NAI) return;
        const old = keyId('nai',stored.naiBase);
        if (!official) {
            stored.imageProvider = 'other';
            stored.otherProtocol = 'nai';
            stored.otherBase = stored.naiBase;
            stored.otherModel = stored.naiModel || MODELS[0];
        }
        const next = official ? keyId('nai', OFFICIAL_NAI) : keyId('other', stored.otherBase);
        if (!sessionKeys.get(next)) sessionKeys.set(next, sessionKeys.get(old) || '');
        if (!rememberedKeys.get(next)) rememberedKeys.set(next, rememberedKeys.get(old) || '');
        stored.naiBase = OFFICIAL_NAI;
        save();
    }
    function currentProtocol() {
        const provider=text('imageProvider');
        return provider==='other' ? text('otherProtocol') || 'openai' : provider==='comfy' ? 'comfy' : 'nai';
    }
    function thirdPartyNaiModel() {
        if (text('imageProvider') === 'other' && !nativeProtocols.includes(currentProtocol())) return knownNaiModel(text('otherModel'));
    }
    function selectedNaiModel() {
        return thirdPartyNaiModel() ?? text('naiModel');
    }
    function selectNaiModel(model) {
        if (!MODELS.includes(model) || model === selectedNaiModel()) return;
        const stored = settings();
        if (thirdPartyNaiModel()) {
            field('otherModel').value = model;
            if (stored.imageProvider === 'other' && stored.otherBase === text('otherBase') &&
                stored.otherProtocol === currentProtocol()) stored.otherModel = model;
        } else {
            field('naiModel').value = model;
            stored.naiModel = model;
        }
        save();
        syncImageFields();
    }
    function syncImageFields() {
        const other = text('imageProvider') === 'other';
        const protocol = currentProtocol(), native = nativeProtocols.includes(protocol);
        const generic = other && protocol === 'openai';
        const nai = protocol === 'nai';
        const comfy = protocol === 'comfy';
        const explicitModel = thirdPartyNaiModel();
        field('officialConnection').hidden = other || comfy;
        field('comfyConnection').hidden = !comfy;
        field('expertRecipeBox').hidden = comfy;
        field('otherConnection').hidden = !other;
        field('compatibleConnection').hidden = native;
        for (const kind of nativeProtocols) field(kind + 'Connection').hidden = protocol !== kind;
        field('minimaxWatermarkRow').hidden=protocol!=='minimax' || !nativeImageOptions('minimax',text('minimaxModel')).watermark;
        if (!nativeImageOptions('minimax',text('minimaxModel')).watermark) field('minimaxWatermark').value='default';
        if (native) {
            const allowed = nativeImageOptions(protocol,text(protocol + 'Model'));
            for (const [suffix, values] of [['Aspect',allowed.aspects],['Resolution',allowed.resolutions]]) {
                const name = protocol + suffix, select = field(name), current = text(name);
                select.replaceChildren(...values.map(value => new Option(value === 'auto' ? '自动' : value,value)));
                select.value = values.includes(current) ? current : values.includes(defaults[name])?defaults[name]:values[0];
            }
            field('grokQualityRow').hidden = protocol !== 'grok' || !allowed.qualities.length;
        }
        field('otherSizeRow').hidden = !generic;
        syncOtherReferenceMode();
        const gptImage = generic && isGptImageModel(text('otherModel'));
        field('otherReplyRow').hidden = !generic || gptImage;
        field('gptReplyNote').hidden = !gptImage;
        field('naiModelRow').hidden = !nai && !explicitModel;
        field('naiModelLabel').textContent = other && !explicitModel ? 'NovelAI 参数格式' : '生图模型';
        const selected = selectedNaiModel();
        for (const button of dialog.querySelectorAll('[data-nai-model]')) {
            button.setAttribute('aria-pressed', String(button.dataset.naiModel === selected));
        }
        field('canvasRow').hidden = !nai;
        field('seedRow').hidden = !nai && !comfy;
        field('naiReferencePanel').hidden = !nai || other && !naiRelayApproved(text('otherBase'));
        field('naiRelayReferenceRow').hidden=!nai || !other;
        field('naiRelayReference').checked=naiRelayApproved(text('otherBase'));
        field('naiRelayReference').disabled=!!job || !naiRelayBase();
        field('naiReference45').hidden = selected !== MODELS[0];
        field('naiReference5').hidden = selected !== MODELS[1];
        for (const detail of dialog.querySelectorAll('[data-nai-only]')) detail.hidden = !nai;
        field('otherDraw').hidden = !other && !comfy;
        field('otherDraw').textContent = comfy ? 'ComfyUI · '+(settings().comfyWorkflow?.name || '请在「连接」导入工作流') : other
            ? (native ? modelLabel(text(protocol + 'Model')) + ' · ' + text(protocol + 'Aspect') + ' · ' + text(protocol + 'Resolution')
                : '其它生图 API · ' + (text('otherModel') || '请在连接页选择模型') +
                    (generic ? ' · 画幅：' + (text('otherSize') === 'auto' ? '自动' : text('otherSize')) : ''))
            : '';
        drawLabels();
        syncRecipes();
        syncArtistChoice();
        vibeView?.describe();
    }
    function readConnections({vision = false, image = false, persist = false} = {}) {
        const stored = settings();
        const connection = Object.fromEntries(Object.keys(defaults).map(key => [key, text(key)]));
        const other = connection.imageProvider === 'other';
        for (const kind of keyKinds) connection[kind + 'Key'] = text(kind + 'Key');
        connection.taskPresets = {...stored.taskPresets};
        const traceScope=archiveScope(context());
        connection.onRequest = (type,path,body)=>{
            if (disposed || traceScope!==archiveScope(context())) return;
            const secrets=keyKinds.map(kind=>connection[kind+'Key']).filter(Boolean);
            requestLog[type] = path + '\n' + JSON.stringify(requestPreview(body,secrets),null,2).slice(0,120000);
            showRequestPreview();
        };
        connection.imageProtocol = currentProtocol();
        connection.artistString = currentArtist();
        const imageKind = connection.imageProtocol==='comfy' || nativeProtocols.includes(connection.imageProtocol) ?
            connection.imageProtocol : other ? 'other' : 'nai';
        connection.imageBase = connection[imageKind + 'Base'];
        connection.imageKey = connection[imageKind + 'Key'];
        connection.imageModel = connection[imageKind + 'Model'];
        if (imageKind==='comfy') {
            connection.comfyWorkflow = settings().comfyWorkflow;
            connection.imageModel = connection.comfyWorkflow?.name;
        }
        if (vision || (persist && connection.visionBase)) endpoint(connection.visionBase,'/chat/completions');
        if (image || (persist && connection.imageBase)) endpoint(connection.imageBase,connection.imageProtocol==='gemini'?geminiImagePath(connection):IMAGE_PATHS[connection.imageProtocol]);
        if (vision && checked('useVisionPreset')) {
            const ctx = context();
            connection.promptPreset = visionPreset(chatPresetManager(ctx), text('visionPresetName'), ctx);
        }
        if (persist) {
            for (const kind of keyKinds) {
                const base = kind + 'Base';
                const oldKey = keyId(kind, stored[base] || defaults[base]);
                if (oldKey !== keyId(kind,connection[base])) {
                    sessionKeys.set(oldKey,''); rememberedKeys.set(oldKey,'');
                }
                writeKey(kind,connection[base],connection[kind + 'Key']);
            }
            for (const key of Object.keys(defaults)) stored[key] = connection[key];
            stored.preferences = {contextCount:Number(text('contextCount')), useArchive:checked('useArchive'), toasts:checked('toasts')};
            stored.useVisionPreset = checked('useVisionPreset');
            stored.visionPresetName = text('visionPresetName');
            save();
        }
        connection.naiModel = selectedNaiModel();
        connection.naiReference = readNaiReference();
        connection.naiReferenceRelay=connection.imageProtocol==='nai' && other && naiRelayApproved(connection.imageBase);
        connection.openaiReferenceMode=readOpenAIReferenceMode(connection.imageBase,connection.imageModel);
        connection.referenceSettings=referenceSnapshot(selectedDrawingStyle(),connection);
        return connection;
    }
    async function chooseVisionPreset() {
        const choices = presetNames(chatPresetManager(context()));
        if (!choices.length) throw Error('酒馆暂未提供可读的对话补全预设。');
        const name = await feedback.choose('选择对话补全预设',choices,text('visionPresetName'));
        if (name === null || disposed) return;
        field('visionPresetName').value = name;
        settings().visionPresetName = name;
        settings().useVisionPreset = true;
        save();
        setStatus('已使用预设：' + name);
    }
    function savedStyles() {
        const saved = settings();
        if (!Array.isArray(saved.styles)) {
            saved.styles = saved.style ? [{id:'previous', name:saved.styleName || '之前的参考画风', ...saved.style}] : [];
            saved.selectedStyle = saved.styles[0]?.id || '';
            save();
        }
        return saved.styles;
    }
    function activeStyle() { return savedStyles().find(style => style.id === settings().selectedStyle); }
    const comfyFields = {positive:'comfyPositive',negative:'comfyNegative',output:'comfyOutput',seed:'comfySeed'};
    function showComfyWorkflow(workflow) {
        field('comfyCheckStatus').textContent='';
        field('comfyBindings').hidden = !workflow;
        field('comfyDelete').disabled = !!job || !workflow;
        field('comfyStatus').textContent = workflow ? workflow.name+' · '+Object.keys(workflow.graph).length+' 个节点 · 已自动保存' :
            '请在 ComfyUI 导出 API 格式 JSON。尺寸、采样器和模型使用工作流中的设置。';
        if (!workflow) {
            for (const name of Object.values(comfyFields)) field(name).replaceChildren();
            return;
        }
        const choices=comfyWorkflowChoices(workflow);
        if (!Object.hasOwn(workflow,'seed')) {
            const seeded={...workflow,seed:comfySeedBinding(workflow)};
            if (settings().comfyWorkflow===workflow) {settings().comfyWorkflow=seeded;save();}
            workflow=seeded;
        }
        const options={positive:choices.positive,negative:choices.negative,output:choices.outputs,seed:choices.seeds};
        const defaults={positive:'请选择正面节点',negative:'沿用工作流',output:'自动读取回图',seed:'沿用各节点原种子'};
        for (const [key,name] of Object.entries(comfyFields)) {
            const select=field(name);
            select.replaceChildren(new Option(defaults[key],''),...options[key].map(row=>new Option(row.label,row.id)));
            select.value=workflow[key] ?? '';
        }
        if (!workflow.positive) field('comfyBindings').open=true;
    }
    async function importComfyFile(file) {
        if (file.size>2*1024*1024) throw Error('工作流 JSON 超过 2 MiB。');
        const workflow=importComfyWorkflow(await file.text(),file.name.replace(/\.json$/i,''));
        if (disposed || !dialog.open) return;
        settings().comfyWorkflow=workflow;
        save();
        showComfyWorkflow(workflow);
        syncImageFields();
        comfyProfiles?.captureCurrent();
        setStatus(workflow.positive ? '工作流已导入。' : '工作流已导入，请选择正面提示词节点。');
    }
    const savedArtists = () => Array.isArray(settings().artistStrings) ? settings().artistStrings : [];
    const findArtist = id => savedArtists().find(artist=>artist.id===id);
    const currentArtist = () => findArtist(settings().artistByProtocol?.[currentProtocol()]);
    const editedArtist = () => findArtist(text('artistEdit'));
    function activeArtistStyle() {
        const artist = currentArtist();
        return artist ? {name:artist.name,artist} : null;
    }
    function syncArtistChoice() {
        const select = field('artistChoice'), effective = chosenArtStyle(), artist = effective?.artist, protocol = currentProtocol();
        select.replaceChildren(new Option('关闭 · 使用当前画风',''),...savedArtists().map(row=>new Option(row.name,row.id)),
            ...(artist && !findArtist(artist.id) ? [new Option('历史画师串 · '+artist.name,artist.id)] : []));
        select.value = artist?.id ?? '';
        const source = artistSourceFor(protocol,selectedNaiModel()), browse = field('artistBrowse');
        browse.href = source.href;
        browse.title = '在新标签页打开' + source.name;
        browse.setAttribute('aria-label','选择画师串，在新标签页打开'+source.name);
        const baseLabel = effective?.artist ? '画师串「'+effective.artist.name+'」' :
            effective?.reference ? '参考画风「'+effective.name+'」' :
            DEFAULT_ART_LABEL+(effective?.name ? ' · 配方光色「'+effective.name+'」' : '');
        const extra=protocol==='nai' && selectedNaiModel()===MODELS[0] && !artist?vibeView?.summary?.():null;
        const label=extra?baseLabel+(vibeView.describe()===false?'；氛围参考组合不可用：':' ＋氛围参考（混合）：')+
            extra.names.slice(0,2).join('、')+(extra.count>2?' 等 '+extra.count+' 条':''):baseLabel;
        field('defaultArtNote').hidden = !!artist;
        field('defaultArtNote').textContent = label;
        field('styleStatus').textContent = '当前生效 · '+label;
        field('sendNaiStyleRow').hidden = !!artist || protocol!=='nai' || !effective?.imageId;
        field('sendStyleOriginalRow').hidden=!!artist || protocol==='nai' || protocol==='comfy' || !effective?.imageId;
        field('naiStyleOptions').hidden = !!artist || protocol!=='nai' || !effective?.imageId;
        field('naiStyle45').hidden = selectedNaiModel()===MODELS[1];
        field('naiStyle5').hidden = selectedNaiModel()!==MODELS[1];
        describeReferenceTransport(effective);
        const note = field('artistModeNote');
        note.hidden = !artist;
        field('applyStyleGroup').hidden = !!artist;
        const templateState=artist && artistTemplateStatus({...artist,mode:artist.mode==='raw'?'raw':'adaptive'});
        note.textContent = (templateState==='raw' ? '使用原串，旧画面内容会保留。' :
            templateState==='ready' ? '固定画风已锁定，人物与场景随正文替换。' :
            templateState==='review' ? '有画师串片段需要检查，尚未用于出图。' : '首次使用将自动分析画师串中的画风与旧画面。') +
            (protocol==='nai' ? ' NovelAI 自动质量标签暂停。' : '');
    }
    function setArtistChoice(id) {
        if (draftReference?.history) { draftStyle=undefined; draftReference=undefined; }
        (settings().artistByProtocol ??= {})[currentProtocol()] = id;
        save();
        syncArtistChoice();
        if (!applyingProfile) void styleProfiles?.selectionChanged();
    }
    function showArtistEditor(id,draft) {
        const artist = findArtist(id), select = field('artistEdit');
        select.replaceChildren(new Option('新建画师串',''),...savedArtists().map(row=>new Option(row.name,row.id)));
        select.value = artist?.id ?? '';
        for (const [name,key] of [['artistName','name'],['artistPositive','positive'],['artistNegative','negative']]) {
            field(name).value = (draft ?? artist)?.[key] ?? '';
        }
        const value=draft ?? artist;
        field('artistAdaptive').checked = value?.mode!=='raw';
        artistDraftTemplate=value?.template;
        showArtistTemplate(value);
        syncArtistEditorButtons();
    }
    function artistEditorValue() {
        return {...readArtistString({name:text('artistName'),positive:field('artistPositive').value,negative:field('artistNegative').value}),
            mode:checked('artistAdaptive')?'adaptive':'raw',...(artistDraftTemplate ? {template:artistDraftTemplate}: {})};
    }
    function sameArtistText(a,b) {
        return !!a && !!b && a.positive===b.positive && (a.negative || '')===(b.negative || '') &&
            (a.mode==='raw')===(b.mode==='raw');
    }
    function showArtistTemplate(artist) {
        const value=artist && {...artist,mode:artist.mode==='raw'?'raw':'adaptive'};
        const state=value ? artistTemplateStatus(value) : 'pending';
        const status=field('artistTemplateStatus'), details=field('artistTemplateDetails'), rows=field('artistTemplateParts');
        rows.replaceChildren();
        const messages={raw:'直接使用原串，系统不会替换其中已有的人物和场景。',
            pending:'尚未分析，保存后首次使用会自动分析；修改正面或负面原文后重新分析。',
            review:'存在待检查片段，或没有可锁定的正面画风。请检查后再出图。',
            ready:'分析已就绪。固定画风按原文保留，旧画面片段随正文替换。'};
        status.textContent=messages[state];
        details.hidden=!['ready','review'].includes(state);
        if (details.hidden) return;
        details.open=state==='review';
        const fragments=artistTemplateInput(value);
        for (const kind of ['positive','negative']) {
            for (const fragment of fragments[kind]) {
                const choice=value.template.decisions[kind].find(row=>row.index===fragment.index)?.kind;
                const row=document.createElement('label'), caption=document.createElement('span'), source=document.createElement('pre');
                caption.textContent=(kind==='positive'?'正面':'负面')+'片段 '+(fragment.index+1);
                source.className='studio-artist-fragment';
                source.textContent=fragment.text;
                const select=document.createElement('select');
                select.dataset.lock='';
                select.disabled=!!job;
                select.replaceChildren(new Option('保留画风','fixed'),new Option('随剧情替换','scene'),new Option('待检查','review'));
                select.value=choice;
                select.onchange=()=>{
                    let current;
                    try {current=artistEditorValue();} catch {return;}
                    if (!sameArtistText(current,value) || current.template!==value.template) return;
                    let updated;
                    try {updated=setArtistTemplatePart(current,kind,fragment.index,select.value);}
                    catch(error) {notify(error.message,'warning'); showArtistTemplate(current); return;}
                    artistDraftTemplate=updated.template;
                    const saved=editedArtist();
                    if (sameArtistText(saved,updated)) {
                        settings().artistStrings=savedArtists().map(entry=>entry.id===saved.id?{...entry,mode:updated.mode,template:updated.template}:entry);
                        save(); syncArtistChoice();
                    }
                    showArtistTemplate(updated);
                };
                row.append(caption,source,select); rows.append(row);
            }
        }
    }
    function persistArtistTemplate(artist,prepared) {
        const saved=findArtist(artist.id);
        if (!sameArtistText(saved,artist)) return;
        settings().artistStrings=savedArtists().map(entry=>entry.id===artist.id?{...entry,mode:prepared.mode,template:prepared.template}:entry);
        save();
        if (text('artistEdit')===artist.id && field('artistPositive').value===artist.positive && field('artistNegative').value===(artist.negative || '')) {
            artistDraftTemplate=prepared.template;
            showArtistTemplate(prepared);
        }
        syncArtistChoice();
    }
    async function prepareArtist(connection,signal,reference=chosenArtStyle()) {
        const artist=reference?.artist,existing=connection.artistString;
        connection.referenceStyle=!!reference?.reference && !artist;
        if (!artist) { delete connection.artistString;await prepareEmbeddedReference(reference,connection,signal);return; }
        let prepared={...artist,mode:artist.mode==='raw'?'raw':'adaptive'};
        if(artistTemplateStatus(prepared)==='pending' && existing?.id===artist.id && sameArtistText(existing,artist) &&
            existing.mode===prepared.mode && artistTemplateStatus(existing)==='ready')prepared=existing;
        if (artistTemplateStatus(prepared)==='pending') {
            if (!connection.visionModel || !connection.visionKey) throw Error('自动适配画师串需要视觉提示词 API。请配置连接，或在画师串管理中关闭自动替换后直接使用原串。');
            stage('分析画师串中的固定画风和旧画面');
            prepared=await analyzeArtistTemplate(connection,connection.visionKey,prepared,signal);
            signal.throwIfAborted();
            if (disposed) throw Error('工坊已关闭。');
            persistArtistTemplate(artist,prepared);
        }
        if (artistTemplateStatus(prepared)==='review') {
            showArtistEditor(artist.id);
            go('styles');
            field('artistTemplateDetails').open=true;
            throw Error('画师串有混合或不确定的片段。请在「查看保留与替换的片段」中检查后再出图。');
        }
        connection.artistString=prepared;
    }
    async function analyzeArtistEditor(signal) {
        const artist=artistEditorValue(), selected=text('artistEdit');
        const connection=readConnections({vision:true});
        if (artist.mode==='raw') throw Error('请先开启自动替换，再分析画师串。');
        if (!connection.visionModel || !connection.visionKey) throw Error('请先配置视觉提示词 API。');
        stage('分析画师串中的固定画风和旧画面');
        const prepared=await analyzeArtistTemplate(connection,connection.visionKey,artist,signal);
        signal.throwIfAborted();
        if (disposed || !dialog.open || selected!==text('artistEdit') || !sameArtistText(artist,artistEditorValue())) return;
        artistDraftTemplate=prepared.template;
        const saved=findArtist(selected);
        if (sameArtistText(saved,prepared)) persistArtistTemplate(saved,prepared);
        showArtistTemplate(prepared);
        setStatus(artistTemplateStatus(prepared)==='ready'?'画师串分析完成。未保存的原文修改请点击保存。':'分析完成，请检查标出的片段。');
    }
    function syncArtistEditorButtons() {
        for (const key of ['artistUpdate','artistDelete']) field(key).disabled = !!job || !editedArtist();
    }
    function saveArtist(replace) {
        const data = artistEditorValue();
        const existing = replace ? editedArtist() : null;
        if (replace && !existing) throw Error('请先选择要更新的画师串。');
        const entry = {...data,id:existing?.id ?? uniqueId()};
        settings().artistStrings = existing ? savedArtists().map(row=>row.id===entry.id ? entry : row) : [...savedArtists(),entry];
        if (existing) {
            save();
            syncArtistChoice();
        } else setArtistChoice(entry.id);
        showArtistEditor(entry.id);
        setStatus(existing ? '已更新画师串。' : '已保存并启用「'+entry.name+'」。');
    }
    async function deleteArtist() {
        const entry = editedArtist();
        if (!entry || !await feedback.confirm('删除画师串「'+entry.name+'」？',{title:'删除画师串',accept:'删除',danger:true})) return;
        const saved = settings();
        saved.artistStrings = savedArtists().filter(row=>row.id!==entry.id);
        for (const [protocol,id] of Object.entries(saved.artistByProtocol ?? {})) {
            if (id===entry.id) delete saved.artistByProtocol[protocol];
        }
        save();
        syncArtistChoice();
        showArtistEditor();
        setStatus('已删除画师串。');
    }
    const activeRecipeRoute = () => recipeRoute({imageProtocol:currentProtocol(),imageProvider:text('imageProvider')});
    function drawingStyle() {
        const selected=activeStyle();
        if(selected?.reference || selected?.artist)return selected;
        const accents = settings().recipeAccents ?? {};
        const route = activeRecipeRoute();
        return Object.hasOwn(accents,route) ? accents[route] : selected;
    }
    function clearRecipeStyle() {
        const saved = settings();
        if (saved.recipeAccents) delete saved.recipeAccents[activeRecipeRoute()];
    }
    function selectStyle(id = '') {
        if(settings().artistByProtocol)delete settings().artistByProtocol[currentProtocol()];
        draftStyle = undefined;
        draftReference = undefined;
        clearRecipeStyle();
        settings().selectedStyle = id;
        field('applyStyle').checked = true;
        save();
        populateStyles();
        if (!applyingProfile) void styleProfiles?.selectionChanged();
    }
    function populateStyles() {
        const styles = savedStyles(), selected = activeStyle();
        const options = [new Option(DEFAULT_ART_LABEL,''), ...styles.map(style => new Option(style.name, style.id))];
        field('styles').replaceChildren(...options);
        field('styles').value = selected?.id || '';
        field('styleName').value = selected?.name || '';
        field('stylePositive').value = selected?.positive || '';
        field('styleNegative').value = selected?.negative || '';
        field('styleUpdate').disabled = !selected || !!job;
        field('styleRemove').disabled = !selected || !!job;
        field('styleReanalyze').disabled = !selected?.imageId || !!job;
        for (const key of STYLE_FIELDS) field('style-' + key).value = selected?.[key] || '';
        for (const key of REFERENCE_TECHNIQUE_FIELDS) field('technique-'+key).value=selected?.techniques?.[key] || '';
        for (const key of REFERENCE_SIGNATURE_FIELDS) field('signature-'+key).value=selected?.signature?.[key] || '';
        field('styleAvoid').value=Array.isArray(selected?.avoid)?selected.avoid.join('\n'):'';
        const effective = chosenArtStyle(),reference=effective?.reference?effective:selected;
        const snapshot=effective===draftStyle?draftReference?.referenceSettings:undefined;
        setNaiStyleOptions(snapshot?.naiStyleReference ?? reference?.naiStyleReference ?? {},snapshot?.sendOriginal ?? reference?.naiStyleReference?.enabled ?? settings().sendNaiStyle===true);
        field('sendStyleOriginal').checked=snapshot?.sendOriginal ?? reference?.sendOriginal!==false;
        field('styleLink').textContent = effective ? '画风 · ' + effective.name : '选择或上传画风';
        embeddedView.render(selected);
        syncArtistChoice();
    }
    function describeReferenceTransport(style,requestConnection) {
        const output=field('referenceTransport');
        output.hidden=!style?.reference;
        if (output.hidden) return;
        const connection=requestConnection ?? applyDraftReference(readConnections(),style);
        const source=styleSourceLabel(style);
        output.textContent=!style.imageId ? '参考方式 · '+source+'，没有可发送的原图。' :
            !supportsStyleImage(connection) ? connection.referenceSettings?.sendOriginal ? '原图参考未就绪 · 当前线路或型号尚未确认图片输入，本轮将停止；请核对连接协议与参考图传输方式，或明确关闭原图。' : '参考方式 · 当前线路只使用'+source+'，不发送画风原图。' :
            connection.referenceSettings?.sendOriginal===false ? '参考方式 · 按本轮设置，只使用'+source+'，不发送原图。' :
            connection.imageProtocol==='nai' && !(connection.referenceSettings?.sendOriginal ?? checked('sendNaiStyle')) ?
                '参考方式 · 当前只使用'+source+'。开启「NAI 同时发送画风原图」后才会附图，并额外消耗点数。' :
                '参考方式 · 将发送画风原图，同时使用'+source+'；人物与穿搭按本轮资料绘制。'+
                (connection.imageProtocol==='minimax'?' MiniMax 带图编辑会由服务端强制扩写，实际扩写结果会随回图记录。':'');
    }
    function naiRelayBase(base=text('otherBase')) {
        try {return endpoint(base,IMAGE_PATHS.nai).replace(/-stream$/,'');} catch {return '';}
    }
    function naiRelayApproved(base) {
        const key=naiRelayBase(base);
        return !!key && settings().naiReferenceRelayBase===key;
    }
    function openAIReferenceBindingKey(base=text('otherBase'),model=text('otherModel')) {
        if(!model?.trim())return '';
        try {return endpoint(base,IMAGE_PATHS.openai).replace(/\/images\/(?:generations|edits)$/,'')+'\n'+model.trim();} catch {return '';}
    }
    function readOpenAIReferenceMode(base=text('otherBase'),model=text('otherModel')) {
        const binding=settings().otherReferenceBinding,key=openAIReferenceBindingKey(base,model);
        return key && binding?.key===key && ['edits','qwen-json'].includes(binding.mode)?binding.mode:'auto';
    }
    function syncOtherReferenceMode() {
        field('otherReferenceModeRow').hidden=currentProtocol()!=='openai';
        field('otherReferenceMode').value=readOpenAIReferenceMode();
        field('otherReferenceMode').disabled=!!job || !openAIReferenceBindingKey();
    }
    function saveOriginalStyleOption() {
        const enabled=checked('sendStyleOriginal'),selected=activeStyle();
        if(draftStyle?.reference && chosenArtStyle()===draftStyle) {
            draftStyle={...draftStyle,sendOriginal:enabled};
            draftReference={...draftReference,referenceSettings:{...draftReference?.referenceSettings,sendOriginal:enabled}};
        } else if(selected?.imageId) settings().styles=savedStyles().map(row=>row.id===selected.id?{...row,sendOriginal:enabled}:row);
        save();describeReferenceTransport(chosenArtStyle());
    }
    function readNaiStyleOptions() {
        return {strength45:text('naiStyleStrength45') || NAI_REFERENCE_DEFAULTS.strength45,
            fidelity45:text('naiStyleFidelity45') || NAI_REFERENCE_DEFAULTS.fidelity45,
            strength5:text('naiStyleStrength5') || NAI_REFERENCE_DEFAULTS.strength5,fit:text('naiStyleFit') || 'contain'};
    }
    function setNaiStyleOptions(options={},enabled=settings().sendNaiStyle===true) {
        field('sendNaiStyle').checked=enabled===true;
        const fallback=settings().naiStyleReference ?? {};
        for (const [key,name] of Object.entries({strength45:'naiStyleStrength45',fidelity45:'naiStyleFidelity45',strength5:'naiStyleStrength5'})) {
            field(name).value=options[key] ?? fallback[key] ?? NAI_REFERENCE_DEFAULTS[key];
        }
        field('naiStyleFit').value=options.fit ?? fallback.fit ?? 'contain';
    }
    function saveNaiStyleOptions() {
        const options=readNaiStyleOptions(),enabled=checked('sendNaiStyle'),saved=settings(),selected=activeStyle();
        saved.sendNaiStyle=enabled;saved.naiStyleReference={...options};
        if(draftStyle?.reference && chosenArtStyle()===draftStyle) {
            // Editing a loaded draft changes that draft's reference settings,
            // not a different style still selected in the background menu.
            draftStyle={...draftStyle,naiStyleReference:{...options,enabled}};
            draftReference={...draftReference,referenceSettings:{sendOriginal:enabled,naiStyleReference:{...options}}};
        } else if(selected?.imageId) saved.styles=savedStyles().map(row=>row.id===selected.id?{...row,naiStyleReference:{...options,enabled}}:row);
        save();describeReferenceTransport(chosenArtStyle());vibeView?.describe();
    }
    function referenceSnapshot(style,connection) {
        return {sendOriginal:!!style?.imageId && (connection.imageProtocol==='nai'?checked('sendNaiStyle'):connection.imageProtocol==='comfy'?false:checked('sendStyleOriginal')),
            naiStyleReference:readNaiStyleOptions()};
    }
    function guardVibeReference(connection) {
        let active=connection.naiPreciseReferenceActive;
        if(active===undefined) {
            const style=chosenArtStyle();
            applyDraftReference(connection,style);
            if(connection.artistString)return;
            const plan=getDraft();
            const setting=connection.referenceSettings ?? referenceSnapshot(style,connection);
            active=!!(style?.reference && !style.artist && style.imageId && setting.sendOriginal && supportsStyleImage(connection)) ||
                !!(connection.naiReference?.enabled && plan?.characters?.length===1 && plan.characters[0].imageToken && supportsStyleImage(connection));
        }
        assertNaiVibeCompatible({...connection,naiPreciseReferenceActive:active===true});
    }
    function styleSourceLabel(style) {
        return style.metadataImageOnly===true?'原图画风参考（内嵌原文待分析）':style.embeddedPrompt?'图片内嵌提示词':style.imageId ?
            STYLE_FIELDS.some(key=>style[key]) || style.positive || Object.values(style.techniques ?? {}).some(Boolean) ? '看图提取的画风描述' : '原图画风参考（尚无文字画风）' : '手动设置的画风文字';
    }
    function saveEmbeddedStyle(style,prepared) {
        const current=savedStyles().find(entry=>entry.id===style.id);
        if (!current || current.embeddedPrompt!==style.embeddedPrompt) throw Error('画风原文已变化，请重新选择。');
        const updated={...current,embeddedPrompt:prepared,metadataImageOnly:false};
        settings().styles=savedStyles().map(entry=>entry.id===style.id?updated:entry);
        save();
        if (settings().selectedStyle===style.id) populateStyles();
        return updated;
    }
    async function prepareEmbeddedReference(style,connection,signal) {
        if (!style?.embeddedPrompt) return;
        if (style.metadataImageOnly===true) {
            const enabled=connection.referenceSettings?.sendOriginal ?? (connection.imageProtocol==='nai'?style.naiStyleReference?.enabled ?? checked('sendNaiStyle'):style.sendOriginal!==false);
            if (!style.imageId || !enabled || !supportsStyleImage(connection)) throw Error('这套画风尚未分析内嵌提示词，目前只用原图。请开启可用的原图参考，或分析内嵌画风后再使用文字模式。');
            return;
        }
        let prepared=style.embeddedPrompt;
        if (artistTemplateStatus(prepared)==='pending') {
            if (!connection.visionKey || !connection.visionModel) throw Error('已读取图片内嵌提示词，请配置视觉提示词 API 后分析画风片段。');
            stage('分析图片内嵌提示词中的画风片段');
            prepared=await analyzeArtistTemplate(connection,connection.visionKey,prepared,signal);
            signal.throwIfAborted();
            if (disposed) throw Error('工坊已关闭。');
            saveEmbeddedStyle(style,prepared);
            // Existing callers hold this request-local style object as a snapshot.
            style.embeddedPrompt=prepared;
        }
        if (artistTemplateStatus(prepared)==='review') {
            go('styles');
            field('metadataCard').open=true;
            throw Error('图片内嵌提示词有待检查片段。请先确认保留的画风与要替换的旧画面。');
        }
    }
    async function reanalyzeEmbeddedReference(signal) {
        const style=activeStyle();
        if (!style?.embeddedPrompt) throw Error('请先选择带内嵌提示词的画风。');
        const connection=readConnections({vision:true});
        if (!connection.visionKey || !connection.visionModel) throw Error('请先配置视觉提示词 API。');
        stage('分析图片内嵌提示词');
        const prepared=await analyzeArtistTemplate(connection,connection.visionKey,style.embeddedPrompt,signal);
        signal.throwIfAborted();
        if (disposed || !dialog.open) return;
        saveEmbeddedStyle(style,prepared);
        if (artistTemplateStatus(prepared)==='review') field('metadataCard').open=true;
        setStatus(artistTemplateStatus(prepared)==='ready'?'已提取并锁定图片内的画风片段。':'已完成分析，请检查不确定片段。');
    }
    function addStyle(style, replace) {
        const saved = settings(), list = savedStyles();
        const previous = replace ? activeStyle() : null;
        const effective=chosenArtStyle();
        const preserveSource=replace && (draftReference?.history || !effective?.reference || effective.id!==previous?.id);
        if(!replace && saved.artistByProtocol)delete saved.artistByProtocol[currentProtocol()];
        const row = {...previous,...style, id:previous?.id || uniqueId()};
        const index = list.indexOf(previous);
        if (index >= 0) list[index] = row;
        else list.push(row);
        saved.selectedStyle = row.id;
        if(!preserveSource) {
            draftStyle = undefined;
            draftReference = undefined;
            clearRecipeStyle();
            field('applyStyle').checked = true;
        }
        save();
        populateStyles();
    }
    function saveStyle(replace) {
        const name = text('styleName'), positive = text('stylePositive'), negative = text('styleNegative');
        const traits = Object.fromEntries(STYLE_FIELDS.map(key => [key, text('style-' + key)]));
        const techniques=Object.fromEntries(REFERENCE_TECHNIQUE_FIELDS.map(key=>[key,text('technique-'+key)]).filter(([,value])=>value));
        const signature=Object.fromEntries(REFERENCE_SIGNATURE_FIELDS.map(key=>[key,text('signature-'+key)]).filter(([,value])=>value));
        const avoid=text('styleAvoid').split(/\r?\n/).map(value=>value.trim()).filter(Boolean);
        if (avoid.length>8 || avoid.some(value=>value.length>140)) throw Error('需要避免的画法最多 8 行，每行最多 140 字符。');
        const selected=activeStyle();
        if (!name || !selected?.embeddedPrompt && !selected?.imageId && ![positive, negative, ...Object.values(traits),...Object.values(techniques),...Object.values(signature),...avoid].some(Boolean)) {
            throw Error('请为画风命名，并填写至少一项美术特征或提示词。');
        }
        const carry=selected ? Object.fromEntries(['imageId','embeddedPrompt','metadataSource','metadataParameters','metadataWarnings','metadataImageOnly','sendOriginal','techniques','signature','avoid','naiTags','naiTagsSource','naiStyleReference']
            .filter(key=>selected[key]!==undefined).map(key=>[key,selected[key]])) : {};
        if (selected && (STYLE_FIELDS.some(key=>(traits[key] || '')!==(selected[key] || '')) ||
            REFERENCE_TECHNIQUE_FIELDS.some(key=>(techniques[key] || '')!==(selected.techniques?.[key] || '')) ||
            REFERENCE_SIGNATURE_FIELDS.some(key=>(signature[key] || '')!==(selected.signature?.[key] || '')) ||
            JSON.stringify(avoid)!==JSON.stringify(selected.avoid ?? []))) {carry.naiTags=undefined;carry.naiTagsSource=undefined;}
        addStyle({...carry,name,...traits,techniques,signature,avoid,positive,negative,reference:true},replace);
        notify(replace ? '已更新画风。' : '已保存新画风。');
    }

    function readDraw() {
        const values = Object.fromEntries(Object.keys(DRAW_DEFAULTS).map(key => [key,text(key)]));
        return {...drawOptions(values), quality:checked('quality')};
    }
    function drawLabels() {
        for (const key of ['steps','scale','rescale']) field(key + 'Out').textContent = text(key);
        const custom = currentProtocol() === 'nai' && field('canvas').value === 'custom';
        field('widthGroup').hidden = !custom;
        field('heightGroup').hidden = !custom;
    }
    function setDraw(draw = {}) {
        const values = {...DRAW_DEFAULTS, ...draw};
        for (const [key,value] of Object.entries(DRAW_DEFAULTS)) field(key).value = values[key] ?? value;
        field('quality').checked = !!values.quality;
        const size = text('width') + 'x' + text('height');
        field('canvas').value = Object.hasOwn(CANVASES, size) ? size : 'custom';
        drawLabels();
    }
    function saveDraw() {
        settings().draw = readDraw();
        settings().naiModel = text('naiModel');
        save();
    }
    const expertRecipes = () => settings().expertRecipes ?? [];
    const currentRecipe = () => expertRecipes().find(recipe => recipe.id === text('recipeList') && recipe.route === activeRecipeRoute());
    function describeRecipe() {
        const recipe = currentRecipe();
        const route = activeRecipeRoute();
        const connection = readConnections();
        field('recipeRoute').textContent = RECIPE_ROUTES[route] + ' · ' + (modelLabel(connection.imageModel) || '请选择生图模型');
        if (recipe) {
            const {draw,aspect,resolution,size,precise} = recipe.config;
            const summary = draw ? [draw.width+'×'+draw.height,'步数 '+draw.steps,SAMPLERS[draw.sampler],'引导 '+draw.scale,
                draw.seed == null ? '' : '种子 '+draw.seed,precise?.enabled ? '单人精确参考' : '']
                : [aspect || size,resolution,recipe.config.quality ? '画质 '+recipe.config.quality : ''];
            field('recipeSummary').textContent = [modelLabel(recipe.model),...summary,recipe.style?.name].filter(Boolean).join(' · ');
        } else field('recipeSummary').textContent = '';
        for (const name of ['recipeApply','recipeExport','recipeDelete']) field(name).disabled = !!job || !recipe;
        if (activePage === 'gallery') field('recipeCompare').hidden = !comparableRecipe(detail,connection);
    }
    function syncRecipes(id = text('recipeList')) {
        const route = activeRecipeRoute();
        const list = expertRecipes().filter(recipe=>recipe.route===route);
        field('recipeList').replaceChildren(...(list.length ? list.map(recipe=>new Option(recipe.name,recipe.id)) :
            [new Option('暂无配方','')]));
        field('recipeList').value = list.find(recipe=>recipe.id===id)?.id ?? list[0]?.id ?? '';
        describeRecipe();
    }
    function saveExpertRecipe(data) {
        const saved = settings(), list = expertRecipes();
        if (list.length >= 64) throw Error('最多可保存 64 套专家配方。');
        const row = {...data,id:uniqueId()};
        saved.expertRecipes = [...list,row];
        save();
        syncRecipes(row.id);
        return row;
    }
    function createExpertRecipe() {
        const connection = readConnections();
        const row = saveExpertRecipe(snapshotRecipe(text('recipeName'),connection,connection.imageProtocol === 'nai' ? readDraw() : undefined,
            checked('recipeWithStyle') ? drawingStyle() : null));
        field('recipeName').value = '';
        setStatus('已保存配方「'+row.name+'」。','success');
    }
    function applyExpertRecipe() {
        const chosen = currentRecipe();
        if (!chosen) return;
        const row = readRecipe(chosen), cfg = row.config, saved = settings();
        const p = currentProtocol();
        const applied = {};
        if (p === 'nai') {
            field('naiModel').value = cfg.format;
            if (row.route === 'nai-compatible') applied.otherModel = row.model;
            setDraw({...cfg.draw,count:Number(text('count')) || 1});
            field('naiReferenceEnabled').checked = cfg.precise.enabled;
            for (const [key,input] of Object.entries(naiRefInputs)) field(input).value = cfg.precise[key];
            saved.naiReference = readNaiReference();
        } else if (nativeProtocols.includes(p)) {
            field(p+'Model').value = row.model;
            syncImageFields();
            Object.assign(applied,{[p+'Model']:row.model,[p+'Aspect']:cfg.aspect,[p+'Resolution']:cfg.resolution});
            if (p==='gemini') applied.geminiTransport=cfg.transport ?? 'interactions';
            if (p==='grok') applied.grokQuality = cfg.quality ?? 'auto';
            if (p==='seedream' || p==='minimax') applied[p+'Watermark']=cfg.watermark ?? 'default';
        } else {
            Object.assign(applied,{otherModel:row.model,otherSize:cfg.size,otherReply:cfg.reply});
        }
        for (const [key,value] of Object.entries(applied)) {
            field(key).value = value;
            saved[key] = value;
        }
        if(row.style)(saved.recipeAccents ??= {})[row.route]=row.style;
        else if(saved.recipeAccents)delete saved.recipeAccents[row.route];
        draftStyle = undefined;
        draftReference = undefined;
        field('applyStyle').checked = true;
        if (p === 'nai') saveDraw();
        else save();
        syncImageFields();
        populateStyles();
        if(cfg.referenceSettings) {setNaiStyleOptions(cfg.referenceSettings.naiStyleReference,cfg.referenceSettings.sendOriginal);field('sendStyleOriginal').checked=cfg.referenceSettings.sendOriginal;if(p==='nai')saveNaiStyleOptions();else saveOriginalStyleOption();}
        setStatus('已应用「'+row.name+'」。','success');
    }
    async function removeExpertRecipe() {
        const recipe = currentRecipe();
        if (!recipe || !await feedback.confirm('删除「'+recipe.name+'」？',{title:'删除专家配方',accept:'删除',danger:true})) return;
        settings().expertRecipes = expertRecipes().filter(row=>row.id!==recipe.id);
        save();
        syncRecipes();
        setStatus('已删除配方。');
    }
    function downloadBlob(blob,filename) {
        const link = document.createElement('a'), url = URL.createObjectURL(blob);
        link.href = url; link.download = filename;
        document.body.append(link);
        try { link.click(); }
        finally { link.remove(); host.setTimeout(()=>URL.revokeObjectURL(url),20000); }
    }

    function drawingPresets() {
        return [...builtInPresets, ...(settings().drawingPresets ?? [])];
    }
    function populateDrawPresets(selected = field('drawPreset').value) {
        const presets = drawingPresets();
        const select = field('drawPreset');
        select.replaceChildren(...presets.map(preset => new Option(preset.name, preset.id)));
        select.value = presets.find(preset => preset.id === selected)?.id ?? presets[0].id;
        field('presetDelete').disabled = !!job || builtInPresets.some(preset => preset.id === select.value);
    }
    function storeDrawPreset() {
        const name = text('presetName');
        if (!name) throw Error('请输入自定义预设名称。');
        const saved = settings();
        const row = {id:uniqueId(), name, draw:readDraw(), model:selectedNaiModel()};
        saved.drawingPresets = [...(saved.drawingPresets ?? []), row];
        save();
        populateDrawPresets(row.id);
        field('presetName').value = '';
        notify('已保存绘图预设「' + name + '」。');
    }
    function applyDrawPreset() {
        const row = drawingPresets().find(preset => preset.id === text('drawPreset'));
        if (!row) return;
        if (row.model) selectNaiModel(row.model);
        setDraw(row.draw);
        saveDraw();
        setStatus('已应用绘图预设「' + row.name + '」。');
    }
    async function deleteDrawPreset() {
        const saved = settings();
        const row = saved.drawingPresets?.find(preset => preset.id === text('drawPreset'));
        if (!row || !(await feedback.confirm('删除绘图预设「' + row.name + '」？', {title:'删除绘图预设',accept:'删除',danger:true}))) return;
        saved.drawingPresets = saved.drawingPresets.filter(preset => preset.id !== row.id);
        save();
        populateDrawPresets();
        setStatus('已删除绘图预设。');
    }

    const sameFloor = (first, second) => first?.key === second?.key && first?.text === second?.text;
    function selectedFloor() {
        if (text('mode') === 'manual') return {key:'manual', text:'', index:null};
        return sourceAt(context(), text('floor') || 'latest');
    }
    function selectedSource() {
        const source = selectedFloor();
        return sameFloor(source,pickedPassage) ? withPassage(source,pickedPassage.passage) : source;
    }
    function matches(source) {
        try {
            const current = source.index === null ? selectedFloor() : sourceAt(context(),source.index);
            return sameFloor(current,source);
        } catch { return false; }
    }
    function isSelectedFloor(source) {
        try { return sameFloor(selectedFloor(),source); }
        catch { return false; }
    }
    function isSelected(source) {
        if (!isSelectedFloor(source)) return false;
        const passage = selectedSource().passage;
        return passage?.start === source.passage?.start && passage?.end === source.passage?.end;
    }
    function showSource(source) {
        const manual = source.index === null;
        const passage = source.passage;
        field('excerpt').textContent = manual ? '手写模式 · 在「提示词」填写画面。' :
            '#' + source.index + ' · ' + (passage ? '已指定片段 · ' : '') +
            (source.selectedText ?? source.visualText).replace(/\s+/g,' ').slice(0,150);
        field('clearPassage').hidden = !passage;
        field('make').textContent = manual ? '按手写提示词生成' : passage ? '画这一段' :
            text('floor') === 'latest' ? '一键画当前回复' : '一键画所选楼层';
        syncRecovery();
    }
    function closePassagePicker() {
        pickingSource = null;
        passageStart = -1;
        field('passagePicker').hidden = true;
        field('pickPassage').setAttribute('aria-expanded','false');
        field('passageRows').replaceChildren();
    }
    function openPassagePicker() {
        if (pickingSource) { closePassagePicker(); return; }
        const source = selectedSource();
        const segments = passageRanges(source.visualText);
        if (!segments.length) throw Error('当前回复没有可选的正文片段。');
        pickingSource = source;
        passageStart = -1;
        field('passagePicker').hidden = false;
        field('pickPassage').setAttribute('aria-expanded','true');
        const hint = field('passageHelp');
        hint.textContent = '轻点起点，再点终点。单段可点同一项两次。';
        const container = field('passageRows');
        const buttons = segments.map((segment,index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.lock = '';
            button.textContent = segment.text;
            button.setAttribute('aria-pressed','false');
            button.onclick = () => {
                if (!isSelectedFloor(source)) { closePassagePicker(); setStatus('回复已变更，请重新选择片段。','warning'); return; }
                if (passageStart < 0) {
                    passageStart = index;
                    button.setAttribute('aria-pressed','true');
                    hint.textContent = '已选起点。点终点完成，点同一项只画这一段。';
                    return;
                }
                const start = segments[Math.min(passageStart,index)].start;
                const end = segments[Math.max(passageStart,index)].end;
                pickedPassage = withPassage(source,{start,end,text:source.visualText.slice(start,end)});
                closePassagePicker();
                showSource(pickedPassage);
                field('make').focus({preventScroll:true});
            };
            return button;
        });
        container.replaceChildren(...buttons);
    }
    function floorLabel(index) { return index === null ? '手写提示词' : '第 ' + index + ' 楼'; }
    const pictureSourceLabel = row => row.poster ? '角色海报' : floorLabel(row.index);
    function portraitFile(row) { return 'AVS-' + (row.poster ? 'poster' : row.index ?? 'manual') + '-' + (row.seed ?? 'original') + '.' + row.blob.type.split('/')[1]; }

    function modelLabel(model) {
        return MODEL_NAMES[knownNaiModel(model)] ?? Object.values(NATIVE_IMAGE_PROVIDERS).map(provider=>provider.models[model]).find(Boolean) ?? model;
    }
    function pictureLabel(row) {
        return row.model ? [
            modelLabel(row.model), (row.resultSize ?? row.draw) ? (row.resultSize?.width ?? row.draw?.width) + '×' + (row.resultSize?.height ?? row.draw?.height) : '', row.seed == null ? '' : '种子 ' + row.seed, row.styleName
        ].filter(Boolean).join(' · ') : '旧版预览';
    }
    function paintPoster() {
        const row = posterPreview;
        const show = dialog.open && row?.poster.scope===archiveScope(context()) && row.poster.id===text('posterPerson');
        if (posterUrl) URL.revokeObjectURL(posterUrl);
        posterUrl = show ? URL.createObjectURL(row.blob) : null;
        const image = field('posterImage'), link = field('posterDownload');
        field('posterResult').hidden = !posterUrl;
        if (!posterUrl) {
            image.removeAttribute('src'); link.removeAttribute('href');
            return;
        }
        image.src = link.href = posterUrl;
        link.download = portraitFile(row);
        field('posterCaption').textContent = row.poster.name + ' · ' + pictureLabel(row);
    }
    function syncPosterControls() {
        const selected = posterScope===archiveScope(context()) && posterPeople.some(person=>person.id===text('posterPerson'));
        field('posterMake').disabled = !!job || !selected;
    }
    function readPosterArchive(id) {
        const bridge = host.__AVS_V4_BRIDGE__;
        if (typeof bridge?.fullInspector!=='function') throw Error('请先启用 AVS V4.2.1 角色视觉档案。');
        return bridge.fullInspector(id);
    }
    async function refreshPoster(preferred) {
        const revision = ++posterRevision, scope = archiveScope(context());
        const select = field('posterPerson'), status = field('posterStatus');
        const prior = preferred ?? (scope===posterScope ? select.value : '');
        if (scope!==posterScope) field('posterBrief').value = '';
        posterScope = scope;
        posterPeople = [];
        select.replaceChildren(new Option('请选择女性角色',''));
        if (!scope) {
            status.textContent = '请先打开留有视觉档案的角色聊天。';
            syncPosterControls(); paintPoster();
            return;
        }
        status.textContent = '正在读取角色档案…';
        syncPosterControls(); paintPoster();
        try {
            const summary = await readPosterArchive();
            if (disposed || revision!==posterRevision || scope!==archiveScope(context())) return;
            posterPeople = posterCharacters(summary);
            select.append(...posterPeople.map(person=>new Option(person.name,person.id)));
            if (posterPeople.some(person=>person.id===prior)) select.value = prior;
            status.textContent = posterPeople.length ? '默认绘制全身立绘，服饰来自所选角色档案。' : '本聊天还没有可用的女性角色视觉档案。';
            syncPosterControls(); paintPoster();
        } catch(error) {
            if (!disposed && revision===posterRevision && scope===archiveScope(context())) status.textContent = error.message;
        }
    }
    const versionSeries = row => row?.id ? rows.filter(item =>
        (item.seriesId || item.id) === (row.seriesId || row.id)) : [];
    function paintPreview(row, history = false) {
        const url = history ? historyUrl : previewUrl;
        if (url) URL.revokeObjectURL(url);
        const next = row?.blob ? URL.createObjectURL(row.blob) : null;
        if (history) historyUrl = next;
        else {
            previewUrl = next;
            previewRow = row;
            field('redrawPreview').hidden = !row?.plan;
            field('redrawPreview').textContent=row?.regionEdit?'继续局部修图':'重画这张';
            const versions = versionSeries(row);
            const index = versions.indexOf(row);
            field('previewVersions').hidden = versions.length < 2 || index < 0;
            field('olderPreview').hidden = index >= versions.length - 1;
            field('newerPreview').hidden = index <= 0;
            field('versionLabel').textContent = (versions.length - index) + ' / ' + versions.length;
        }
        const holder = field(history ? 'historyDetail' : 'result');
        const image = field(history ? 'historyImage' : 'image');
        const link = field(history ? 'historyDownload' : 'download');
        holder.hidden = !next;
        if (!next) {
            image.removeAttribute('src'); link.removeAttribute('href'); return;
        }
        image.src = next;
        link.href = next;
        link.download = portraitFile(row);
        field(history ? 'historyMeta' : 'caption').textContent = (row.title ? row.title+' · ' : '')+pictureSourceLabel(row) +
            (row.passage ? ' · ' + row.passage.text.replace(/\s+/g,' ').slice(0,32) : '') + ' · ' + pictureLabel(row);
    }
    function changePreviewVersion(offset) {
        if (!previewRow) return;
        const versions = versionSeries(previewRow);
        const next = versions[versions.indexOf(previewRow) + offset];
        if (next) paintPreview(next);
    }
    function clearThumbnails() {
        for (const url of thumbnailUrls.splice(0)) URL.revokeObjectURL(url);
    }
    async function loadImageHistory(preferred=detail?.id) {
        const version = ++historyVersion;
        field('historyLabel').textContent = '读取插图库…';
        try {
            const limit = 24;
            const filter=galleryFilter('image');
            const temporary = [...temporaryPictures.values()].flat().filter(row=>historyMatches(row,'image',filter)).sort((a,b)=>b.date-a.date);
            const local = temporary.slice(historyOffset,historyOffset+limit);
            const saved = await pictures.listHistory('image',Math.max(0,historyOffset-temporary.length),limit-local.length,filter);
            if (!field('imageLibrary').open || version!==historyVersion) return;
            historyRows = [...local,...saved.rows];
            if (!historyRows.length && historyOffset) {
                historyOffset=Math.max(0,historyOffset-limit);
                return loadImageHistory();
            }
            field('imageHistoryPrev').hidden = !historyOffset;
            field('imageHistoryNext').hidden = !saved.more;
            if (temporary.length>historyOffset+limit) field('imageHistoryNext').hidden = false;
            renderHistory(preferred);
        } catch(error) {
            if (!field('imageLibrary').open || version!==historyVersion) return;
            if (historyOffset) field('historyLabel').textContent = '无法读取插图库 · '+error.message;
            else {
                historyRows = [...temporaryPictures.values()].flat().slice(0,24);
                field('imageHistoryPrev').hidden = true;
                field('imageHistoryNext').hidden = true;
                renderHistory(preferred);
                field('historyLabel').textContent = '无法读取本机插图库 · '+error.message;
            }
        }
    }
    function renderHistory(preferred) {
        if (!field('imageLibrary').open) return;
        clearThumbnails();
        field('historyLabel').textContent = historyRows.length ? '选择插画或角色海报查看原图' : '还没有保存的插画或角色海报。';
        const cards = historyRows.map((row,index) => {
            const button = document.createElement('button');
            button.type = 'button';
            const thumb = document.createElement('img'), label = document.createElement('span');
            thumb.alt = ''; thumb.loading = 'lazy';
            const url = URL.createObjectURL(row.blob); thumbnailUrls.push(url); thumb.src = url;
            label.textContent = row.poster ? (row.title || row.poster.name) + ' · 角色海报' :
                row.title || (row.date ? floorLabel(row.index) : '旧版预览');
            button.title = row.date ? new Date(row.date).toLocaleString() : '旧版预览';
            button.append(thumb,label);
            button.onclick = () => {
                if (historyManaging) return;
                inspect(historyRows[index]);
                field('historyDetail').scrollIntoView({block:'start'});
            };
            return button;
        });
        field('history').replaceChildren(...cards);
        inspect(historyRows.find(row=>row.id===preferred) ?? historyRows[0]);
        refreshComparison();
    }
    function refreshComparison() {
        const box = field('compareBox');
        box.hidden = historyRows.length < 2;
        for (const [position, defaultIndex] of [['Left',0], ['Right',1]]) {
            const select = field('compare' + position);
            const selection = select.selectedOptions[0]?.dataset.generation;
            if (box.hidden) {
                select.replaceChildren();
                field('compare' + position + 'Image').removeAttribute('src');
                continue;
            }
            const options = historyRows.map((row,index) => {
                const option = new Option((row.title || '图 '+(index+1))+' · '+pictureLabel(row),String(index));
                option.dataset.generation = row.id;
                return option;
            });
            select.replaceChildren(...options);
            select.value = options.find(option => option.dataset.generation === selection)?.value ?? String(defaultIndex);
            renderComparison(position);
        }
    }
    function renderComparison(position) {
        const index = Number(field('compare'+position).value);
        const row = historyRows[index];
        if (!thumbnailUrls[index] || !row) return;
        field('compare'+position+'Image').src = thumbnailUrls[index];
        field('compare'+position+'Caption').textContent = pictureLabel(row);
    }
    function originalHistorySource(row) {
        if (!row || row.poster) return;
        if (row.source==='manual') return {key:'manual',text:'',index:null};
        try {
            const source = sourceAt(context(),row.index);
            if (source.key===row.source && source.text===row.text) {
                return row.passage ? withPassage(source,row.passage) : source;
            }
        } catch {}
    }
    function openImageInsertion(row) {
        if (!row?.blob) return;
        return chatArt.open({label:row.title || (row.poster ? row.poster.name+' · 角色海报' : '剧情插画'),
            asset:'image:'+row.id,floor:originalHistorySource(row)?.index,load:()=>row.blob});
    }
    function openHistorySource(row) {
        const source = originalHistorySource(row);
        if (!source) throw Error('请先打开此插画的原聊天和原回复版本。');
        field('imageLibrary').close();
        field('mode').value = source.index === null ? 'manual' : 'scene';
        if (source.index!==null) field('floor').value = String(source.index);
        pickedPassage = source.passage ? source : null;
        showSource(source);
        return source;
    }
    function inspect(row) {
        detail = row;
        field('imageFavorite').textContent=row?.favorite?'取消收藏':'收藏';
        paintPreview(row,true);
        const editable = !!row?.plan && !!originalHistorySource(row);
        field('reuse').hidden = !!row?.regionEdit || !editable || row?.imageProtocol==='comfy';
        const posterRedraw = !!row?.requestPlan && !!row.poster && row.poster.scope===archiveScope(context());
        field('redrawHistory').hidden = !editable && !posterRedraw;
        field('redrawHistory').textContent=row?.regionEdit?'继续局部修图':'原词重画';
        field('manualRevision').hidden = !posterRedraw && (!editable || row.imageProtocol==='comfy' && !row.requestPlan?.base);
        field('aiRevision').hidden = !(editable || posterRedraw) || !row.requestPlan?.shot;
        field('recipeCompare').hidden = !editable || !comparableRecipe(row,readConnections());
        if (row?.regionEdit) for (const key of ['manualRevision','aiRevision','recipeCompare']) field(key).hidden=true;
        field('removeImage').hidden = !row?.id;
        field('imageName').value = row?.title ?? '';
        if (row) writeImageDetails(row,field('metadataValues'),field('metadataPrompt'));
    }
    function openHistoryRevision(manual) {
        const row=detail, plan=row?.requestPlan?.base ? row.requestPlan : row?.plan;
        if (!plan) throw Error('这张图片没有可编辑的提示词。');
        const scope=archiveScope(context());
        const valid = () => scope===archiveScope(context()) && (row.poster ? row.poster.scope===scope : !!originalHistorySource(row));
        if (!valid()) throw Error('请先打开此图片所属的原聊天。');
        revisions.open({plan,manual,kind:row.poster?'poster':'illustration',label:row.title || pictureSourceLabel(row),valid,
            useOriginalStyle:true,artistString:row.requestStyle?.artist,imageProtocol:row.imageProtocol,
            begin:()=>field('imageLibrary').close(),
            submit:async (revised,signal)=>{
                if (!valid()) throw Error('原聊天已切换，请重新选择。');
                if (row.poster) {
                    field('imageLibrary').close();
                    go('poster',row.poster.id);
                    return drawPoster(signal,row,revised);
                }
                const source=openHistorySource(row);
                return illustrate(signal,{previous:row,source,revision:revised});
            }});
    }
    function writeImageDetails(row,values,prompt) {
        const native = NATIVE_IMAGE_PROVIDERS[row.imageProtocol];
        const draw = row.draw ?? {};
        const params = [['模型',row.model && modelLabel(row.model)], ['种子',row.seed],
            [row.artistString ? '画师串' : '画风',row.artistString?.name ?? row.styleName],
            ['画风使用方式',row.styleReferenceMode],
            ['提示词处理',({required:'服务端强制扩写',disabled:'关闭自动扩写'})[row.nativeOptions?.promptEnhancement]],
            ['服务端扩写后提示词',row.servicePrompt],
            ['原作资料',row.fandomSources?.map(item=>item.name+' '+item.url).join('\n')],
            ['回图尺寸',row.resultSize && row.resultSize.width+'×'+row.resultSize.height]];
        if (row.poster) params.unshift(['类型','角色海报'],['档案角色',row.poster.name]);
        if (native) params.push(['接口',native.label],['画幅比例',row.nativeOptions?.aspect],['分辨率',row.nativeOptions?.resolution],
            ['画质',row.nativeOptions?.quality],['请求尺寸',row.nativeOptions?.size],
            ...(row.imageProtocol==='gemini'?[['图片接口',row.nativeOptions?.transport ?? 'interactions']]:[]),
            ...(['seedream','minimax'].includes(row.imageProtocol)?[['水印',({default:'服务端默认',on:'开启',off:'关闭'})[row.nativeOptions?.watermark ?? 'default']]]:[]));
        else if (row.imageProtocol==='openai') params.push(['接口','OpenAI 兼容'],['请求画幅',row.otherSize],
            ['请求回图格式',row.otherReply==='b64_json' ? 'Base64' : '服务商默认']);
        else if (row.imageProtocol==='comfy') params.push(['接口','ComfyUI'],
            ['提示词格式',row.comfyPromptMode==='prose' ? '自然语言' : '标签']);
        else if (row.model) params.push(['接口','NovelAI'],['请求尺寸',draw.width && draw.width+'×'+draw.height],
            ['采样器',SAMPLERS[draw.sampler] ?? draw.sampler],['步数',draw.steps],['引导强度',draw.scale],
            ['CFG Rescale',draw.rescale],['自动质量标签',draw.quality==null ? null : draw.quality?'开启':'关闭']);
        if(row.referenceUsage)params.push(['本次请求附画风原图',row.referenceUsage.style?'是':'否'],['人物参考图数量',row.referenceUsage.characters ?? 0],
            ['附图方式',({'nai-precise':'NAI 精确参考','openai-multipart':'OpenAI 图片文件上传','qwen-compatible-json':'Qwen 兼容图片 JSON','gemini-image-input':'Gemini 图片输入','grok-image-input':'Grok 图片输入','qwen-image-input':'Qwen 原生图片输入','seedream-image-input':'Seedream 图片输入','minimax-image-input':'MiniMax 图片输入'})[row.referenceUsage.method] ?? row.referenceUsage.method]);
        if (row.recipeComparison) params.push(['出图方式','原镜头 · 当前参数对照']);
        if (row.identityImages?.length) params.push([row.naiReference?'NAI 精确角色参考':'人物参考图',row.identityImages.join('、')]);
        if (row.naiReference) params.push(['精确参考强度',row.model===MODELS[1]?row.naiReference.strength5:row.naiReference.strength45]);
        if (row.naiReference && row.model===MODELS[0]) params.push(['精确参考保真度',row.naiReference.fidelity45]);
        if (row.requestPlan?.shot) params.push(...Object.entries(SHOT_FIELDS).map(([key,label])=>[label,row.requestPlan.shot[key]]));
        if (row.regionEdit) params.push(['局部修图模型',row.editModel],['修改要求',row.regionEdit.instruction],['改动强度',row.regionEdit.strength]);
        if (row.vibeReferences) params.push(['氛围参考数量',row.vibeReferences.ids?.length],
            ['氛围参考强度',row.vibeReferences.strengths?.join(' / ')],['氛围信息提取度',row.vibeReferences.informationExtracted?.join(' / ')]);
        values.replaceChildren(...params.filter(([,value])=>value!=null && value!=='').flatMap(([label,value])=>{
            const name=document.createElement('dt'), cell=document.createElement('dd');
            name.textContent=label; cell.textContent=String(value);
            return [name,cell];
        }));
        if (!row.plan) {
            prompt.textContent='这张插画由旧版生成，当时没有保存实际生图请求。';
            return;
        }
        const prompts = ['正面提示词',row.plan.base,'负面提示词',row.plan.negative || '—'];
        for (const [i,role] of (row.plan.characters ?? []).entries()) {
            prompts.push('人物 '+(i+1),role.positive,'人物负面提示词',role.negative || '—');
        }
        prompt.textContent=prompts.join('\n');
    }
    async function refresh(reset = false) {
        if (!dialog?.open) return;
        syncFandom(reset);
        const latestRequest = ++refreshVersion, select = field('floor');
        const chat = context().chat || [], prior = reset ? 'latest' : (select.value || 'latest');
        const options = [new Option('最新 AI 回复','latest')];
        for (let i=chat.length-1; i>=0; i--) {
            const body = prose(chat[i]);
            if (body) options.push(new Option('#' + i + ' · ' + body.replace(/\s+/g,' ').slice(0,42), String(i)));
        }
        select.replaceChildren(...options);
        select.value = options.some(item => item.value === prior) ? prior : 'latest';
        field('comicFloor').replaceChildren(...options.map(option=>new Option(option.text,option.value)));
        field('comicFloor').value=select.value;
        const manual = text('mode') === 'manual';
        field('floorGroup').hidden = manual;
        field('focusGroup').hidden = manual;
        field('plan').hidden = manual;
        field('passageActions').hidden = manual;
        let source;
        paintPreview(null); rows = [];
        try {
            const floor = selectedFloor();
            if (!sameFloor(floor,pickedPassage)) pickedPassage = null;
            if (pickingSource && !sameFloor(floor,pickingSource)) closePassagePicker();
            source = selectedSource();
            showSource(source);
            if (activePage === 'comic') void comicView.refresh();
        } catch(error) {
            if (activePage === 'comic') void comicView.refresh();
            closePassagePicker();
            field('passageActions').hidden = true;
            syncRecovery();
            field('excerpt').textContent = error.message;
            return;
        }
        let saved = [];
        try { saved = await pictures.list(source); }
        catch { if (!job && latestRequest === refreshVersion) setStatus('本机图库暂不可用，仍可下载生成的原图。','warning'); }
        if (latestRequest !== refreshVersion || !dialog.open || !isSelectedFloor(source)) return;
        rows = [...(temporaryPictures.get(source.key) || []).filter(row => row.text === source.text), ...saved].slice(0,30);
        paintPreview(rows[0]);
        if (detail && field('imageLibrary').open) inspect(detail);
    }
    function go(page, posterId) {
        const enteringComic = page === 'comic' && activePage !== 'comic';
        activePage = page;
        if (page==='comic' && text('mode')==='manual') { field('mode').value='scene'; void refresh(); }
        for (const element of dialog.querySelectorAll('[data-page]')) element.hidden = element.dataset.page !== page;
        for (const button of dialog.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed', String(button.dataset.tab === page));
        const scroll = field('scroll'); scroll.scrollTop = 0;
        field('artistControls').hidden = !['draw','comic','poster','prompts','styles'].includes(page);
        field('workBriefBox').hidden=!['draw','comic','poster'].includes(page);
        field('artistManage').hidden = page==='styles';
        if (page !== 'draw') closePassagePicker();
        field('make').hidden = page === 'comic' || page === 'poster';
        syncRecovery();
        if (page === 'comic') void comicView.refresh(enteringComic);
        if (page === 'poster') void refreshPoster(posterId);
        if (page !== 'gallery') {
            if (field('imageLibrary').open) field('imageLibrary').close();
            comicHistory.close();
        }
    }

    const fandomSetup = () => settings().fandomByCard?.[fandomCardKey(context())];
    const fandomWorkFields = type => {
        const toggle = dialog.querySelector('[data-fandom-type="'+type+'"]');
        const form = dialog.querySelector('[data-fandom-work="'+type+'"]');
        return {toggle,form,inputs:[...form.querySelectorAll('[data-fandom-value]')]};
    };
    function fandomStatus(message = '') {
        for (const key of ['fandomStatus','comicFandomStatus','fandomConnectionStatus']) {
            field(key).textContent = message;
            field(key).hidden = !message;
        }
    }
    function showFandomSetup(config) {
        const enabled = config === true || config?.enabled === true;
        field('fandomEnabled').checked = enabled;
        field('fandomWorks').hidden = !enabled;
        for (const type of Object.keys(FANDOM_WORK_TYPES)) {
            const {toggle,form,inputs} = fandomWorkFields(type), work = config?.works?.[type];
            toggle.checked = work?.selected === true;
            form.hidden = !toggle.checked;
            for (const input of inputs) input.value = work?.[input.dataset.fandomValue] ?? '';
        }
        const {issue} = configuredFandomWorks(config);
        fandomStatus(issue ? issue + ' 填好前按本卡出图。' : '');
    }
    function syncFandom(reset = false) {
        const card = fandomCardKey(context());
        if (!reset && fandomFormCard===card) return;
        fandomFormCard = card;
        showFandomSetup(fandomSetup());
    }
    function saveFandom() {
        const card = fandomCardKey(context());
        if (!card || fandomFormCard!==card) return syncFandom(true);
        const works = Object.fromEntries(Object.keys(FANDOM_WORK_TYPES).map(type=>{
            const {toggle,inputs} = fandomWorkFields(type);
            return [type,{selected:toggle.checked,...Object.fromEntries(inputs.map(input=>
                [input.dataset.fandomValue,input.value.trim()]))}];
        }));
        const config = {enabled:checked('fandomEnabled'),works};
        (settings().fandomByCard ??= {})[card] = config;
        save();
        showFandomSetup(config);
    }
    const readBindings = scope => settings().identityBindings?.[scope] ?? {};
    const imageKey = (scope, id) => JSON.stringify([scope,id]);
    const naiRefInputs = {strength45:'naiStrength45', fidelity45:'naiFidelity45', strength5:'naiStrength5'};
    function readNaiReference() {
        return {enabled:checked('naiReferenceEnabled'),...Object.fromEntries(Object.entries(naiRefInputs)
            .map(([key,input]) => [key,text(input) || NAI_REFERENCE_DEFAULTS[key]]))};
    }
    async function identityImages(plan, connection, scope, signal, styleReference) {
        const limit = identityImageLimit(connection,plan.characters.length,!!styleReference);
        if (!limit) return [];
        const chosen = plan.characters.map((role,index) => ({role,index})).filter(({role}) => role.imageToken).slice(0,limit);
        return Promise.all(chosen.map(async ({role,index}) => {
            const current = readBindings(scope)[role.archiveId];
            const image = await pictures.getIdentityImage(imageKey(scope,role.archiveId));
            if (current?.type !== 'fan' || current.imageToken !== role.imageToken || image?.token !== role.imageToken) {
                throw Error('「' + role.label + '」的人物参考图已变更，请重新提取草稿，或在人物分栏取消发送参考图。');
            }
            signal.throwIfAborted();
            const reference = {subject:index+1, name:role.label, image};
            if (connection.imageProtocol === 'nai') {
                stage('准备 NAI 精确角色参考');
                const v5 = (knownNaiModel(connection.imageModel) ?? connection.naiModel)===MODELS[1];
                if (lastNaiPortrait?.token !== image.token || lastNaiPortrait.v5 !== v5) {
                    lastNaiPortrait = {token:image.token,v5,data:await prepareNaiPortrait(host,image.blob,v5)};
                }
                reference.naiData = lastNaiPortrait.data;
            }
            return reference;
        }));
    }
    function addShotControl(container,label,key,value,options) {
        const wrapper = document.createElement('label');
        wrapper.textContent = label;
        const input = document.createElement(options ? 'select' : 'input');
        input.dataset.shotValue = key;
        input.dataset.lock = '';
        input.disabled = !!job;
        if (options) input.replaceChildren(...Object.entries(options).map(([id,title]) => new Option(title,id)));
        else input.maxLength = SHOT_ROLE_LIMITS[key] ?? 280;
        input.value = value ?? '';
        wrapper.append(input);
        container.append(wrapper);
    }
    function showShot(plan) {
        const box = field('shotDetails'), fields = field('shotFields'), actions = field('shotActions');
        box.hidden = !plan.shot;
        fields.replaceChildren(); actions.replaceChildren();
        field('positiveLabel').textContent = plan.shot ? '场景与人数' : '正面提示词';
        if (!plan.shot) return;
        for (const [key,label] of Object.entries(SHOT_FIELDS)) addShotControl(fields,label,key,plan.shot[key]);
        const names = Object.fromEntries(plan.characters.map((role,index) =>
            [role.id, role.label ? '人物 ' + (index+1) + ' · ' + role.label : '人物 ' + (index+1)]));
        for (const [index,relation] of (plan.interactions ?? []).entries()) {
            const row = document.createElement('fieldset'), title = document.createElement('legend');
            row.className = 'studio-card studio-grid';
            title.textContent = '互动 ' + (index+1);
            row.append(title);
            addShotControl(row,'发起者','actor',relation.actor,names);
            addShotControl(row,'对象','target',relation.target,{'':'无指定对象',...names});
            addShotControl(row,'道具当前所在','holder',relation.holder,{'':'未明确',scene:'场景中',...names});
            for (const [key,label] of Object.entries(SHOT_ACTION_FIELDS)) addShotControl(row,label,key,relation[key]);
            const remove = document.createElement('button');
            remove.type = 'button'; remove.textContent = '移除这条互动'; remove.dataset.lock = ''; remove.disabled = !!job;
            remove.onclick = () => row.remove();
            row.append(remove);
            actions.append(row);
        }
    }
    const shotInputs = container => Object.fromEntries(Array.from(container.querySelectorAll('[data-shot-value]'),
        input => [input.dataset.shotValue,input.value.trim()]));

    function addRole(role = {}) {
        const count = field('roles').children.length, limit = currentProtocol() === 'nai' && selectedNaiModel() === MODELS[0] ? 6 : 22;
        if (count >= limit) throw Error('当前模型最多支持 ' + limit + ' 个独立人物提示词。');
        const card = document.createElement('fieldset');
        card.className = 'studio-role studio-stack';
        card.innerHTML = `<legend>人物提示词</legend><label>人物正面词<textarea rows="2" data-role="positive" data-lock></textarea></label>
            <label>人物负面词<textarea rows="2" data-role="negative" data-lock></textarea></label>
            <button type="button" data-lock>移除此人物</button>`;
        for (const key of ['positive','negative']) card.querySelector('[data-role="'+key+'"]').value = role[key] || '';
        if (role.label) card.querySelector('legend').textContent = role.label + ' · 原作身份已绑定';
        if (role.identity?.imageToken) {
            const label = document.createElement('label'), check = document.createElement('input');
            label.className = 'studio-check';
            check.type = 'checkbox'; check.checked = role.useReferenceImage; check.dataset.lock = ''; check.dataset.role = 'image';
            label.append(check,'发送人物参考图（支持的线路）');
            card.append(label);
        }
        if (role.id) {
            const details = document.createElement('details'), summary = document.createElement('summary');
            details.className = 'studio-card studio-stack';
            summary.textContent = '站位、穿搭和动作';
            details.append(summary);
            addShotControl(details,'左右位置','side',role.side,SHOT_SIDES);
            addShotControl(details,'前后景','depth',role.depth,SHOT_DEPTHS);
            for (const [key,label] of Object.entries(SHOT_ROLE_FIELDS)) addShotControl(details,label,key,role[key]);
            card.prepend(details);
        }
        roleBindings.set(card,role);
        card.querySelector('button').onclick = () => {
            card.remove();
            for (const row of field('shotActions').children) {
                const values = shotInputs(row);
                if (values.actor === role.id || values.target === role.id || values.holder === role.id) row.hidden = true;
            }
        };
        field('roles').append(card);
        if (job) for (const node of card.querySelectorAll('[data-lock]')) node.disabled = true;
    }
    function setDraft(plan, source = null, applyStyle = true, savedStyle, savedReference) {
        draftAnchor = source;
        draftStyle = savedStyle ? structuredClone(savedStyle) : undefined;
        draftReference = savedReference && (savedReference.history || savedStyle?.reference) ? structuredClone(savedReference) : undefined;
        if(savedStyle?.reference && !draftReference) {
            const {enabled,...options}=savedStyle.naiStyleReference ?? {};
            draftReference={referenceSettings:{sendOriginal:!!savedStyle.imageId && (currentProtocol()==='nai'?enabled ?? checked('sendNaiStyle'):currentProtocol()==='comfy'?false:savedStyle.sendOriginal!==false),
                naiStyleReference:{...readNaiStyleOptions(),...options}}};
        }
        draftUserDirected = plan.userDirected === true;
        field('positive').value = plan.base;
        field('negative').value = plan.negative || '';
        field('roles').replaceChildren();
        for (const role of plan.characters) addRole(role);
        showShot(plan);
        field('applyStyle').checked = applyStyle;
        const confirmed = plan.characters.filter(role => role.label).map(role => role.label);
        field('draftIdentities').hidden = !confirmed.length;
        field('draftIdentities').textContent = confirmed.length ? '已匹配原作身份 · ' + confirmed.join('、') : '';
        field('draftSource').textContent = source ? '草稿来源 · ' + floorLabel(source.index)
            + (source.passage ? ' · 指定片段' : '') + (plan.sourceQuote ? ' · ' + plan.sourceQuote.slice(0,100) : '') : '可直接填写，或从所选 AI 楼层提取再编辑。';
        syncArtistChoice();
    }
    function getDraft() {
        const characters = Array.from(field('roles').children, card => {
            const role = roleBindings.get(card);
            return {positive:card.querySelector('[data-role="positive"]').value.trim(),
                negative:card.querySelector('[data-role="negative"]').value.trim(),
                archiveId:role?.archiveId, label:role?.label, id:role?.id, ...shotInputs(card),
                drawIdentity:role?.drawIdentity, appearanceChanged:role?.appearanceChanged,
                identity:role?.identity,identityBase:role?.identityBase,fandomSource:role?.fandomSource,
                imageToken:card.querySelector('[data-role="image"]')?.checked ? role?.identity?.imageToken : undefined};
        }).filter(role => role.positive || role.negative);
        if (characters.some(role => !role.positive)) throw Error('有人物分栏只填了负面词，请补上人物正面词。');
        const draft = {base:text('positive'),negative:text('negative'),characters,...(draftUserDirected && {userDirected:true})};
        if (field('shotDetails').hidden) return draft;
        const ids = new Set(characters.map(role => role.id).filter(Boolean));
        let number = 1;
        for (const role of characters) {
            if (role.id) continue;
            while (ids.has('p' + number)) number++;
            role.id = 'p' + number;
            ids.add(role.id);
        }
        const shot = shotInputs(field('shotFields'));
        const interactions = Array.from(field('shotActions').children).filter(row => !row.hidden).map(shotInputs);
        return {...draft,...normalizeShot({shot,interactions,characters},characters)};
    }
    const chosenArtStyle = () => draftReference?.history ? (checked('applyStyle') ? draftStyle ?? null : null) : activeArtistStyle() ??
        (checked('applyStyle') ? (draftStyle?.artist ? drawingStyle() : draftStyle ?? drawingStyle()) : null);
    const selectedDrawingStyle = () => activeArtistStyle() ?? (checked('applyStyle') ? drawingStyle() : null);
    async function copyPrompt(signal) {
        const connection=applyDraftReference(readConnections(),chosenArtStyle());
        const scope=archiveScope(context());
        const draft=scopeFandom(getDraft(),configuredFandomWorks(fandomSetup()).works);
        await prepareArtist(connection,signal);
        signal.throwIfAborted();
        if (disposed || scope!==archiveScope(context())) throw Error('角色聊天已切换，请重新复制。');
        const style = connection.artistString ?
            {name:connection.artistString.name,artist:connection.artistString} : chosenArtStyle();
        const protocol = connection.imageProtocol;
        const naiBody=protocol==='nai' ? makeImageBody(connection,draft,style,readDraw()) : null;
        const compiled=protocol==='comfy' ? makeImageRequest(connection,draft,style,readDraw()).comfy : naiBody ?
            {base:naiBody.input,negative:naiBody.parameters.negative_prompt,
                characters:naiBody.parameters.characterPrompts.map(role=>({positive:role.prompt,negative:role.uc}))} :
            compileImagePrompt(protocol,draft,style);
        const value = protocol==='nai' ? JSON.stringify(compiled,null,2) :
            protocol==='comfy' ? [compiled.positive,compiled.negative && '负面词\n'+compiled.negative].filter(Boolean).join('\n\n') : compiled.base;
        if (host.navigator.clipboard?.writeText) await host.navigator.clipboard.writeText(value);
        else {
            const box = document.createElement('textarea');
            box.value = value; dialog.append(box); box.select();
            try { if (!document.execCommand('copy')) throw Error('浏览器未授予复制权限。'); }
            finally { box.remove(); }
        }
        setStatus('已复制实际生图提示词。');
    }
    function loadHistory() {
        if (!detail?.plan) return;
        const source = openHistorySource(detail);
        const {model, plan, draw, seed} = detail;
        field('imageProvider').value = detail.imageProvider || 'official';
        if(detail.imageProtocol==='comfy' || detail.imageProvider==='comfy') {
            if(!detail.comfyWorkflow)throw Error('这张历史图片缺少原工作流，无法载入编辑。');
            settings().comfyWorkflow=structuredClone(detail.comfyWorkflow);
            settings().comfyPromptMode=detail.comfyPromptMode || 'tags';
            settings().activeComfyProfile='';
            field('comfyPromptMode').value=settings().comfyPromptMode;
            showComfyWorkflow(settings().comfyWorkflow);save();comfyProfiles?.refresh();
        }
        if (detail.imageProvider === 'other') {
            const protocol = detail.imageProtocol || 'openai';
            field('otherProtocol').value = protocol;
            if (nativeProtocols.includes(protocol)) {
                field(protocol + 'Model').value = model;
                syncImageFields();
                field(protocol + 'Aspect').value = detail.nativeOptions?.aspect ?? defaults[protocol + 'Aspect'];
                field(protocol + 'Resolution').value = detail.nativeOptions?.resolution ?? defaults[protocol + 'Resolution'];
                if (protocol === 'grok') field('grokQuality').value = detail.nativeOptions?.quality ?? 'auto';
                if (protocol==='seedream' || protocol==='minimax') field(protocol+'Watermark').value=detail.nativeOptions?.watermark ?? 'default';
            } else {
                field('otherModel').value = model;
                field('otherSize').value = detail.otherSize || 'auto';
                if (!isGptImageModel(model)) field('otherReply').value = detail.otherReply || defaults.otherReply;
            }
        }
        if(detail.imageProtocol==='gemini')field('geminiTransport').value=detail.nativeOptions?.transport ?? 'interactions';
        field('naiModel').value = knownNaiModel(detail.naiModel) ?? knownNaiModel(model) ?? MODELS[0];
        if ((detail.imageProtocol || 'nai') === 'nai') {
            field('naiReferenceEnabled').checked = !!detail.naiReference?.enabled;
            for (const [key,input] of Object.entries(naiRefInputs)) field(input).value = detail.naiReference?.[key] ?? NAI_REFERENCE_DEFAULTS[key];
        }
        setDraw({...draw, seed, count:1}); saveDraw();
        syncImageFields();
        const editable = detail.requestPlan ? {...detail.requestPlan,
            characters:detail.requestPlan.characters.map(role => ({...role,
                identity:role.imageToken ? {...role.identity,imageToken:role.imageToken} : role.identity,useReferenceImage:!!role.imageToken}))} : plan;
        const referenceState=historyDraftReference(detail);
        if ((detail.imageProtocol || 'nai')==='nai' && referenceState?.referenceSettings) {
            setNaiStyleOptions(referenceState.referenceSettings.naiStyleReference,referenceState.referenceSettings.sendOriginal);
        }
        if(referenceState?.referenceSettings)field('sendStyleOriginal').checked=referenceState.referenceSettings.sendOriginal;
        setDraft(editable,source.index === null ? null : source,!!detail.requestStyle,detail.requestStyle,{...referenceState,history:true});
        go('prompts');
        setStatus('已载入当时的提示词、参数与种子。'+(referenceState?.inferred ? '此旧图未完整记录原图设置，缺失项已沿用当前画风控件，可在画风中调整。' : ''));
    }
    async function removeHistory() {
        await manageImageHistory(async record=>{
            if (!await feedback.confirm('删除这张插画及其出图记录？',{title:'删除插画',accept:'删除',danger:true})) return;
            const temporary = temporaryPictures.get(record.source) ?? [];
            if (temporary.some(row=>row.id===record.id)) {
                temporaryPictures.set(record.source,temporary.filter(row=>row.id!==record.id));
            } else await pictures.drop(record.id);
        });
    }
    async function manageImageHistory(update) {
        if (!detail?.id || historyManaging) return;
        historyManaging=true;
        const record=detail;
        try {
            await update(record);
            await loadImageHistory(record.id);
            await refresh();
        } catch(error) {
            if (field('imageLibrary').open) field('historyLabel').textContent=error.message;
        } finally { historyManaging=false; }
    }
    async function raster(file,maxSide=1536) {
        const url = URL.createObjectURL(file);
        try {
            const img = new Image(); img.src = url; await img.decode();
            const scale = Math.min(1, maxSide / Math.max(img.naturalWidth,img.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1,Math.round(img.naturalWidth * scale));
            canvas.height = Math.max(1,Math.round(img.naturalHeight * scale));
            const draw = canvas.getContext('2d'); draw.fillStyle = 'white';
            draw.fillRect(0,0,canvas.width,canvas.height); draw.drawImage(img,0,0,canvas.width,canvas.height);
            return canvas.toDataURL('image/png');
        } finally { URL.revokeObjectURL(url); }
    }
    function showRequestPreview() {
        field('requestPreview').textContent = requestLog[text('requestStage')] || '还没有发送这一步的请求。';
    }
    function showTaskPreset() {
        field('taskPresetText').value = taskPresetText(settings().taskPresets,text('taskPreset'));
    }
    function syncRecovery() {
        const button=field('retryDrawing');
        button.hidden = !recovery || !recovery.valid();
        if (!button.hidden) button.textContent = recovery.label;
    }
    async function recoverPhase(signal,{attempt,retry,valid,label}) {
        recovery=undefined;
        syncRecovery();
        try { return await attempt(); }
        catch(error) {
            if (!disposed && valid() && (!signal.aborted || error.comfyTask || error.comfySubmissionUnknown)) {
                recovery={valid,submissionUnknown:!!error.comfySubmissionUnknown,
                    label:error.comfyTask ? '取回原 ComfyUI 任务' : error.comfySubmissionUnknown ? '检查队列后重新提交' : label,
                    retry:nextSignal=>retry(nextSignal,error.comfyTask)};
                syncRecovery();
            }
            throw error;
        }
    }
    function lock(value) {
        for (const element of dialog.querySelectorAll('[data-lock]')) element.disabled = value;
        field('cancel').hidden = !value;
        if (!value) {
            field('comfyDelete').disabled = !settings().comfyWorkflow;
            field('styleRemove').disabled = !activeStyle();
            field('styleUpdate').disabled = !activeStyle();
            field('styleReanalyze').disabled = !activeStyle()?.imageId;
            syncArtistEditorButtons();
            field('presetDelete').disabled = builtInPresets.some(preset => preset.id === text('drawPreset'));
            syncPosterControls();
            describeRecipe();
            comicView.availability();
            syncRecovery();
        }
    }
    async function run(action, rethrow=false, parentSignal, fromQueue=false) {
        if (storageView?.busy) { if(rethrow) throw Error('正在迁移或清理，请等待完成。');return; }
        if (job) { if (rethrow) throw Error('已有任务正在运行，请等待它完成。'); return; }
        const resumeQueue=workQueue && !fromQueue && !workQueue.state().paused;
        if (resumeQueue) workQueue.pause();
        job = new AbortController();
        const controller=job, cancelParent=()=>controller.abort(parentSignal?.reason);
        if (parentSignal?.aborted) cancelParent();
        else parentSignal?.addEventListener('abort',cancelParent,{once:true});
        lock(true);
        setStatus('');
        try {
            stage('读取设置');
            job.signal.throwIfAborted();
            return await action(job.signal);
        } catch(error) {
            if (!disposed) {
                if (error.comfySubmissionUnknown) notify(error.message, 'warning');
                else if (job.signal.aborted) setStatus('已取消等待。此前已完成的图片保留。', 'warning');
                else notify(phase + '失败 · ' + error.message, 'error');
            }
            if (rethrow) throw error;
        } finally {
            parentSignal?.removeEventListener('abort',cancelParent);
            job = null;
            if (!disposed) {
                lock(false); field('progressBox').hidden = true;
                styleProfiles?.refresh(); void styleProfiles?.syncCard(); comfyProfiles?.refresh();vibeView?.describe();
                if (resumeQueue) workQueue.resume();
            }
        }
    }
    async function rewriteSelected(target,fields,directions,signal) {
        const connection=readConnections({vision:true});
        if (!connection.visionKey || !connection.visionModel) throw Error('请在「连接」中填写视觉提示词 API 的模型与密钥。');
        if (target.useOriginalStyle) {
            connection.artistString=target.artistString;
            connection.imageProtocol=target.imageProtocol || connection.imageProtocol;
        } else await prepareArtist(connection,signal);
        const valid=target.valid ?? (()=>true);
        stage('重写所选画面细节');
        return recoverPhase(signal,{
            attempt:()=>rewriteScene(connection,connection.visionKey,target.plan,fields,directions,signal),
            retry:async nextSignal=>target.submit(await rewriteSelected(target,fields,directions,nextSignal),nextSignal),
            valid,label:'重试重写提示词'
        });
    }
    async function analyze(file, signal) {
        const connection = readConnections();
        const scope=archiveScope(context()), valid=()=>scope===archiveScope(context());
        if (file.size>16*1024*1024) {
            throw Error('请选择 16 MB 内的 PNG、JPEG 或 WebP 参考图。');
        }
        const original=await referenceBlob(file);
        signal.throwIfAborted();
        const name=String(file.name || '参考图').replace(/\.[^.]+$/, '').slice(0,70) || '参考图画风';
        const warnings=[];
        stage('优先读取图片内嵌提示词');
        const metadata=await readImageMetadata(original,{maxBytes:16*1024*1024,maxTextBytes:128*1024,
            decodePixels:decodeReferencePixels,onWarning:message=>warnings.push(message)});
        signal.throwIfAborted();
        const canUsePixels=supportsStyleImage(connection) && (connection.imageProtocol!=='nai' || settings().sendNaiStyle!==false);
        const naiOptions=connection.imageProtocol==='nai'?{...readNaiStyleOptions(),enabled:settings().sendNaiStyle!==false}:undefined;
        let extracted, note='';
        if (metadata) {
            let embeddedPrompt={name,positive:metadata.positive,negative:metadata.negative || '',mode:'adaptive'};
            if (connection.visionModel && connection.visionKey) {
                stage('从作者原提示词中提取可复用画风');
                try {embeddedPrompt=await analyzeArtistTemplate(connection,connection.visionKey,embeddedPrompt,signal);}
                catch(error) {signal.throwIfAborted(); note='原文已保存，画风分析未完成：'+error.message;}
            } else note='原文已保存，配置视觉提示词 API 后可分析画风片段。';
            const metadataImageOnly=canUsePixels && artistTemplateStatus(embeddedPrompt)==='pending';
            if(metadataImageOnly)note+=' 本轮只用原图，未分析的原文不会混入新画面。';
            extracted={embeddedPrompt,metadataImageOnly,metadataSource:metadata.source,metadataParameters:metadata.parameters,
                metadataWarnings:[...new Set([...warnings,...(metadata.warnings || [])])]};
        } else {
            if (!connection.visionModel || !connection.visionKey) {
                if(!canUsePixels)throw Error('图片没有可读取的内嵌提示词。请配置视觉提示词 API 提取，或选择支持附图的生图线路后先保存原图。');
                extracted={};note='已先保存为原图画风参考，文字提取可稍后补充。';
            } else {
                stage('未读到内嵌提示词，等待视觉模型看图提取');
                const data=await raster(original);signal.throwIfAborted();
                const visualConnection=readConnections({vision:true});
                if(canUsePixels) {
                    try {extracted=await extractStyle(visualConnection,visualConnection.visionKey,data,signal);}
                    catch(error) {signal.throwIfAborted();extracted={};note='文字提取未完成，已先保存原图参考，可稍后重提取：'+error.message;}
                } else extracted=await recoverPhase(signal,{attempt:()=>extractStyle(visualConnection,visualConnection.visionKey,data,signal),
                    retry:next=>analyze(file,next),valid,label:'重试看图提取画风'});
                if(warnings.length)note+=(note?' ':'')+'图片元数据读取提示：'+warnings.join(' ');
            }
        }
        signal.throwIfAborted();
        if (!valid() || disposed) throw Error('角色聊天已切换，请重新选择参考图。');
        const imageId = uniqueId();
        await pictures.putStyleImage(imageId,original);
        if (signal.aborted || !valid() || disposed) {
            await pictures.removeStyleImage(imageId).catch(()=>{});
            signal.throwIfAborted();
            throw Error('角色聊天已切换，请重新选择参考图。');
        }
        signal.throwIfAborted();
        if (!valid() || disposed) throw Error('角色聊天已切换，请重新选择参考图。');
        addStyle({name,...extracted,reference:true,imageId,sendOriginal:true,...(naiOptions?{naiStyleReference:naiOptions}:{})}, false);
        if (!qualityTouched && !Object.hasOwn(settings().draw ?? {},'quality')) {
            field('quality').checked=true;
            saveDraw();
        }
        if (extracted.embeddedPrompt && artistTemplateStatus(extracted.embeddedPrompt)!=='ready') field('metadataCard').open=true;
        notify((metadata?'已读取 '+metadata.source+' 并保存原提示词。':STYLE_FIELDS.some(key=>extracted[key])?'已通过看图提取并保存画风。':'已保存参考原图。')+(naiOptions?.enabled?' NAI 出图将附精确画风原图，可能额外消耗 Anlas，可在画风中关闭。':canUsePixels?' 出图会发送原图参考，可在画风中关闭。':'')+(note?' '+note:''),note?'warning':'success');
    }
    async function referenceBlob(blob) {
        if (!blob || blob.size>16*1024*1024) throw Error('参考图不存在或超过 16 MB。');
        const bytes=new Uint8Array(await blob.slice(0,16).arrayBuffer());
        const png=[137,80,78,71,13,10,26,10];
        const type=bytes.length>=8 && png.every((value,index)=>bytes[index]===value) ? 'image/png' :
            bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 ? 'image/jpeg' :
            bytes.length>=12 && new TextDecoder('ascii').decode(bytes.subarray(0,4))==='RIFF' &&
                new TextDecoder('ascii').decode(bytes.subarray(8,12))==='WEBP' ? 'image/webp' : '';
        if (!type) throw Error('无法识别参考图，请上传 PNG、JPEG 或 WebP 原图。');
        return blob.type===type ? blob : new Blob([blob],{type});
    }
    async function decodeReferencePixels(bytes,mime) {
        const blob=new Blob([bytes],{type:mime});
        const url=URL.createObjectURL(blob);
        try {
            const image=new Image(); image.src=url; await image.decode();
            const width=image.naturalWidth,height=image.naturalHeight;
            if (!width || !height || width*height>16000000) throw Error('参考图像素超过隐写读取上限。');
            const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=height;
            const context=canvas.getContext('2d',{willReadFrequently:true});
            if (!context) throw Error('无法创建图片元数据读取画布。');
            context.drawImage(image,0,0);
            return {width,height,data:context.getImageData(0,0,width,height).data};
        } finally {URL.revokeObjectURL(url);}
    }
    async function visualStyleFromSaved(signal) {
        const style=activeStyle(), connection=readConnections({vision:true});
        if (!style?.imageId) throw Error('当前画风没有保存原图，请重新上传。');
        if (!connection.visionModel || !connection.visionKey) throw Error('请先配置支持看图的视觉提示词 API。');
        stage('读取原图并提取绘画方式');
        const blob=await pictures.getStyleImage(style.imageId);
        if (!blob) throw Error('原图不存在，请重新上传。');
        const data=await raster(blob);
        signal.throwIfAborted();
        const extracted=await extractStyle(connection,connection.visionKey,data,signal);
        signal.throwIfAborted();
        if (disposed || !dialog.open || activeStyle()?.id!==style.id) throw Error('当前参考画风已变化，请重新选择。');
        addStyle({name:(style.name+' · 看图').slice(0,70),...extracted,reference:true,imageId:style.imageId},false);
        setStatus('已另存看图提取画风，原来的内嵌提示词版本仍保留。');
    }

    async function styleImage(style,connection,signal) {
        if (style?.artist) return;
        if(!style?.imageId) {
            if(style?.reference && connection.referenceSettings?.sendOriginal===true)throw Error('本轮要求发送画风原图，但原图记录已丢失。请重新上传或明确关闭原图参考。');
            return;
        }
        describeReferenceTransport(style,connection);
        const nai=connection.imageProtocol==='nai';
        const options=connection.referenceSettings?.naiStyleReference ?? style.naiStyleReference ?? readNaiStyleOptions();
        const enabled=connection.referenceSettings?.sendOriginal ?? (nai ? style.naiStyleReference?.enabled ?? checked('sendNaiStyle') : style.sendOriginal!==false);
        const hasText=!!style.embeddedPrompt && style.metadataImageOnly!==true || STYLE_FIELDS.some(key=>style[key]) || !!style.positive || Object.values(style.techniques ?? {}).some(Boolean) || Object.values(style.signature ?? {}).some(Boolean);
        if(!hasText && (!supportsStyleImage(connection) || !enabled)) throw Error('这套画风只有原图。请启用原图参考，或先从原图提取文字画风后再使用文字模式。');
        if (!supportsStyleImage(connection)) {
            if (enabled || connection.referenceSettings?.sendOriginal) throw Error('所选线路未确认能发送画风原图。请在连接中选择对应原生图片协议，或按服务商说明确认兼容接口的参考图传输方式；也可明确关闭原图，只用文字画风。');
            return;
        }
        if (!enabled) return;
        try {
            if (nai) {
                stage('准备 NAI 原图精确画风参考');
                const prepared=await naiStyleCache.prepare(style.imageId,{v5:(knownNaiModel(connection.imageModel) ?? connection.naiModel)===MODELS[1],fit:options.fit || 'contain'},signal);
                signal?.throwIfAborted();
                if(connection.referenceImageHash && !prepared.sourceHash) throw Error('当前浏览器无法核对历史原图，请重新选择原图后开始新任务。');
                if(connection.referenceImageHash && connection.referenceImageHash!==prepared.sourceHash) throw Error('历史记录使用的画风原图已被替换，请重新选择原图。');
                connection.preparedNaiStyleReference={...options,fit:options.fit || 'contain'};
                connection.preparedNaiStyleImageHash=prepared.sourceHash;
                return {...prepared,options:connection.preparedNaiStyleReference};
            }
            const saved=await pictures.getStyleImage(style.imageId);signal?.throwIfAborted();
            if(!saved)throw Error('保存的画风原图不存在。');
            const blob=await referenceBlob(saved);
            const sourceHash=await fingerprintReference(blob,host.crypto,connection.referenceImageHash,signal);
            connection.preparedStyleImageHash=sourceHash;
            const buffer=new Uint8Array(await blob.arrayBuffer());
            let binary='';for(let i=0;i<buffer.length;i+=32768)binary+=String.fromCharCode(...buffer.subarray(i,i+32768));
            return {image:{blob,type:blob.type,data:btoa(binary)},sourceHash};
        } catch(error) {
            signal?.throwIfAborted();field('referenceTransport').hidden=false;
            field('referenceTransport').textContent='原图未发送 · '+error.message;
            throw Error('画风原图未能读取或处理，本轮未发送生图请求。请重新上传，或明确关闭原图参考后只用文字画风。'+error.message);
        }
    }
    async function listModels(signal, kind = 'vision') {
        const modelField = kind + 'Model';
        const url = text(kind + 'Base'), key = text(kind + 'Key');
        const suffix = kind === 'vision' ? '/chat/completions' : IMAGE_PATHS[text('otherProtocol')];
        stage('等待接口返回模型列表');
        const models = await availableModels(url,key,signal,suffix);
        if (!models.length) {
            setStatus('接口返回空列表，可手填模型名。');
            return;
        }
        if (!dialog.open || disposed) return;
        field('progressBox').hidden = true;
        const model = await feedback.choose('选择' + (kind === 'vision' ? '视觉模型' : '生图模型') + ' · ' + models.length + ' 个',
            models,text(modelField));
        if (model === null || disposed || signal.aborted) return;
        field(modelField).value = model;
        const stored = settings();
        stored[kind + 'Base'] = url;
        stored[modelField] = model;
        if (kind === 'other') {
            stored.imageProvider = 'other';
            stored.otherProtocol = text('otherProtocol');
            stored.otherSize = text('otherSize');
            stored.otherReply = text('otherReply');
        }
        writeKey(kind,url,key);
        save();
        syncImageFields();
        setStatus('已使用模型：' + model);
    }
    async function compile(source, connection, signal, brief, style=selectedDrawingStyle()) {
        if (source.index === null) throw Error('请选择 AI 回复作为画面来源。');
        if (!connection.visionModel || !connection.visionKey) throw Error('请在「连接」中填写视觉模型与密钥。');
        await prepareArtist(connection,signal,style);
        stage('读取' + floorLabel(source.index) + '与角色资料');
        const looks = await drawingLooks(source,connection,signal,brief);
        signal.throwIfAborted();
        if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        stage('等待视觉模型编译提示词');
        const plan = await planScene({...connection,referenceStyle:!!style?.reference},
            connection.visionKey,source,looks,signal,brief);
        if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        return plan;
    }
    async function drawingLooks(source,connection,signal,brief) {
        const ctx = context();
        const reportArchive = result => {
            if (disposed || signal.aborted || !matches(source)) return;
            const messages = {
                read:'已读取 '+result.count+' 位角色的外貌与穿搭',
                empty:'本轮没有匹配到可用的角色档案，继续按正文和角色卡绘制',
                unavailable:'未连接到角色视觉档案，继续按正文和角色卡绘制',
                disabled:'本轮未启用角色档案参考',
                timeout:'档案读取超时，本轮继续按正文和角色卡绘制',
                error:'档案读取失败，本轮继续按正文和角色卡绘制'
            };
            const status = field('archiveStatus');
            status.textContent = '角色档案 · '+(messages[result.status] || '未获得可用资料');
            status.hidden = false;
        };
        const [canon,looks] = await Promise.all([readDrawingCanon(ctx,owner,source,signal),
            optionalLooks(host.__AVS_V4_BRIDGE__,source,{},checked('useArchive'),undefined,brief,reportArchive)]);
        source.cardCanon = canon;
        if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        signal.throwIfAborted();
        const {works,issue} = configuredFandomWorks(fandomSetup());
        const adapted = adaptedDrawingCard(canon);
        if (!works.length || adapted) {
            fandomStatus(issue ? issue + ' 填好前按本卡出图。' : works.length && adapted ? '按角色卡的改编设定出图。' : '');
            return looks;
        }
        const key = JSON.stringify([connection.visionBase,connection.visionModel,
            source.key,source.selectedText ?? source.visualText,canon,brief,works]);
        let discovered = fandomCache.get(key);
        if (!discovered) {
            stage('联网核对原作角色');
            try {
                discovered = await searchFandom(connection,canon,source,brief,works,signal);
                signal.throwIfAborted();
                if (fandomCache.size>=24) fandomCache.delete(fandomCache.keys().next().value);
                fandomCache.set(key,discovered);
            } catch {
                signal.throwIfAborted();
                if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
                fandomStatus('视觉提示词 API 未完成联网搜索，已按本卡设定继续出图。');
                return looks;
            }
        }
        if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        const people = mergeFandomLooks(looks,discovered);
        const found = people.filter(person=>person.identity?.type==='fan');
        fandomStatus(found.length ? '同人资料 · '+found.map(person=>
            (person.identity.workLabel || person.identity.work)+'／'+person.identity.name).join('、') :
            '未核实到原作角色，已按角色卡出图。');
        return people;
    }
    function sceneSelection() {
        const source = selectedSource();
        if (source.index !== null) {
            source.background = priorContext(context(), source.index, Number(text('contextCount')));
            source.focus = text('focus');
        }
        return source;
    }
    function beginIllustration() {
        if (job || field('drawBrief').open) return;
        const source = sceneSelection();
        if (source.index === null) return run(illustrate);
        const form = field('drawBriefForm');
        form.reset();
        const retry = briefRetry && sameFloor(source,briefRetry.source) &&
            source.passage?.start===briefRetry.source.passage?.start && source.passage?.end===briefRetry.source.passage?.end;
        const values = retry ? briefRetry.values : {focus:source.focus};
        for (const key of Object.keys(DRAW_BRIEF_FIELDS)) form.elements.namedItem(key).value = values[key] ?? '';
        briefSource = source;
        field('drawBriefSource').textContent = floorLabel(source.index) + (source.passage ? ' · 指定正文片段' : '');
        field('drawBrief').showModal();
    }
    function submitIllustrationBrief(event) {
        event.preventDefault();
        const source = briefSource, modal = field('drawBrief');
        if (!modal.open || !source || job) return;
        const brief = readDrawBrief(Object.fromEntries(new host.FormData(event.currentTarget)));
        briefSource = undefined;
        modal.close();
        if (!matches(source) || !isSelected(source)) {
            notify('回复已变更，请从当前回复重新打开本轮画面。','warning');
            return;
        }
        briefRetry = {source,values:brief};
        const selected = {...source,focus:''};
        void run(signal=>illustrate(signal,{source:selected,brief}));
    }
    async function createDraft(signal,source=sceneSelection()) {
        const connection = readConnections({vision:true});
        const style=selectedDrawingStyle();
        const plan = await recoverPhase(signal,{attempt:()=>compile(source,connection,signal,undefined,style),
            retry:next=>createDraft(next,source),valid:()=>matches(source),label:'重试提取提示词'});
        setDraft(plan,source,checked('applyStyle'));
        go('prompts');
        setStatus('草稿已就绪，可编辑后出图。');
    }
    function redrawConnection(record) {
        const connection = readConnections();
        connection.artistString=record.requestStyle?.artist ?? record.artistString ?? undefined;
        connection.referenceImageHash=record.referenceImageHash;
        connection.preparedVibes=record.preparedVibes ?? null;
        connection.referenceSettings=record.referenceSettings ?? (typeof record.styleReferenceMode==='string' ?
            {sendOriginal:record.styleReferenceMode.includes('原图')} : undefined);
        const imageProtocol = record.imageProtocol || 'nai';
        const imageProvider = record.imageProvider || 'official';
        if (imageProtocol==='comfy') {
            endpoint(connection.comfyBase,IMAGE_PATHS.comfy);
            return {...connection,imageProtocol,imageProvider,imageKey:connection.comfyKey,imageBase:connection.comfyBase,
                imageModel:record.model,comfyWorkflow:record.comfyWorkflow,comfyPromptMode:record.comfyPromptMode};
        }
        const kind = nativeProtocols.includes(imageProtocol) ? imageProtocol : imageProvider === 'other' ? 'other' : 'nai';
        const imageBase = connection[kind + 'Base'];
        endpoint(imageBase,IMAGE_PATHS[imageProtocol]);
        return {...connection,imageProtocol,imageProvider,imageBase,imageKey:connection[kind + 'Key'],imageModel:record.model,
            naiModel:record.naiModel || knownNaiModel(record.model) || connection.naiModel,
            naiReferenceRelay:imageProtocol==='nai' && imageProvider==='other' && naiRelayApproved(imageBase),otherSize:record.otherSize,
            openaiReferenceMode:readOpenAIReferenceMode(imageBase,record.model),
            ...(imageProtocol==='gemini'?{geminiTransport:record.nativeOptions?.transport ?? 'interactions'}:{}),
            otherReply:record.otherReply,naiReference:record.naiReference,
            [imageProtocol + 'Aspect']:record.nativeOptions?.aspect,
            [imageProtocol + 'Resolution']:record.nativeOptions?.resolution,
            ...(['seedream','minimax'].includes(imageProtocol)?{[imageProtocol+'Watermark']:record.nativeOptions?.watermark ?? 'default'}:{}),
            ...(imageProtocol === 'grok' ? {grokQuality:record.nativeOptions?.quality ?? 'auto'} : {})};
    }
    function validateImageConnection(connection) {
        if (connection.imageProtocol==='comfy') return validateComfyWorkflow(connection.comfyWorkflow);
        if (connection.imageProvider === 'official' && !connection.imageKey) throw Error('请在「连接」中填写 NovelAI Token。');
        const provider = NATIVE_IMAGE_PROVIDERS[connection.imageProtocol];
        if (provider && !connection.imageKey) throw Error('请在「连接」中填写 ' + provider.label + ' 的 API Key。');
        if (!connection.imageModel) throw Error('请在「连接」选择或填写生图模型。');
    }
    async function compileComic(source,spec,signal) {
        const connection = readConnections({vision:true});
        if (!connection.visionModel || !connection.visionKey) throw Error('请在「连接」中填写视觉模型与密钥。');
        const style = selectedDrawingStyle();
        await prepareArtist(connection,signal,style);
        const input = source.passage ? source : withPassage(source,{start:0,end:source.visualText.length,text:source.visualText});
        stage('读取第 '+source.index+' 楼的故事与角色资料');
        const looks = await drawingLooks(input,connection,signal);
        signal.throwIfAborted();
        if (!matches(source)) throw Error('原楼层已变更。');
        stage('规划 '+spec.count+' 格漫画');
        const plan = await planComic({...connection,referenceStyle:!!style?.reference},connection.visionKey,input,looks,spec,signal);
        if (!matches(source)) throw Error('原楼层已变更。');
        return plan;
    }
    async function comicGenerationOptions(original,signal,source=sceneSelection()) {
        if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        const connection = original ? redrawConnection(original) : readConnections({image:true});
        validateImageConnection(connection);
        const selectedStyle=original ? original.requestStyle : selectedDrawingStyle();
        if (!original) await prepareArtist(connection,signal,selectedStyle);
        signal.throwIfAborted();
        if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        const draw=original ? {...original.draw,seed:null,count:1} : readDraw();
        const style=original ? original.requestStyle : connection.artistString ?
            {name:connection.artistString.name,artist:connection.artistString} : selectedStyle;
        return {connection,draw,style,scope:archiveScope(context()),cardKey:fandomCardKey(context()),
            fandomWorks:configuredFandomWorks(fandomSetup()).works,source};
    }
    async function scanComicPageArt(blobs,signal) {
        const connection = readConnections();
        if (!connection.visionModel || !connection.visionKey) throw Error('请在「连接」中填写支持读图的视觉模型与密钥。');
        const images = [];
        for (const blob of blobs) {
            signal.throwIfAborted();
            images.push(await raster(blob,768));
        }
        signal.throwIfAborted();
        return scanComicArt(connection,images,signal);
    }
    async function generationDetails(blob,request,connection,draw,plan,style,references) {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        try { img.src=url; await img.decode(); }
        finally { URL.revokeObjectURL(url); }
        const {body,model} = request;
        const protocol = connection.imageProtocol;
        const native = NATIVE_IMAGE_PROVIDERS[protocol];
        const nativeOptions = native ? {
            ...(protocol==='gemini'?{transport:geminiImageTransport(connection)}:{}),
            aspect:connection[protocol+'Aspect'] ?? body.aspect_ratio ?? body.response_format?.aspect_ratio,
            resolution:connection[protocol+'Resolution'] ?? body.resolution?.toUpperCase() ?? body.response_format?.image_size,
            quality:body.quality,
            ...(['seedream','qwen','minimax'].includes(protocol)?{size:body.size ?? body.parameters?.size}:{}),
            ...(['seedream','minimax'].includes(protocol)?{watermark:connection[protocol+'Watermark'] ?? 'default'}:{}),
            ...(protocol==='minimax'?{promptEnhancement:body.images?.length?'required':'disabled'}:{})
        } : undefined;
        const form = body instanceof FormData;
        const result = {date:Date.now(),model,naiModel:connection.naiModel,styleName:style?.name,
            ...(protocol==='minimax'?generatedImageInfo(blob):{}),
            scope:archiveScope(context()),cardKey:fandomCardKey(context()),retentionManaged:true,
            ...(request.vibeReferences && {vibeReferences:request.vibeReferences,preparedVibes:request.vibeSnapshot ?? connection.preparedVibes}),
            ...(style?.artist && {artistString:style.artist}),
            ...(request.referenceUsage && {referenceUsage:request.referenceUsage}),
            ...(request.styleImage && (connection.preparedNaiStyleImageHash || connection.preparedStyleImageHash) && {referenceImageHash:connection.preparedNaiStyleImageHash || connection.preparedStyleImageHash}),
            ...(style?.reference && {styleReferenceMode:(request.styleImage?'原图＋':'')+
                styleSourceLabel(style),
                styleMetadataSource:style.metadataSource,
                referenceSettings:{sendOriginal:!!request.styleImage,...(request.styleImage && connection.preparedNaiStyleReference ?
                    {naiStyleReference:{...connection.preparedNaiStyleReference}} : {})}}),
            fandomSources:(plan.characters ?? []).filter(role=>role.fandomSource).map(role=>({name:role.label,url:role.fandomSource})),
            imageProvider:connection.imageProvider,imageProtocol:protocol,
            otherSize:protocol==='openai' ? (form ? body.get('size') : body.size) : undefined,
            otherReply:protocol==='openai' && (form ? body.get('response_format') : body.response_format)==='b64_json' ? 'b64_json' : undefined,
            draw,nativeOptions,naiReference:protocol==='nai' && references.length ? connection.naiReference : undefined,
            identityImages:references.map(ref=>ref.name),resultSize:{width:img.naturalWidth,height:img.naturalHeight},
            seed:request.comfy?.seed ?? body.parameters?.seed,
            plan:protocol==='nai' ? {base:body.input,negative:body.parameters.negative_prompt,
                characters:(body.parameters.characterPrompts ?? []).map(role=>({positive:role.prompt,negative:role.uc}))} :
                {base:request.prompt,negative:'',characters:[]}};
        if (protocol==='nai') {
            const params=body.parameters;
            result.draw={...draw,width:params.width,height:params.height,steps:params.steps,scale:params.scale,
                sampler:params.sampler,rescale:params.cfg_rescale,quality:params.qualityToggle};
        }
        if (request.comfy) {
            const {workflow,mode,positive,negative}=request.comfy;
            Object.assign(result,{comfyWorkflow:workflow,comfyPromptMode:mode,plan:{base:positive,negative,characters:[]}});
        }
        if (plan.shot) result.requestPlan={shot:plan.shot};
        return result;
    }
    async function drawComicPanel(panel,cell,index,options,signal,pending) {
        if (!pending.prepared) {
            const {connection,draw,style} = pending.original ? options : {...options,...comicPanelOptions(options.connection,options.draw,cell,index)};
            const space = panel.letters.some(letter=>letter.text.trim()) ? ', natural areas of uncluttered background where composition allows' : '';
            if (options.fandomWorks.length && !options.canon) options.canon = await readDrawingCanon(context(),owner,options.source,signal);
            const scene = scopeFandom(panel.scene,adaptedDrawingCard(options.canon) ? [] : options.fandomWorks);
            const plan = {...scene,base:scene.base+', single text-free comic panel, artwork to the edges'+space,
                negative:[scene.negative,'text, lettering, speech bubbles, panel borders, caption bands, letterbox bars'].filter(Boolean).join(', ')};
            const reference = await styleImage(style,connection,signal);
            const references = await identityImages(plan,connection,options.scope,signal,reference);
            signal.throwIfAborted();
            const request = await prepareImageRequest(connection,plan,style,draw,references,reference,signal);
            pending.prepared={connection,draw,style,scene,plan,references,request};
        }
        const {connection,draw,style,scene,plan,references,request}=pending.prepared;
        const blob = await generate(connection,connection.imageKey,request,signal,()=>stage('读取第 '+(index+1)+' 格回图'),pending.task);
        const generation = await generationDetails(blob,request,connection,draw,plan,style,references);
        return {blob,generation:{...generation,scope:options.scope,cardKey:options.cardKey,requestPlan:scene,requestStyle:style}};
    }
    async function drawPoster(signal, previous, revision) {
        const scope = archiveScope(context()), id = previous?.poster.id ?? text('posterPerson');
        const cardKey=fandomCardKey(context());
        const brief = text('posterBrief');
        const selectedStyle=previous ? previous.requestStyle : selectedDrawingStyle();
        const valid=()=>scope===archiveScope(context()) && (!!previous || id===text('posterPerson'));
        if (!scope || !id || previous && previous.poster.scope!==scope) throw Error('请在该档案所属聊天中选择女性角色。');
        stage('读取所选角色的视觉档案');
        const character = posterCharacter(await readPosterArchive(id),id);
        signal.throwIfAborted();
        if (scope!==archiveScope(context())) throw Error('角色聊天已切换，请重新选择。');
        const options = previous ? {connection:redrawConnection(previous),draw:{...previous.draw,seed:null,count:1}} :
            posterOptions(readConnections({vision:true,image:true}),readDraw());
        const {connection,draw} = options;
        validateImageConnection(connection);
        if (!previous) await prepareArtist(connection,signal,selectedStyle);
        const style = previous ? previous.requestStyle : connection.artistString ?
            {name:connection.artistString.name,artist:connection.artistString} : selectedStyle;
        let plan = revision ?? previous?.requestPlan;
        if (!plan) {
            if (!connection.visionKey || !connection.visionModel) throw Error('请在「连接」中填写视觉提示词 API 的模型与密钥。');
            stage('按档案编写立绘提示词');
            const makePlan=async next=>recoverPhase(next,{attempt:()=>planPoster(connection,connection.visionKey,character,brief,next),
                retry:async retrySignal=>drawPoster(retrySignal,previous,await makePlan(retrySignal)),valid,label:'重试提取海报提示词'});
            plan = await makePlan(signal);
        }
        const reference = await styleImage(style,connection,signal);
        signal.throwIfAborted();
        if (scope!==archiveScope(context())) throw Error('角色聊天已切换，请重新选择。');
        const request = await prepareImageRequest(connection,plan,style,draw,[],reference,signal);
        const finish=async (next,task)=>{
            if (!valid()) throw Error('角色聊天已切换，请重新选择。');
            stage(task ? '等待原 ComfyUI 海报' : '等待 '+modelLabel(request.model)+' 生成角色海报');
            const blob=await recoverPhase(next,{attempt:()=>generate(connection,connection.imageKey,request,next,()=>stage('读取角色海报回图'),task),
                retry:finish,valid,label:'按已写好的提示词重新出图'});
            const details = await generationDetails(blob,request,connection,draw,plan,style,[]);
            const pictureId = uniqueId(), source = JSON.stringify(['poster',scope,id]);
            const row = {...details,id:pictureId,scope,cardKey,seriesId:previous?.seriesId || previous?.id || pictureId,
                title:previous?.title || character.name,poster:{scope,id,name:character.name},source,text:'',index:null,
                blob,requestPlan:plan,requestStyle:style};
            let saved = true;
            try { await pictures.add(row); }
            catch { saved = false; temporaryPictures.set(source,[row,...(temporaryPictures.get(source) || [])]); }
            if (disposed) return;
            if (valid()) {
                posterPreview = row;
                paintPoster();
                if (activePage==='poster' && !field('posterResult').hidden) field('posterResult').scrollIntoView({block:'nearest'});
            }
            notify('已生成' + character.name + '的角色海报。'+(saved ? '可在插图库查看。' : '本机保存失败，可下载原图。'));
        };
        return finish(signal);
    }
    function historyDraftReference(record) {
        let referenceSettings=record.referenceSettings ?? (typeof record.styleReferenceMode==='string' ?
            {sendOriginal:record.styleReferenceMode.includes('原图')} : undefined);
        let inferred=false;
        if (!referenceSettings && record.requestStyle?.reference && record.requestStyle.imageId) {
            const {enabled,...savedOptions}=record.requestStyle.naiStyleReference ?? {};
            referenceSettings={sendOriginal:record.referenceImageHash ? true : typeof record.requestStyle.sendOriginal==='boolean' ? record.requestStyle.sendOriginal : typeof enabled==='boolean' ? enabled : (record.imageProtocol && record.imageProtocol!=='nai'?checked('sendStyleOriginal'):checked('sendNaiStyle')),
                naiStyleReference:{...readNaiStyleOptions(),...savedOptions}};
            inferred=true;
        }
        if (!referenceSettings && !record.referenceImageHash) return undefined;
        return {referenceSettings,referenceImageHash:record.referenceImageHash,...(inferred?{inferred:true}:{})};
    }
    function applyDraftReference(connection,style) {
        if (draftReference?.history) {
            if (style!==chosenArtStyle()) return connection;
            if (style?.artist) connection.artistString=structuredClone(style.artist);
            else delete connection.artistString;
            if (!style?.reference) {
                delete connection.referenceSettings;
                delete connection.referenceImageHash;
                return connection;
            }
        } else if (!style?.reference || style!==draftStyle || !draftReference) return connection;
        if (draftReference.referenceSettings) connection.referenceSettings=structuredClone(draftReference.referenceSettings);
        else delete connection.referenceSettings;
        if (draftReference.referenceImageHash) connection.referenceImageHash=draftReference.referenceImageHash;
        else delete connection.referenceImageHash;
        return connection;
    }
    async function illustrate(signal, {edited = false, previous = null, recipeComparison = false, source = sceneSelection(), brief, revision} = {}) {
        if (previous) {
            if (previous.source !== source.key || previous.text !== source.text) throw Error('原回复已切换，请从原楼层的历史重画。');
            if (previous.identityImages?.length && !previous.requestPlan) {
                throw Error('此旧图使用了人物参考图。请从原文重新提取草稿，以应用当前保存的参考图。');
            }
            source = previous.passage ? withPassage(source,previous.passage) : selectedFloor();
        }
        const useDraft = edited || !!previous || source.index === null;
        const selectedStyle=previous && !recipeComparison ? previous.requestStyle :
            useDraft && !recipeComparison ? chosenArtStyle() : selectedDrawingStyle();
        const connection = previous && !recipeComparison ? redrawConnection(previous) : readConnections({vision:!useDraft, image:true});
        if (useDraft && !previous && !recipeComparison) applyDraftReference(connection,selectedStyle);
        if (recipeComparison && !comparableRecipe(previous,connection)) throw Error('对照需要与原图相同的生图线路和模型。');
        let draw = previous && !recipeComparison ? {...previous.draw,seed:null,count:1} : readDraw();
        if (recipeComparison) draw = {...draw,seed:previous.seed ?? null,count:1};
        validateImageConnection(connection);
        if (!previous || recipeComparison) await prepareArtist(connection,signal,selectedStyle);
        if (edited && draftAnchor && !isSelected(draftAnchor)) {
            throw Error('草稿来自另一条回复。请选择原楼层，或从当前楼层重新提取草稿。');
        }
        if (!useDraft) {
            const planned=await recoverPhase(signal,{attempt:()=>compile(source,connection,signal,brief,selectedStyle),
                retry:next=>illustrate(next,{source,brief}),valid:()=>matches(source),label:'重试提取提示词'});
            setDraft(planned,source,checked('applyStyle'));
            if (brief) briefRetry = undefined;
        }
        const jobArtist=connection.artistString && {name:connection.artistString.name,artist:connection.artistString};
        const style = previous && !recipeComparison ? previous.requestStyle : jobArtist ?? selectedStyle;
        const initial = revision ?? (previous ? previous.requestPlan ?? previous.plan : getDraft());
        const {works} = configuredFandomWorks(fandomSetup());
        if (useDraft && source.index!==null && works.length && !source.cardCanon) {
            source.cardCanon = await readDrawingCanon(context(),owner,source,signal);
            if (!matches(source)) throw Error('原楼层已变更，请重新选择。');
        }
        const plan = scopeFandom(initial,adaptedDrawingCard(source.cardCanon) ? [] : works);

        if (!previous) saveDraw();
        if (isSelectedFloor(source) && activePage !== 'draw') go('draw');
        const scope = archiveScope(context());
        const cardKey=fandomCardKey(context());
        const valid = () => scope===archiveScope(context()) && matches(source);
        const reference = await styleImage(style,connection,signal);
        const references = await identityImages(plan,connection,scope,signal,reference);
        let completed = 0, storedCount = 0, pending;
        const finish=async (nextSignal,task)=>{
            while (completed<draw.count) {
                const i=completed;
                nextSignal.throwIfAborted();
                if (!valid()) throw Error('原楼层已变更，剩余图片已停止。');
                const seed = draw.seed == null ? '' : (draw.seed + i) % 4294967296;
                const request = pending ??= await prepareImageRequest(connection,plan,style,{...draw,seed},references,reference,nextSignal);
                const {model} = request;
                stage('等待 ' + modelLabel(model) + ' 返回第 ' + (i+1) + '/' + draw.count + ' 张', i, draw.count);
                const blob = await recoverPhase(nextSignal,{label:'按已写好的提示词重新出图',valid,retry:finish,
                    attempt:()=>generate(connection,connection.imageKey,request,nextSignal,()=>stage('读取第 '+(i+1)+' 张回图',i,draw.count),task)});
                const details = await generationDetails(blob,request,connection,draw,plan,style,references);
                const pictureId = uniqueId();
                const row = {...details,id:pictureId,scope,cardKey,seriesId:previous?.seriesId || previous?.id || pictureId,title:previous?.title,
                    source:source.key,text:source.text,index:source.index,passage:source.passage,blob,recipeComparison,
                    requestPlan:plan,requestStyle:style};
                try { await pictures.add(row); storedCount++; }
                catch { temporaryPictures.set(source.key, [row,...(temporaryPictures.get(source.key)||[])]); }
                completed++;
                pending=undefined;
                task=undefined;
                stage('已收到 ' + completed + '/' + draw.count + ' 张',completed,draw.count);
                if (isSelectedFloor(source)) {
                    ++refreshVersion;
                    rows = [row, ...rows.filter(item => item.source === row.source || !item.source)].slice(0,30);
                    paintPreview(row);
                    if (activePage === 'draw' && dialog.open && completed === 1) {
                        field('result').scrollIntoView({block:'nearest'});
                    }
                }
            }
            const target = !isSelectedFloor(source) && source.index !== null ? '，见' + floorLabel(source.index) + '的历史' : '';
            notify('已生成 ' + completed + ' 张插画' + target + '。' + (storedCount < completed ? '部分图片仅保留在本页，请下载原图。' : ''));
        };
        return finish(signal);
    }

    async function prepareImageRequest(connection,plan,style,draw,references,reference,signal) {
        let request=makeImageRequest(connection,plan,style,draw,references,reference);
        if (style?.artist) return request;
        connection.naiPreciseReferenceActive=!!(request.body?.parameters?.director_reference_images?.length || request.body?.parameters?.director_reference_images_cached?.length);
        if(connection.preparedVibes?.images?.length)assertNaiVibeCompatible(connection,request);
        if (!Object.hasOwn(connection,'preparedVibes')) {
            if (connection.vibeConfig?.enabled===false) connection.preparedVibes=null;
            else if (connection.vibeConfig && vibeStore && connection.imageProtocol==='nai' && connection.imageModel===MODELS[0]) {
                const saved=await vibeStore.load(), expected=connection.vibeConfig;
                if(expected.enabled && expected.items.some(item=>item.enabled))assertNaiVibeCompatible(connection,request);
                const items=expected.items.map(item=>{
                    const stored=saved.items.find(row=>row.id===item.id);
                    if ((!stored || stored.hash!==item.hash) && item.enabled) throw Error('本任务使用的氛围参考已删除或替换，请重新加入待画清单。');
                    return stored?{...stored,...item}:null;
                }).filter(Boolean);
                connection.preparedVibes=await prepareNaiVibes(connection,{...expected,items},vibeStore,signal);
            } else connection.preparedVibes=vibeView ? await vibeView.prepare({...connection,artistString:undefined},signal) : null;
        }
        signal?.throwIfAborted();
        return applyNaiVibes(request,connection.preparedVibes);
    }
    function sameJobSource(snapshot) {
        if (snapshot.scope!==archiveScope(context())) return false;
        if (snapshot.kind==='poster') return true;
        return matches(snapshot.source);
    }
    function jobConnection(snapshot) {
        const connection=structuredClone(snapshot.connection), p=connection.imageProtocol;
        for (const kind of keyKinds) if (!connection[kind+'Key']) connection[kind+'Key']=readKey(kind,connection[kind+'Base'] || '');
        const keyKind=p==='comfy'||nativeProtocols.includes(p)?p:connection.imageProvider==='other'?'other':'nai';
        connection.imageKey=connection.imageKey || connection[keyKind+'Key'];
        return connection;
    }
    async function captureDrawingJob(sourceOverride) {
        const kind=sourceOverride?'illustration':activePage==='poster'?'poster':activePage==='comic'?'comic':'illustration';
        const scope=archiveScope(context()), card=fandomCardKey(context()), person=kind==='poster'?text('posterPerson'):undefined;
        const source=sourceOverride ?? (kind==='poster'?{index:null,text:'',key:'poster',visualText:''}:sceneSelection());
        if (kind!=='poster' && source.index===null) throw Error('请先选择一条 AI 回复，手写草稿可直接从提示词页出图。');
        const connection=readConnections({vision:checked('useVisionPreset')}), style=selectedDrawingStyle(), raw={...connection};delete raw.onRequest;
        raw.referenceSettings=referenceSnapshot(style,connection);
        const snapshot={kind,scope,card,source:structuredClone(source),connection:structuredClone(raw),style:structuredClone(style),draw:readDraw(),
            brief:briefRetry && sameFloor(source,briefRetry.source)?structuredClone(briefRetry.values):readDrawBrief(settings().workBrief),
            posterBrief:kind==='poster'?text('posterBrief'):undefined,fandomWorks:configuredFandomWorks(fandomSetup()).works};
        if (vibeStore) {
            const state=await vibeStore.load();
            snapshot.connection.vibeConfig={enabled:state.enabled,normalize:state.normalize,items:state.items.map(({id,hash,enabled,strength,informationExtracted})=>({id,hash,enabled,strength,informationExtracted}))};
        }
        let label='第 '+source.index+' 楼剧情插画';
        if (kind==='poster') {
            snapshot.character=posterCharacter(await readPosterArchive(person),person);
            label=snapshot.character.name+' · 角色海报';
        } else if (kind==='comic') {
            const info=comicView.queueSnapshot();
            if (!info) throw Error('请先为所选楼层生成漫画分镜。');
            Object.assign(snapshot,info);label='第 '+source.index+' 楼 · '+info.title;
            const baseline=info.generationBaseline;
            if (baseline) {
                const old=redrawConnection(baseline);delete old.onRequest;
                snapshot.connection=structuredClone(old);snapshot.style=structuredClone(baseline.requestStyle);
                snapshot.draw={...baseline.draw,count:1,seed:null};
            }
        }
        if (!sameJobSource(snapshot)) throw Error('来源已变更，请重新加入待画清单。');
        return {snapshot,label};
    }
    async function prepareJobPlan(snapshot,connection,signal) {
        let style=snapshot.style;
        connection.artistString=style?.artist;
        await prepareArtist(connection,signal,style);
        if (connection.artistString) style={name:connection.artistString.name,artist:connection.artistString};
        if (!sameJobSource(snapshot)) throw Error('请先打开本任务所属的原聊天和回复版本。');
        const plan=snapshot.plan ?? (snapshot.kind==='poster'?
            await planPoster(connection,connection.visionKey,snapshot.character,snapshot.posterBrief,signal):
            await compile(snapshot.source,connection,signal,snapshot.brief,style));
        signal.throwIfAborted();
        if (!sameJobSource(snapshot)) throw Error('任务来源已变更，本次未提交生图。');
        return {plan,style};
    }
    async function executeDrawingJob(snapshot,signal,task={}) {
        if (!sameJobSource(snapshot)) throw Error('请先打开本任务所属的原聊天和回复版本。');
        const connection=jobConnection(snapshot);
        if(task.checkpointData?.referenceImageHash)connection.referenceImageHash=task.checkpointData.referenceImageHash;
        if (snapshot.kind!=='comic' && (Number(task.checkpointData?.completed)||0)>=snapshot.draw.count) return {imageId:task.checkpointData.lastImageId};
        validateImageConnection(connection);
        if (snapshot.kind==='comic') return executeComicJob(snapshot,connection,signal,task);
        let draw={...snapshot.draw}, config=connection;
        if (snapshot.kind==='poster') ({connection:config,draw}=posterOptions(connection,draw));
        const {plan,style}=await prepareJobPlan({...snapshot,plan:task.checkpointData?.plan ?? snapshot.plan,
            style:task.checkpointData?.style ?? snapshot.style},config,signal);
        let checkpoint={...task.checkpointData,plan,style};
        await task.checkpoint?.(checkpoint);
        const reference=await styleImage(style,config,signal);
        const referenceImageHash=config.preparedNaiStyleImageHash || config.preparedStyleImageHash || reference?.sourceHash || config.referenceImageHash;
        if(referenceImageHash) {checkpoint={...checkpoint,referenceImageHash};await task.checkpoint?.(checkpoint);}
        const references=snapshot.kind==='poster'?[]:await identityImages(plan,config,snapshot.scope,signal,reference);
        let last, completed=Number(task.checkpointData?.completed)||0;
        for (let i=completed;i<draw.count;i++) {
            signal.throwIfAborted();if (!sameJobSource(snapshot)) throw Error('任务来源已变更，其余图片已停止。');
            const seed=draw.seed==null?(i===completed && Number.isInteger(checkpoint.nextSeed)?checkpoint.nextSeed:
                host.crypto.getRandomValues(new Uint32Array(1))[0]):(draw.seed+i)%4294967296;
            checkpoint={...checkpoint,completed:i,nextSeed:seed};await task.checkpoint?.(checkpoint);
            const request=await prepareImageRequest(config,plan,style,{...draw,seed},references,reference,signal);
            stage('绘制清单任务 · 第 '+(i+1)+' / '+draw.count+' 张');
            const blob=await generate(config,config.imageKey,request,signal,()=>stage('读取清单回图'),i===completed?task.comfyTask:undefined);
            const details=await generationDetails(blob,request,config,draw,plan,style,references), pictureId=uniqueId();
            const poster=snapshot.kind==='poster'?{scope:snapshot.scope,id:snapshot.character.id,name:snapshot.character.name}:undefined;
            const source=poster?JSON.stringify(['poster',snapshot.scope,poster.id]):snapshot.source.key;
            last={...details,id:pictureId,seriesId:pictureId,scope:snapshot.scope,cardKey:snapshot.card,
                title:poster?.name,poster,source,text:poster?'':snapshot.source.text,index:poster?null:snapshot.source.index,
                passage:snapshot.source.passage,blob,requestPlan:plan,requestStyle:style};
            try {await pictures.add(last);} catch(error) {temporaryPictures.set(source,[last,...(temporaryPictures.get(source)||[])]);throw Error('已回图但本机保存失败，请在当前图库下载原图。'+error.message);}
            checkpoint={completed:i+1,lastImageId:last.id,plan,style,...(referenceImageHash?{referenceImageHash}:{})};await task.checkpoint?.(checkpoint);
        }
        if (!last) {notify('这项任务的图片已全部保存，请在图库查看。');return {imageId:task.checkpointData?.lastImageId};}
        if (snapshot.kind==='poster' && snapshot.scope===archiveScope(context())) {posterPreview=last;paintPoster();}
        else if (sameJobSource(snapshot) && isSelectedFloor(snapshot.source)) {rows=[last,...rows].slice(0,30);paintPreview(last);}
        notify('清单图片已保存，可查看后确认插入正文。');
        return {imageId:last.id};
    }
    async function executeComicJob(snapshot,connection,signal,task) {
        let record=await pictures.getComic(snapshot.comicSource);
        const fingerprint=value=>JSON.stringify([value.layout,value.pages,value.panels.map(panel=>[panel.id,panel.scene,panel.letters])]);
        if (!record || record.historyId!==snapshot.comicHistory || fingerprint(record)!==snapshot.comicFingerprint) throw Error('分镜已变更，请把最新版重新加入清单。');
        const baseline=record.generationBaseline ?? record.panels.find(panel=>panel.imageId && panel.generation)?.generation;
        if (baseline) connection.preparedVibes=baseline.preparedVibes ?? baseline.vibeSnapshot ?? null;
        connection.artistString=snapshot.style?.artist;await prepareArtist(connection,signal,snapshot.style);
        const style=connection.artistString?{name:connection.artistString.name,artist:connection.artistString}:snapshot.style;
        const options={connection,draw:snapshot.draw,style,scope:snapshot.scope,cardKey:snapshot.card,fandomWorks:snapshot.fandomWorks,source:snapshot.source};
        const spec=comicSpec(record.layout,record.pages);
        let first=true;
        for (let i=0;i<record.panels.length;i++) {
            const panel=record.panels[i];if (panel.imageId) continue;
            signal.throwIfAborted();if (!sameJobSource(snapshot)) throw Error('漫画来源已变更，其余画格已停止。');
            const progress=task.checkpointData ?? {}, done=record.panels.filter(row=>row.imageId).length;
            if (first && (task.comfyTask || task.submissionUnknown) && progress.panelId && progress.panelId!==panel.id) {
                throw Error('原待取回画格已变更，请先核对服务端结果，再把当前分镜重新加入清单。');
            }
            const baseSeed=snapshot.draw.seed==null?(progress.panelId===panel.id && Number.isInteger(progress.panelSeed)?progress.panelSeed:
                host.crypto.getRandomValues(new Uint32Array(1))[0]):snapshot.draw.seed;
            await task.checkpoint?.({completed:done,panelId:panel.id,panelSeed:baseSeed});
            options.draw={...snapshot.draw,seed:baseSeed};
            const pending={task:first?task.comfyTask:undefined};first=false;
            const result=await drawComicPanel(panel,spec.cells[i%spec.cells.length],i,options,signal,pending);
            const imageId=uniqueId();
            const next={...record,scope:snapshot.scope,cardKey:snapshot.card,retentionManaged:true,
                generationBaseline:record.generationBaseline ?? result.generation,
                panels:record.panels.map((row,index)=>index===i?{...row,imageId,generation:result.generation}:row)};
            try {record=await pictures.commitComic(snapshot.comicSource,next,record.revision,[[imageId,result.blob]]);}
            catch(error) {
                const recovered={...result.generation,id:imageId,seriesId:imageId,scope:snapshot.scope,cardKey:snapshot.card,
                    source:snapshot.source.key,text:snapshot.source.text,index:snapshot.source.index,passage:snapshot.source.passage,
                    title:'漫画第 '+(i+1)+' 格 · 保存恢复',blob:result.blob,date:Date.now(),retentionManaged:false,
                    comicRecovery:{historyId:record.historyId,panelId:panel.id}};
                try {await pictures.add(recovered);} catch {temporaryPictures.set(recovered.source,[recovered,...(temporaryPictures.get(recovered.source)||[])]);}
                throw Error('画格已回图，但漫画保存失败；原图已保留在插图库，请核对分镜后再处理。'+error.message);
            }
            await task.checkpoint?.({completed:done+1,lastPanelId:panel.id});
        }
        comicView.invalidate();if (activePage==='comic') await comicView.refresh(true);
        notify('清单漫画已保存，可在漫画库确认插入正文。');return {comicId:record.historyId};
    }
    async function prepareAutomaticDrawing(source,signal) {
        const prepared=await captureDrawingJob(source);
        prepared.snapshot.automatic=true;
        await run(async next=>{
            const connection=jobConnection(prepared.snapshot);
            const result=await prepareJobPlan(prepared.snapshot,connection,next);
            prepared.snapshot.plan=result.plan;prepared.snapshot.style=result.style;
            if (isSelectedFloor(source)) setDraft(result.plan,source,true,result.style);
        },true,signal);
        prepared.label='第 '+source.index+' 楼 · 已准备画面';
        if (!settings().automaticDrawing?.generate) workQueue.enqueue(prepared.snapshot,{label:prepared.label,held:true});
        return prepared;
    }
    async function selectInlineDrawing({index,passage,queue}) {
        if (job) throw Error('请等待当前任务完成后再选择新的正文。');
        const result=open();if (!result.ok) throw Error(result.error);
        field('mode').value='scene';field('floor').value=String(index);await refresh();
        const source=withPassage(sourceAt(context(),index),passage);
        pickedPassage=source;go('draw');showSource(source);
        if (queue) {const entry=await captureDrawingJob(source);queueView.add(entry.snapshot,entry.label);}
        else beginIllustration();
    }
    async function handleInlineImage({action,entry,messageIndex}) {
        if (job) throw Error('请等待当前绘图任务完成。');
        const result=open();if (!result.ok) throw Error(result.error);
        if (action==='remove') return chatArt.open({label:entry.label || '正文配图',asset:entry.asset,floor:messageIndex,
            load:()=>{throw Error('请从图库选择原图后再插入。');}});
        if (!entry.asset?.startsWith('image:')) {go('gallery');field('openComicLibrary').click();return;}
        const row=await pictures.getImage(entry.asset.slice(6));
        if (!row?.blob) throw Error('这张图的本机原图已不存在，可从正文查看服务器图片。');
        detail=row;
        if (action==='redraw') {
            if (row.regionEdit) return imageEditor.open(row);
            if (row.poster) {go('poster',row.poster.id);return run(signal=>drawPoster(signal,row));}
            openHistorySource(row);return run(signal=>illustrate(signal,{previous:row}));
        }
        go('gallery');field('imageLibrary').showModal();await loadImageHistory(row.id);inspect(row);
        if (action==='edit') {if(row.regionEdit)return imageEditor.open(row);openHistoryRevision(false);}
    }
    async function generateRegionEdit(args,signal) {
        const connection=redrawConnection(args.row);
        const instruction=await prepareEditInstruction(connection,args.instruction,signal);
        const request=await makeInpaintRequest(connection,{...args,instruction});
        stage('等待局部修图回图');
        const blob=await generate(connection,connection.imageKey,request,signal,()=>stage('读取局部修图回图'));
        return {blob,request,connection};
    }
    async function storeRegionEdit(result,args) {
        const previous=args.row;
        const details=await generationDetails(result.blob,result.request,result.connection,previous.draw || readDraw(),previous.requestPlan || {characters:[]},previous.requestStyle,[]);
        const row={...previous,...details,id:uniqueId(),seriesId:previous.seriesId || previous.id,model:previous.model,editModel:result.request.model,
            scope:previous.scope,cardKey:previous.cardKey,
            blob:result.blob,requestPlan:previous.requestPlan,requestStyle:previous.requestStyle,
            regionEdit:{instruction:args.instruction,strength:args.strength,originalId:previous.id},date:Date.now()};
        if (previous.comicTarget) await comicView.saveImageEdit(previous.comicTarget,row);
        else {await pictures.add(row);if (row.poster) {posterPreview=row;paintPoster();}else {rows=[row,...rows];paintPreview(row);}}
        notify('局部修图已另存新版本，原图保留。');
    }
    function captureStyleProfile() {
        const connection=readConnections(), style=selectedDrawingStyle();
        if (connection.imageProtocol==='comfy') connection.comfyProfileId=settings().activeComfyProfile;
            const keys=['imageProtocol','imageProvider','imageModel','naiModel','comfyPromptMode','otherSize','otherReply',
            ...nativeProtocols.flatMap(protocol=>[protocol+'Aspect',protocol+'Resolution',protocol+'Quality',protocol+'Watermark']),
            'naiReference','referenceSettings','geminiTransport','comfyWorkflow','comfyProfileId'];
        return {style:style?.artist ? {kind:'artist',id:style.artist.id} : style?.reference ?
            {kind:'reference',id:style.id} : {kind:'default'},
            connection:structuredClone(Object.fromEntries(keys.filter(key=>connection[key]!==undefined).map(key=>[key,connection[key]]))),draw:readDraw(),
            ...(style && !style.artist && !style.reference ? {accent:{name:style.name,color:style.color,light:style.light}} : {})};
    }
    function applyStyleProfile(snapshot) {
        applyingProfile=true;
        try {
            const {connection,style,draw}=snapshot, p=connection.imageProtocol, saved=settings();
            field('imageProvider').value=p==='comfy'?'comfy':p==='nai' && connection.imageProvider==='official'?'official':'other';
            if (p!=='comfy') field('otherProtocol').value=p;
            if (p==='nai') {
                field('naiModel').value=connection.naiModel || connection.imageModel;
                if (connection.imageProvider!=='official') field('otherModel').value=connection.imageModel;
            } else if (nativeProtocols.includes(p)) {
                if(p==='gemini')field('geminiTransport').value=connection.geminiTransport ?? 'interactions';
                field(p+'Model').value=connection.imageModel;
                syncImageFields();
            }
            else if (p==='openai') field('otherModel').value=connection.imageModel;
            for (const key of ['comfyPromptMode','otherSize','otherReply','geminiTransport',...nativeProtocols.flatMap(protocol=>[protocol+'Aspect',protocol+'Resolution',protocol+'Quality',protocol+'Watermark'])]) {
                if (connection[key]!==undefined) field(key).value=connection[key];
            }
            if (p==='comfy' && connection.comfyWorkflow) {
                const existing=saved.comfyProfiles?.find(row=>row.id===connection.comfyProfileId &&
                    JSON.stringify(row.workflow)===JSON.stringify(connection.comfyWorkflow) && row.promptMode===connection.comfyPromptMode);
                if (existing) applyComfyProfile(saved,existing.id);
                else {
                    saved.activeComfyProfile='';saved.comfyWorkflow=structuredClone(connection.comfyWorkflow);
                    saved.comfyPromptMode=connection.comfyPromptMode || 'tags';
                    captureCurrentComfyProfile(saved,uniqueId);
                }
                showComfyWorkflow(saved.comfyWorkflow);
            }
            if (connection.naiReference) {
                saved.naiReference=structuredClone(connection.naiReference);
                field('naiReferenceEnabled').checked=!!connection.naiReference.enabled;
                for (const [key,input] of Object.entries(naiRefInputs)) field(input).value=connection.naiReference[key] ?? NAI_REFERENCE_DEFAULTS[key];
            }
            (saved.artistByProtocol ??= {})[p]=style.kind==='artist'?style.id:'';
            saved.selectedStyle=style.kind==='reference'?style.id:'';
            clearRecipeStyle(); draftStyle=undefined; draftReference=undefined; field('applyStyle').checked=true;
            if (snapshot.accent) (saved.recipeAccents ??= {})[activeRecipeRoute()]=structuredClone(snapshot.accent);
            setDraw(draw);saveDraw();
            for (const key of Object.keys(defaults)) saved[key]=text(key);
            save();syncImageFields();populateStyles();
            if(connection.referenceSettings) {setNaiStyleOptions(connection.referenceSettings.naiStyleReference,connection.referenceSettings.sendOriginal);field('sendStyleOriginal').checked=connection.referenceSettings.sendOriginal;if(p==='nai')saveNaiStyleOptions();else saveOriginalStyleOption();}
            comfyProfiles?.refresh();
        } finally {applyingProfile=false;}
    }
    function galleryFilter(kind) {
        const prefix=kind==='comic'?'comicHistory':'imageHistory';
        return {...(field(prefix+'Scope').value==='current'?{cardKey:fandomCardKey(context()),
            cardScope:JSON.stringify([context().groupId ?? null,context().characterId ?? null])}:{}),
            query:text(prefix+'Search'),favorite:checked(prefix+'Favorites') || undefined};
    }
    function restoreWorkbenchSettings() {
        const stored=settings();
        const dependent=new Set(nativeProtocols.flatMap(protocol=>[protocol+'Aspect',protocol+'Resolution']));
        for (const [key,value] of Object.entries(defaults)) if (!dependent.has(key)) field(key).value=stored[key] ?? value;
        for (const protocol of nativeProtocols) {
            const allowed=nativeImageOptions(protocol,text(protocol+'Model'));
            for (const [suffix,values] of [['Aspect',allowed.aspects],['Resolution',allowed.resolutions]]) {
                const name=protocol+suffix,select=field(name),value=stored[name] ?? defaults[name];
                select.replaceChildren(...values.map(item=>new Option(item==='auto'?'自动':item,item)));
                select.value=values.includes(value)?value:values.includes(defaults[name])?defaults[name]:values[0];
            }
        }
        for (const kind of keyKinds) field(kind+'Key').value=readKey(kind,text(kind+'Base'));
        field('applyStyle').checked=true;draftStyle=undefined;draftReference=undefined;
        setNaiStyleOptions(stored.naiStyleReference,stored.sendNaiStyle===true);
        setDraw(stored.draw);syncImageFields();populateStyles();showArtistEditor(currentArtist()?.id);
        for (const key of Object.keys(DRAW_BRIEF_FIELDS)) field('queueBrief-'+key).value=stored.workBrief?.[key] ?? '';
        showTaskPreset();showComfyWorkflow(stored.comfyWorkflow);comfyProfiles?.refresh();styleProfiles?.refresh();queueView?.refresh();
        automatic?.settingsChanged();void vibeView?.refresh();comicView.invalidate();void refresh(true);
    }
    function initializeWorkbench() {
        styleProfiles=createStyleProfilesView({host,field,settings,save,capture:captureStyleProfile,onApply:applyStyleProfile,
            cardKey:()=>fandomCardKey(context()),uniqueId,confirm:feedback.confirm,status:setStatus,busy:()=>!!job});
        let initial= settings().workQueueTasks ?? [];
        try {const local=JSON.parse(host.localStorage.getItem(id+'-work-queue') || 'null');if (Array.isArray(local)) initial=local;} catch { /* Report writes if storage remains unavailable. */ }
        workQueue=createWorkQueue({execute:(snapshot,signal,task)=>run(next=>executeDrawingJob(snapshot,next,task),true,signal,true),
            initial,uniqueId,persist:tasks=>{host.localStorage.setItem(id+'-work-queue',JSON.stringify(tasks));settings().workQueueTasks=tasks;save();}});
        automatic=createAutomaticDrawing({host,context,settings,isBusy:()=>!!job,
            onPrepare:prepareAutomaticDrawing,onGenerate:prepared=>workQueue.enqueue(prepared.snapshot,{label:prepared.label,held:false}),
            onError:error=>notify('自动画面 · '+error.message,'warning')});
        queueView=createWorkQueueView({host,field,queue:workQueue,capture:()=>captureDrawingJob(),settings,saveSettings:save,
            onAutomaticChange:()=>{
                automatic.settingsChanged();
                if (!settings().automaticDrawing?.generate) for (const row of workQueue.list()) {
                    if (row.snapshot.automatic && ['queued','running'].includes(row.state)) workQueue.cancel(row.id);
                }
            },onError:error=>notify(error.message,'warning'),confirm:feedback.confirm});
        comfyProfiles=createComfyProfilesView({host,field,settings,save,run,status:setStatus,uniqueId,confirm:feedback.confirm,
            connection:()=>({base:text('comfyBase'),key:text('comfyKey')}),onApply:({workflow,promptMode})=>{
                field('comfyPromptMode').value=promptMode;showComfyWorkflow(workflow);syncImageFields();}});
        vibeStore=createNaiVibeStore(host);
        vibeView=createVibeView({host,field,store:vibeStore,connection:()=>applyDraftReference(readConnections(),chosenArtStyle()),run,busy:()=>!!job,
            confirm:feedback.confirm,status:setStatus,download:downloadBlob,referenceGuard:guardVibeReference,onChange:syncArtistChoice});
        storageView=createStorageView({host,field,library:pictures,settings,save,
            replaceSettings:next=>{context().extensionSettings[id]=next;save();},download:downloadBlob,
            confirm:feedback.confirm,changed:change=>{
                if (change?.settings) restoreWorkbenchSettings();
                else {comicView.invalidate();if (field('imageLibrary').open) void loadImageHistory();}
            },context,busy:()=>!!job});
        imageEditor=createImageEditor({host,field,busy:()=>!!job,run,
            connection:row=>redrawConnection(row),generateEdit:generateRegionEdit,onResult:storeRegionEdit,status:setStatus});
        inlineTools=createInlineTools({host,context,onSelect:selectInlineDrawing,onImageAction:handleInlineImage,
            onError:error=>notify(error.message,'warning')});
        for (const view of [styleProfiles,queueView,comfyProfiles,storageView,vibeView,imageEditor]) view.bind();
        automatic.bind();inlineTools.bind();void styleProfiles.syncCard();
    }

    function action(key, fn) {
        field(key).onclick = async () => {
            try { await fn(); }
            catch(error) { notify(error.message,'error'); }
        };
    }
    function build() {
        dialog = document.createElement('dialog');
        dialog.id = id;
        dialog.setAttribute('aria-label','AVS 视觉工坊');
        dialog.innerHTML = workshopPanel(SAMPLERS);
        document.body.append(dialog);
        for (const key of STYLE_FIELDS) {
            const label = document.createElement('label');
            label.textContent = styleNames[key];
            const input = document.createElement('input');
            input.dataset.field = 'style-' + key;
            input.dataset.lock = '';
            input.maxLength = 340;
            label.append(input); field('styleFields').append(label);
        }
        for (const key of REFERENCE_TECHNIQUE_FIELDS) {
            const label=document.createElement('label'); label.textContent=techniqueNames[key];
            const input=document.createElement('textarea'); input.rows=2; input.maxLength=480;
            input.dataset.field='technique-'+key; input.dataset.lock='';
            label.append(input); field('styleTechniques').append(label);
        }
        for (const key of REFERENCE_SIGNATURE_FIELDS) {
            const label=document.createElement('label'); label.textContent=signatureNames[key];
            const input=document.createElement('textarea'); input.rows=2; input.maxLength=300;
            input.dataset.field='signature-'+key; input.dataset.lock='';
            label.append(input); field('styleSignature').append(label);
        }
        const stored = settings();
        for (const key of Object.keys(DRAW_BRIEF_FIELDS)) {
            field('queueBrief-'+key).value=stored.workBrief?.[key] ?? '';
            field('queueBrief-'+key).onchange=()=>{
                settings().workBrief=readDrawBrief(Object.fromEntries(Object.keys(DRAW_BRIEF_FIELDS).map(name=>[name,text('queueBrief-'+name)])));save();
            };
        }
        revisions.bind();
        field('taskPreset').onchange = showTaskPreset;
        showTaskPreset();
        field('requestStage').onchange = showRequestPreview;
        showRequestPreview();
        action('taskPresetSave',()=>{
            (settings().taskPresets ??= {})[text('taskPreset')]=text('taskPresetText');
            save();
            notify('已保存'+TASK_PRESETS[text('taskPreset')].label+'预设。');
        });
        action('taskPresetReset',()=>{
            delete settings().taskPresets?.[text('taskPreset')];
            save(); showTaskPreset();
            notify('已恢复此任务的默认预设。');
        });
        field('sendNaiStyle').checked = stored.sendNaiStyle===true;
        field('sendNaiStyle').onchange=saveNaiStyleOptions;
        field('naiStyleFit').value=stored.naiStyleReference?.fit ?? 'contain';
        field('naiStyleFit').onchange=saveNaiStyleOptions;
        field('sendStyleOriginal').onchange=saveOriginalStyleOption;
        field('otherReferenceMode').onchange=()=>{
            const key=openAIReferenceBindingKey(),mode=text('otherReferenceMode');
            if(!key)throw Error('请先填写有效的接口地址与生图模型。');
            settings().otherReferenceBinding=['edits','qwen-json'].includes(mode)?{key,mode}:null;save();syncImageFields();
        };
        field('naiRelayReference').onchange=()=>{
            settings().naiReferenceRelayBase=checked('naiRelayReference')?naiRelayBase():'';save();syncImageFields();
        };
        const styleRefFields={strength45:'naiStyleStrength45',fidelity45:'naiStyleFidelity45',strength5:'naiStyleStrength5'};
        for (const [key,name] of Object.entries(styleRefFields)) {
            field(name).value=stored.naiStyleReference?.[key] ?? NAI_REFERENCE_DEFAULTS[key];
            field(name).onchange=saveNaiStyleOptions;
        }
        field('quality').onchange=()=>{qualityTouched=true;};
        field('fandomEnabled').onchange = saveFandom;
        for (const type of Object.keys(FANDOM_WORK_TYPES)) {
            const {toggle,inputs} = fandomWorkFields(type);
            for (const input of [toggle,...inputs]) input.onchange = saveFandom;
        }
        syncFandom();
        migrateImageConnection(stored);
        for (const [key,value] of Object.entries(defaults)) field(key).value = stored[key] ?? value;
        field('naiModel').value = knownNaiModel(text('naiModel')) ?? MODELS[0];
        field('naiBase').value = OFFICIAL_NAI;
        for (const kind of keyKinds) {
            const base = field(kind + 'Base'), key = field(kind + 'Key');
            key.value = readKey(kind,base.value);
            base.oninput = () => {
                key.value = readKey(kind,base.value);
                if(kind==='other') {syncOtherReferenceMode();field('naiRelayReference').checked=naiRelayApproved(base.value);field('naiRelayReference').disabled=!!job || !naiRelayBase(base.value);}
                if (kind==='comfy') field('comfyCheckStatus').textContent='地址已变化，请重新检查连接与工作流。';
            };
            if (kind==='comfy') key.oninput=()=>{field('comfyCheckStatus').textContent='认证已变化，请重新检查连接与工作流。';};
        }
        field('remember').checked = keyKinds.some(kind => rememberedKeys.get(keyId(kind,field(kind+'Base').value)));
        field('contextCount').value = stored.preferences?.contextCount ?? 0;
        field('useArchive').checked = stored.preferences?.useArchive ?? true;
        field('toasts').checked = stored.preferences?.toasts ?? true;
        field('comicAutoScan').checked = stored.comicAutoScan ?? true;
        field('visionPresetName').value = stored.visionPresetName || '';
        field('useVisionPreset').checked = !!stored.useVisionPreset;
        field('visionPresetRow').hidden = !checked('useVisionPreset');
        setDraw(stored.draw);
        field('naiReferenceEnabled').checked = stored.naiReference?.enabled ?? false;
        for (const [key,input] of Object.entries(naiRefInputs)) field(input).value = stored.naiReference?.[key] ?? NAI_REFERENCE_DEFAULTS[key];
        for (const name of ['naiReferenceEnabled',...Object.values(naiRefInputs)]) field(name).onchange = () => {
            settings().naiReference = readNaiReference();
            save();
        };
        syncImageFields();
        showComfyWorkflow(stored.comfyWorkflow);
        showArtistEditor(currentArtist()?.id);
        populateDrawPresets();
        populateStyles();
        setDraft({base:'',negative:'',characters:[]});
        for (const button of dialog.querySelectorAll('[data-tab],[data-jump]')) {
            button.onclick = () => go(button.dataset.tab || button.dataset.jump);
        }
        for (const button of dialog.querySelectorAll('[data-nai-model]')) {
            button.onclick = () => {
                selectNaiModel(button.dataset.naiModel);
                setStatus('已选择 ' + modelLabel(button.dataset.naiModel) + '。');
            };
        }
        field('canvas').onchange = () => {
            const size = text('canvas');
            if (size !== 'custom') [field('width').value,field('height').value] = size.split('x');
            drawLabels();
        };
        for (const key of ['steps','scale','rescale']) field(key).oninput = drawLabels;
        field('useVisionPreset').onchange = () => {
            field('visionPresetRow').hidden = !checked('useVisionPreset');
            settings().useVisionPreset = checked('useVisionPreset');
            save();
        };
        for (const name of ['imageProvider','otherProtocol','otherSize','grokModel','grokAspect','grokResolution',
            'geminiModel','geminiAspect','geminiResolution','geminiTransport','seedreamModel','seedreamAspect','seedreamResolution','seedreamWatermark',
            'qwenModel','qwenAspect','qwenResolution','minimaxModel','minimaxAspect','minimaxResolution','minimaxWatermark']) field(name).onchange = syncImageFields;
        for (const protocol of ['seedream','qwen']) field(protocol+'Model').oninput=syncImageFields;
        for (const button of dialog.querySelectorAll('[data-qwen-base]')) button.onclick=()=>{
            field('qwenBase').value=button.dataset.qwenBase;field('qwenKey').value=readKey('qwen',text('qwenBase'));
            setStatus('已选择 Qwen 服务地址，请核对同地域的密钥与模型，再保存连接。');
        };
        for (const button of dialog.querySelectorAll('[data-minimax-base]')) button.onclick=()=>{
            field('minimaxBase').value=button.dataset.minimaxBase;field('minimaxKey').value=readKey('minimax',text('minimaxBase'));
            setStatus('已选择 MiniMax 服务地址，请核对对应区域的密钥，再保存连接。');
        };
        field('otherModel').oninput = syncImageFields;
        field('comfyImport').onchange = event=>{
            const file=event.target.files[0]; event.target.value='';
            if (file) void importComfyFile(file).catch(error=>notify(error.message,'error'));
        };
        action('comfyTest',()=>run(async signal=>{
            const base=text('comfyBase'), key=text('comfyKey'), workflow=settings().comfyWorkflow;
            const isCurrent=()=>!disposed && dialog.open && base===text('comfyBase') && key===text('comfyKey') &&
                workflow===settings().comfyWorkflow;
            stage(workflow?'检查 ComfyUI 连接、节点与模型依赖':'连接 ComfyUI');
            field('comfyCheckStatus').textContent='正在检查，尚未确认工作流可用。';
            let result;
            try {
                result=workflow ? await checkComfyWorkflow(base,key,workflow,signal) :
                    {version:await testComfyConnection(base,key,signal),issues:[],warnings:[]};
                signal.throwIfAborted();
            } catch(error) {
                if (!isCurrent()) return;
                field('comfyCheckStatus').textContent=signal.aborted ?
                    '检查已取消，尚未确认工作流依赖。':'检查未完成 · '+error.message;
                throw error;
            }
            if (!isCurrent()) return;
            const issues=result.issues.map(issue=>(issue.node?'节点 #'+issue.node+' · ':'')+issue.message);
            field('comfyCheckStatus').textContent=[
                '服务器可达'+(result.version?' · '+result.version:''),
                workflow ? issues.length?'工作流需处理：'+issues.join('；'):'节点与依赖检查通过，尚未提交生图。':'尚未检查工作流，请先导入 API 格式 JSON。',
                ...(result.warnings || [])].join('\n');
            setStatus(workflow ? issues.length?'已连接，工作流存在未解决的问题。':'连接与依赖检查通过。实际模型执行仍需出图验证。':
                '已连接 ComfyUI，导入工作流后可检查依赖。',issues.length?'warning':'success');
        }));
        action('comfyDelete',async()=>{
            const workflow=settings().comfyWorkflow;
            if (!workflow || !await feedback.confirm('删除已保存的工作流「'+workflow.name+'」？',{title:'删除工作流',accept:'删除',danger:true})) return;
            if (disposed || !dialog.open || settings().comfyWorkflow!==workflow) return;
            if (comfyProfiles) comfyProfiles.clearCurrent();
            else {delete settings().comfyWorkflow;save();showComfyWorkflow();}
            syncImageFields();
            setStatus('已删除工作流。');
        });
        for (const [key,name] of Object.entries(comfyFields)) field(name).onchange=()=>{
            const workflow=settings().comfyWorkflow;
            if (!workflow) return;
            settings().comfyWorkflow={...workflow,[key]:text(name)};
            field('comfyCheckStatus').textContent='设置已变化，请重新检查连接与工作流。';
            save();
            comfyProfiles?.captureCurrent();
        };
        field('comfyPromptMode').onchange=()=>{settings().comfyPromptMode=text('comfyPromptMode');save();comfyProfiles?.captureCurrent();};
        for (const name of ['floor','mode','comicFloor']) field(name).onchange = () => {
            if (name==='comicFloor') { field('floor').value=text('comicFloor'); field('mode').value='scene'; }
            pickedPassage = null;
            closePassagePicker();
            return refresh();
        };
        field('drawPreset').onchange = () => {
            field('presetDelete').disabled = builtInPresets.some(preset => preset.id === text('drawPreset'));
        };
        for (const position of ['Left','Right']) field('compare' + position).onchange = () => renderComparison(position);
        field('styles').onchange = () => selectStyle(text('styles'));
        field('applyStyle').onchange = syncArtistChoice;
        field('artistChoice').onchange = () => setArtistChoice(text('artistChoice'));
        field('artistEdit').onchange = () => showArtistEditor(text('artistEdit'));
        for (const name of ['artistPositive','artistNegative','artistAdaptive']) field(name).oninput=()=>{
            try {showArtistTemplate(artistEditorValue());} catch {showArtistTemplate();}
        };
        field('artistImport').onchange = async event => {
            const file = event.target.files[0]; event.target.value = '';
            if (!file) return;
            try {
                if (file.size>65536) throw Error('请选择 64 KiB 以内的画师串文件。');
                const draft = decodeArtistFile(file.name,await file.text());
                if (!dialog.open || disposed) return;
                showArtistEditor('',draft);
                setStatus('已读入新串。查看后点「保存新串并启用」。');
            } catch (error) { notify(error.message,'error'); }
        };
        action('artistSave', () => saveArtist(false));
        action('artistUpdate', () => saveArtist(true));
        action('artistDelete', deleteArtist);
        action('artistAnalyze',()=>run(analyzeArtistEditor));
        action('metadataAnalyze',()=>run(reanalyzeEmbeddedReference));
        action('metadataVisual',()=>run(visualStyleFromSaved));
        field('upload').onchange = event => {
            const file = event.target.files[0]; event.target.value = '';
            if (file) run(signal => analyze(file,signal));
        };
        action('close', () => dialog.close());
        action('cancel', () => job?.abort('user'));
        action('save', () => { readConnections({persist:true}); saveDraw(); notify('连接与偏好已保存。'); });
        action('resetDraw', () => { setDraw(); saveDraw(); setStatus('已恢复绘图默认值。'); });
        action('presetApply', applyDrawPreset);
        action('presetSave', storeDrawPreset);
        action('presetDelete', deleteDrawPreset);
        comicView.bind();
        comicHistory.bind();
        chatArt.bind();
        action('openImageLibrary', () => {
            historyOffset=0;
            field('imageLibrary').showModal();
            return loadImageHistory();
        });
        action('closeImageLibrary', () => field('imageLibrary').close());
        action('imageHistoryPrev', () => { if (!historyManaging) { historyOffset=Math.max(0,historyOffset-24); return loadImageHistory(); } });
        action('imageHistoryNext', () => { if (!historyManaging) { historyOffset+=24; return loadImageHistory(); } });
        field('imageLibrary').addEventListener('close',()=>{
            historyVersion++;
            clearThumbnails();
            historyRows=[];
            detail=null;
            field('history').replaceChildren();
            paintPreview(null,true);
            refreshComparison();
        });
        action('imageHistoryBack', () => field('history').scrollIntoView({block:'start'}));
        for (const position of ['Left','Right']) field('compare'+position).onchange = () => renderComparison(position);
        field('imageRename').onsubmit = event => {
            event.preventDefault();
            const name = text('imageName');
            if (!name) return;
            void manageImageHistory(async row=>{
                const temporary=temporaryPictures.get(row.source) ?? [];
                if (temporary.some(item=>item.id===row.id)) {
                    temporaryPictures.set(row.source,temporary.map(item=>item.id===row.id?{...item,title:name}:item));
                } else await pictures.renameImage(row.id,name);
            });
        };
        field('comicAutoScan').onchange = () => {
            settings().comicAutoScan = checked('comicAutoScan');
            save();
        };
        field('recipeList').onchange = describeRecipe;
        action('recipeSave',createExpertRecipe);
        action('recipeApply',applyExpertRecipe);
        action('recipeDelete',removeExpertRecipe);
        action('recipeExport',() => {
            const recipe = currentRecipe();
            if (!recipe) return;
            downloadBlob(new Blob([encodeRecipeFile(recipe)],{type:'application/json'}),'AVS-'+recipe.route+'-recipe.json');
        });
        field('recipeImport').onchange = async event => {
            const file = event.target.files[0]; event.target.value = '';
            if (!file) return;
            try {
                if (file.size > 65536) throw Error('配方文件超过读取上限。');
                const row = saveExpertRecipe(decodeRecipeFile(await file.text()));
                setStatus('已导入「'+row.name+'」 · '+RECIPE_ROUTES[row.route]+'。','success');
            } catch(error) { notify(error.message,'error'); }
        };
        action('models', () => run(signal => listModels(signal)));
        action('otherModels', () => run(signal => listModels(signal,'other')));
        action('chooseVisionPreset', chooseVisionPreset);
        action('addRole', () => addRole());
        action('copyPrompt',()=>run(copyPrompt));
        action('plan', () => run(createDraft));
        action('make', beginIllustration);
        field('posterPerson').onchange = () => { syncPosterControls(); paintPoster(); syncRecovery(); };
        action('posterMake', () => run(signal=>drawPoster(signal)));
        action('drawBriefBack', () => field('drawBrief').close());
        field('drawBriefForm').onsubmit = submitIllustrationBrief;
        field('drawBrief').addEventListener('close',()=>{
            if (!field('drawBrief').open) briefSource = undefined;
        });
        action('pickPassage', openPassagePicker);
        action('clearPassage', () => { pickedPassage = null; closePassagePicker(); showSource(selectedFloor()); });
        action('redrawPreview', () => previewRow?.regionEdit?imageEditor.open(previewRow):run(signal => illustrate(signal,{previous:previewRow})));
        action('insertPreviewArt',()=>openImageInsertion(previewRow));
        action('insertPosterArt',()=>openImageInsertion(posterPreview));
        action('editPreviewRegion',()=>imageEditor.open(previewRow));
        action('editPosterRegion',()=>imageEditor.open(posterPreview));
        action('editHistoryRegion',()=>imageEditor.open(detail));
        action('comicRegion',async()=>imageEditor.open(await comicView.imageForEdit()));
        action('imageFavorite',async()=>{
            const row=detail;if (!row?.id) return;
            await pictures.setFavorite('image',row.id,!row.favorite);row.favorite=!row.favorite;
            inspect(row);await loadImageHistory(row.id);
        });
        for (const name of ['imageHistoryScope','imageHistorySearch','imageHistoryFavorites']) field(name).onchange=()=>{historyOffset=0;return loadImageHistory();};
        const redrawFromLibrary = comparison => {
            const row=detail;
            if (row?.regionEdit) {field('imageLibrary').close();return imageEditor.open(row);}
            if (row?.poster) {
                field('imageLibrary').close();
                go('poster',row.poster.id);
                return run(signal=>drawPoster(signal,row));
            }
            openHistorySource(row);
            return run(signal=>illustrate(signal,{previous:row,recipeComparison:comparison}));
        };
        action('redrawHistory', () => redrawFromLibrary(false));
        action('manualRevision',()=>openHistoryRevision(true));
        action('aiRevision',()=>openHistoryRevision(false));
        action('recipeCompare', () => redrawFromLibrary(true));
        action('olderPreview', () => changePreviewVersion(1));
        action('newerPreview', () => changePreviewVersion(-1));
        action('drawDraft', () => run(signal => illustrate(signal,{edited:true})));
        action('retryDrawing',async()=>{
            const task=recovery;
            if (task?.valid()) {
                if (task.submissionUnknown && !await feedback.confirm('上次提交可能已被 ComfyUI 接受。请先检查队列和历史；再次提交可能重复生成。仍要重新提交吗？',
                    {title:'确认重新提交',accept:'重新提交'})) return;
                if (task===recovery && task.valid()) return run(task.retry);
            }
            syncRecovery();
        });
        action('styleUpdate', () => saveStyle(true));
        action('styleNew', () => saveStyle(false));
        action('styleReanalyze',()=>run(visualStyleFromSaved));
        action('styleDefault', () => {
            const selectedArtists = settings().artistByProtocol;
            if (selectedArtists) delete selectedArtists[currentProtocol()];
            selectStyle();
            setStatus('已恢复默认画风。');
        });
        action('styleRemove', async () => {
            const selected = activeStyle();
            if (!selected || !(await feedback.confirm('删除画风「' + selected.name + '」？', {title:'删除画风',accept:'删除',danger:true}))) return;
            const effective=chosenArtStyle(),wasEffective=effective?.reference && effective.id===selected.id;
            const data = settings(); data.styles = savedStyles().filter(style => style.id !== selected.id);
            if(wasEffective)selectStyle();
            else {if(data.selectedStyle===selected.id)data.selectedStyle='';save();populateStyles();}
            setStatus('已删除「'+selected.name+'」。'+field('styleStatus').textContent+'。');
        });
        action('reuse', loadHistory);
        action('insertHistoryArt',()=>openImageInsertion(detail));
        action('removeImage', removeHistory);
        action('zoom', () => { if (previewUrl) host.open(previewUrl,'_blank','noopener'); });
        action('historyZoom', () => { if (historyUrl) host.open(historyUrl,'_blank','noopener'); });
        dialog.addEventListener('close', () => {
            ++refreshVersion;
            ++posterRevision;
            closePassagePicker();
            chatArt.close();
            if (field('drawBrief').open) field('drawBrief').close();
            if (field('revisionDialog').open) field('revisionDialog').close();
            if (field('imageLibrary').open) field('imageLibrary').close();
            comicHistory.close();
            paintPreview(null);
            paintPoster();
        });
        const events = context();
        for (const name of ['CHAT_CHANGED','CHARACTER_MESSAGE_RENDERED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED']) {
            const event = events.eventTypes?.[name];
            if (!event || !events.eventSource?.on) continue;
            const handler = () => {
                if (name === 'CHAT_CHANGED') {
                    delete requestLog.vision;
                    delete requestLog.image;
                    showRequestPreview();
                    pickedPassage = null;
                    closePassagePicker();
                    if (draftAnchor) setDraft({base:'',negative:'',characters:[]});
                    if (dialog.open && activePage==='poster') void refreshPoster();
                    void styleProfiles?.syncCard();
                }
                return refresh(name === 'CHAT_CHANGED');
            };
            events.eventSource.on(event,handler);
            listeners.push(() => (events.eventSource.off ?? events.eventSource.removeListener)?.call(events.eventSource,event,handler));
        }
        initializeWorkbench();
        go('draw');
    }
    function open() {
        if (disposed) return {ok:false,error:'该工坊实例已关闭。'};
        try {
            context();
            if (!dialog) build();
            if (!dialog.open) {
                syncDialogViewport();
                dialog.showModal();
                refresh();
                if (activePage==='poster') void refreshPoster();
            }
            return {ok:true};
        } catch(error) { return {ok:false,error:error.message}; }
    }
    function visible() {
        if (!dialog?.open || !dialog.isConnected) return {ok:false,error:'工坊弹窗尚未打开。'};
        const bounds = dialog.getBoundingClientRect();
        const x = Math.max(0,Math.min(host.innerWidth-1,bounds.left+bounds.width/2));
        const y = Math.max(0,Math.min(host.innerHeight-1,bounds.top+bounds.height/2));
        const hit = document.elementFromPoint(x,y);
        return bounds.width>0 && bounds.height>0 && (hit===dialog || dialog.contains(hit)) ?
            {ok:true} : {ok:false,error:'工坊未显示在酒馆页面最上层。'};
    }
    function openFromMenu() {
        const result = open();
        if (!result.ok) feedback.notice(result.error,'error','AVS 视觉工坊');
        return result;
    }
    function mount() {
        const menu = document.querySelector('#extensionsMenu');
        if (!menu || entry?.isConnected) return;
        entry = document.createElement('button');
        entry.type = 'button'; entry.id = id + '-open';
        entry.className = 'list-group-item flex-container flexGap5 interactable';
        entry.innerHTML = '<i class="fa-solid fa-palette" aria-hidden="true"></i><span>AVS 插画工坊</span>';
        entry.onclick = openFromMenu; menu.append(entry);
    }
    const api = {kind,owner,version,open,openFromMenu,activate:visible,
        academyConfirm:feedback.confirm, academyNotice:feedback.notice,
        async verifyVisible() {
            await new Promise(resolve => host.requestAnimationFrame(() => host.requestAnimationFrame(resolve)));
            return visible();
        },
        close() { if (dialog?.open) dialog.close(); },
        dispose() {
            if (disposed) return;
            disposed = true; job?.abort('user'); observer?.disconnect(); feedback.dispose();
            for (const remove of listeners) remove();
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            if (posterUrl) URL.revokeObjectURL(posterUrl);
            if (historyUrl) URL.revokeObjectURL(historyUrl);
            clearThumbnails();
            naiStyleCache.close();
            for (const controller of [inlineTools,automatic,queueView,workQueue,styleProfiles,comfyProfiles,storageView,vibeView,imageEditor]) controller?.dispose?.();
            if (dialog) comicHistory.close();
            chatArt.dispose();
            dialog?.remove(); entry?.remove(); localStyle?.remove(); pictures.close();
            if (host[slot] === api) delete host[slot];
            if (host[legacy] === api) {
                if (previousBridge) host[legacy] = previousBridge;
                else delete host[legacy];
            }
        }
    };
    host[slot] = api;
    host[legacy] = api;
    try { chatArt.attach(); } catch { /* The gallery can still be used before the host formatter is available. */ }
    mount();
    try {if (settings().automaticDrawing?.prepare && !dialog) build();} catch { /* The normal open action reports initialization errors. */ }
    if (!entry) {
        observer = new MutationObserver(() => { mount(); if (entry) observer.disconnect(); });
        observer.observe(document.documentElement,{subtree:true,childList:true});
    }
    return api;
}
