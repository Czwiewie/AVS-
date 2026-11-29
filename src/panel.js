import {COMIC_LAYOUTS} from './comics.js';
import {MODEL_NAMES} from './api.js';
import {NATIVE_IMAGE_PROVIDERS, nativeImageOptions} from './image-providers.js';
import {DRAW_BRIEF_FIELDS} from './planning.js';
import {ARTIST_NAME_LIMIT, ARTIST_PROMPT_LIMIT} from './anime-art.js';
import {ARTIST_SOURCES} from './artist-sources.js';

export const STUDIO_PAGES = {
    draw:'绘图', comic:'漫画', prompts:'提示词', identity:'角色参考', styles:'画风', gallery:'生图历史', settings:'连接'
};

export const CANVASES = {'832x1216':'竖幅', '1216x832':'横幅', '1024x1024':'方形',
    '768x1344':'高竖幅', '1344x768':'宽横幅', '896x1152':'短竖幅', '1152x896':'短横幅'};

function nativeImageConnection(protocol) {
    const provider = NATIVE_IMAGE_PROVIDERS[protocol];
    const models = Object.entries(provider.models);
    const options = values => [...new Set(values)].map(value =>
        `<option value="${value}">${value === 'auto' ? '自动' : value}</option>`).join('');
    const capabilities = models.map(([id]) => nativeImageOptions(protocol,id));
    return `<div class="studio-stack" data-field="${protocol}Connection" hidden>
        <label>API 地址<input data-field="${protocol}Base" type="url" data-lock></label>
        <label>${protocol === 'grok' ? 'xAI' : 'Gemini'} API Key<input data-field="${protocol}Key" type="password" autocomplete="off" data-lock></label>
        <label>生图模型<select data-field="${protocol}Model" data-lock>${models.map(([id,label]) =>
            `<option value="${id}">${label}</option>`).join('')}</select></label>
        <div class="studio-grid">
            <label>画幅比例<select data-field="${protocol}Aspect" data-lock>${options(capabilities.flatMap(c => c.aspects))}</select></label>
            <label>分辨率<select data-field="${protocol}Resolution" data-lock>${options(capabilities.flatMap(c => c.resolutions))}</select></label>
            ${protocol === 'grok' ? '<label data-field="grokQualityRow">画质<select data-field="grokQuality" data-lock><option value="auto">随模型</option><option value="low">低</option><option value="medium">中</option></select></label>' : ''}
        </div>
    </div>`;
}

export function workshopPanel(samplers) {
    const tabButtons = Object.entries(STUDIO_PAGES).map(([key, label]) =>
        `<button data-tab="${key}" aria-pressed="false">${label}</button>`).join('');
    const sizes = Object.entries(CANVASES).map(([key,label]) =>
        `<option value="${key}">${label} · ${key.replace('x',' × ')}</option>`).join('');
    const samplerOptions = Object.entries(samplers).map(([key,label]) => `<option value="${key}">${label}</option>`).join('');
    const modelButtons = Object.entries(MODEL_NAMES).map(([id, label]) =>
        `<button type="button" data-nai-model="${id}" aria-pressed="false" data-lock>${label}</button>`).join('');
    return `
    <header><h2>AVS 视觉工坊</h2><button type="button" data-field="close">关闭</button></header>
    <nav class="studio-nav" aria-label="视觉工坊页面">${tabButtons}</nav>
    <div class="studio-scroll" data-field="scroll">
      <div class="studio-card studio-stack studio-artist-controls" data-field="artistControls">
        <label>当前画师串<select data-field="artistChoice" data-lock></select></label>
        <div class="studio-grid">
          <a class="studio-artist-source" data-field="artistBrowse" href="${ARTIST_SOURCES.gallery.href}" target="_blank" rel="noopener noreferrer">选择画师串</a>
          <button type="button" data-field="artistManage" data-jump="styles" data-lock>管理画师串</button>
        </div>
        <p class="studio-note" data-field="artistModeNote" hidden></p>
      </div>
      <section data-page="draw">
        <fieldset class="studio-models" data-field="naiModelRow">
          <legend data-field="naiModelLabel">生图模型</legend>
          <div class="studio-model-buttons">${modelButtons}</div>
          <input type="hidden" data-field="naiModel">
        </fieldset>
        <p class="studio-note" data-field="defaultArtNote">默认画风 · 碧蓝航线式二维立绘</p>
        <label class="studio-check"><input type="checkbox" data-field="drawFandom" data-lock>自动识别同人</label>
        <p class="studio-note" data-field="fandomStatus" role="status" hidden></p>
        <p class="studio-note" data-field="excerpt"></p>
        <div class="studio-row" data-field="passageActions">
          <button type="button" data-field="pickPassage" data-lock aria-expanded="false">指定正文片段</button>
          <button type="button" data-field="clearPassage" data-lock hidden>恢复自动选画面</button>
        </div>
        <div class="studio-stack" data-field="passagePicker" hidden>
          <p class="studio-note" data-field="passageHelp" role="status"></p>
          <div class="studio-stack studio-passage-list" data-field="passageRows"></div>
        </div>
        <figure data-field="result" hidden>
          <figcaption data-field="caption"></figcaption>
          <button class="studio-image-button" type="button" data-field="zoom" aria-label="查看原图"><img data-field="image" alt="本次生成的插画"></button>
          <div class="studio-row">
            <button type="button" data-field="redrawPreview" data-lock hidden>重画这张</button>
            <a data-field="download">下载原图</a><button type="button" data-jump="gallery">查看历史</button>
          </div>
          <div class="studio-row" data-field="previewVersions" hidden>
            <button type="button" data-field="olderPreview">上一版</button>
            <output data-field="versionLabel" aria-label="当前版本"></output>
            <button type="button" data-field="newerPreview">下一版</button>
          </div>
        </figure>
        <details class="studio-card">
          <summary>更换楼层、画面重点与手写模式</summary>
          <div class="studio-grid">
            <label>绘图方式<select data-field="mode" data-lock><option value="scene">AI 楼层配图</option><option value="manual">手写提示词</option></select></label>
            <label data-field="floorGroup">目标楼层<select data-field="floor" data-lock></select></label>
          </div>
          <label data-field="focusGroup">画面重点（可选）<input data-field="focus" maxlength="400" placeholder="例如只画雨后从桥上离开的背影" data-lock></label>
          <div class="studio-row studio-chips">
            <button type="button" data-jump="styles" data-field="styleLink">画风</button>
            <button type="button" data-jump="prompts">编辑提示词</button>
          </div>
        </details>
        <details class="studio-card">
          <summary>画布与张数</summary>
          <div class="studio-grid">
            <label data-field="canvasRow">画幅<select data-field="canvas" data-lock>${sizes}<option value="custom">自定义</option></select></label>
            <label data-field="widthGroup">宽度<input type="number" data-field="width" step="64" min="64" max="2048" data-lock></label>
            <label data-field="heightGroup">高度<input type="number" data-field="height" step="64" min="64" max="2048" data-lock></label>
            <label>每次张数<select data-field="count" data-lock><option>1</option><option>2</option><option>3</option><option>4</option></select></label>
            <label data-field="seedRow">种子<input type="number" data-field="seed" min="0" max="4294967295" placeholder="留空为随机" data-lock></label>
          </div>
          <p class="studio-note" data-field="otherDraw" hidden></p>
        </details>
        <details class="studio-card studio-stack" data-field="expertRecipeBox">
          <summary>专家配方</summary>
          <p class="studio-note" data-field="recipeRoute"></p>
          <label>本线路配方<select data-field="recipeList" data-lock></select></label>
          <p class="studio-note" data-field="recipeSummary"></p>
          <div class="studio-row">
            <button type="button" data-field="recipeApply" data-lock>应用所选配方</button>
            <button type="button" data-field="recipeExport" data-lock>导出</button>
            <button type="button" data-field="recipeDelete" data-lock>删除</button>
          </div>
          <label>新配方名称<input maxlength="60" data-field="recipeName" data-lock placeholder="例如 · 青灯近景"></label>
          <label class="studio-check"><input type="checkbox" data-field="recipeWithStyle" checked data-lock>带上当前参考色彩与辅光</label>
          <div class="studio-row">
            <button type="button" data-field="recipeSave" data-lock>将当前参数另存为配方</button>
            <label class="studio-file">导入配方<input type="file" accept=".json,application/json" data-field="recipeImport" data-lock></label>
          </div>
        </details>
        <details class="studio-card" data-field="naiReferencePanel" hidden>
          <summary>NAI 精确角色参考</summary>
          <label class="studio-check"><input type="checkbox" data-field="naiReferenceEnabled" data-lock>单人画面使用已绑定的角色参考图</label>
          <p class="studio-note">每张使用精确参考的插画额外消耗 Anlas。设定一次后可继续一键出图。</p>
          <div class="studio-grid" data-field="naiReference45">
            <label>4.5 强度<input type="number" min="0.05" max="1" step="0.05" data-field="naiStrength45" data-lock></label>
            <label>4.5 保真度<input type="number" min="0" max="1" step="0.05" data-field="naiFidelity45" data-lock></label>
          </div>
          <label data-field="naiReference5">5 Full 强度<input type="number" min="0.05" max="5" step="0.05" data-field="naiStrength5" data-lock></label>
        </details>
        <details class="studio-card" data-nai-only>
          <summary>绘图预设</summary>
          <div class="studio-row">
            <label class="studio-grow">选择预设<select data-field="drawPreset" data-lock></select></label>
            <button type="button" data-field="presetApply" data-lock>应用</button>
          </div>
          <label>自定义预设名称<input data-field="presetName" maxlength="50" data-lock placeholder="例如 暖调竖幅"></label>
          <div class="studio-row">
            <button type="button" data-field="presetSave" data-lock>保存当前参数</button>
            <button type="button" data-field="presetDelete" data-lock>删除自定义预设</button>
          </div>
        </details>
        <details class="studio-card" data-nai-only>
          <summary>采样与出图偏好</summary>
          <div class="studio-grid">
            <label>采样器<select data-field="sampler" data-lock>${samplerOptions}</select></label>
            <label>步数 <output data-field="stepsOut"></output><input type="range" data-field="steps" min="1" max="50" data-lock></label>
            <label>引导强度 <output data-field="scaleOut"></output><input type="range" data-field="scale" min="1" max="10" step="0.1" data-lock></label>
            <label>CFG Rescale <output data-field="rescaleOut"></output><input type="range" data-field="rescale" min="0" max="1" step="0.05" data-lock></label>
            <label class="studio-check"><input type="checkbox" data-field="quality" data-lock>NovelAI 自动质量标签</label>
            <button type="button" data-field="resetDraw" data-lock>恢复绘图默认值</button>
          </div>
        </details>

      </section>

      <dialog class="studio-library-window studio-brief-window" data-field="drawBrief" aria-labelledby="avs-brief-title">
        <header><h2 id="avs-brief-title">本轮想画什么？</h2><button type="button" data-field="drawBriefBack" autofocus>返回</button></header>
        <form class="studio-brief-form" data-field="drawBriefForm">
          <div class="studio-scroll studio-stack">
            <p class="studio-note" data-field="drawBriefSource"></p>
            <p class="studio-note">每项都可以留空。填写的要求与正文有出入时，以你这次填写的为准。</p>
            <div class="studio-grid">${Object.entries(DRAW_BRIEF_FIELDS).slice(0,4).map(([key,{label,max,hint}])=>
                `<label>${label}<input name="${key}" maxlength="${max}" placeholder="${hint}" autocomplete="off"></label>`).join('')}</div>
            ${Object.entries(DRAW_BRIEF_FIELDS).slice(4).map(([key,{label,max,hint}])=>
                `<label>${label}<textarea name="${key}" maxlength="${max}" rows="2" placeholder="${hint}"></textarea></label>`).join('')}
          </div>
          <footer><button class="studio-primary" type="submit">开始生成</button></footer>
        </form>
      </dialog>

      <section data-page="comic" hidden>
        <p class="studio-note" data-field="comicSource"></p>
        <label class="studio-check"><input type="checkbox" data-field="comicFandom" data-lock>自动识别同人</label>
        <p class="studio-note" data-field="comicFandomStatus" role="status" hidden></p>
        <div class="studio-grid">
          <label>每页版式<select data-field="comicLayout" data-lock>${Object.entries(COMIC_LAYOUTS).map(([key,layout]) =>
              `<option value="${key}">${layout.name}</option>`).join('')}</select></label>
          <label>页数<select data-field="comicPages" data-lock><option>1</option><option>2</option><option>3</option></select></label>
        </div>
        <button type="button" data-field="comicPlan" data-lock>生成分镜草稿</button>
        <div class="studio-stack" data-field="comicEditor" hidden>
          <h3 data-field="comicTitle"></h3>
          <p class="studio-note" data-field="comicWorkStatus" role="status"></p>
          <button type="button" class="studio-primary" data-field="comicGenerate" data-lock>确认分镜并生成</button>
          <div class="studio-row">
            <label class="studio-grow">预览页<select data-field="comicPage" data-lock></select></label>
            <button type="button" data-field="comicExport" data-lock>下载本页 PNG</button>
          </div>
          <canvas class="studio-comic-canvas" data-field="comicCanvas" role="img" aria-label="当前漫画页预览"></canvas>
          <button type="button" data-field="comicScan" data-lock>识别本页落字区</button>
          <label>当前画格<select data-field="comicPanel" data-lock></select></label>
          <p class="studio-note" data-field="comicQuote"></p>
          <div class="studio-row">
            <button type="button" data-field="comicSingle" data-lock>生成这格</button>
            <button type="button" data-field="comicUndo" data-lock hidden>切换上一版</button>
          </div>
          <details class="studio-card studio-stack">
            <summary>编辑画面与文字</summary>
            <label>画面内容<textarea rows="3" maxlength="1200" data-field="comicScene" data-lock></textarea></label>
            <label>景别与取景<input maxlength="280" data-field="comicFraming" data-lock></label>
            <div class="studio-row">
              <button type="button" data-field="comicEarlier" data-lock>移到前一格</button>
              <button type="button" data-field="comicLater" data-lock>移到后一格</button>
            </div>
            <label class="studio-check"><input type="checkbox" data-field="comicAutoScan" data-lock>出图后自动识别落字区</label>
            <p class="studio-note">按页将画格缩略图发送到「连接」中配置的视觉模型。白字黑描边优先排在画内留白，拥挤画格使用格外留白。</p>
            <div class="studio-stack" data-field="comicLetters"></div>
            <button type="button" data-field="comicAddLetter" data-lock>添加文字</button>
          </details>
        </div>
      </section>

      <section data-page="prompts" hidden>
        <h3>提示词编辑</h3>
        <p class="studio-note" data-field="draftSource"></p>
        <p class="studio-note" data-field="draftIdentities" hidden></p>
        <div class="studio-row">
          <button type="button" data-field="plan" data-lock>从楼层提取草稿</button>
          <button type="button" data-field="copyPrompt">复制当前提示词</button>
        </div>
        <details class="studio-card studio-stack" data-field="shotDetails" hidden>
          <summary>编辑镜头方案</summary>
          <div class="studio-grid" data-field="shotFields"></div>
          <div class="studio-stack" data-field="shotActions"></div>
        </details>
        <label><span data-field="positiveLabel">正面提示词</span><textarea data-field="positive" rows="4" data-lock placeholder="场景、人数、动作、镜头和光影"></textarea></label>
        <label>负面提示词<textarea data-field="negative" rows="2" data-lock></textarea></label>
        <label class="studio-check" data-field="applyStyleGroup"><input type="checkbox" data-field="applyStyle" data-lock>使用所选画风</label>
        <div class="studio-row"><h3>独立人物提示词</h3><button type="button" data-field="addRole" data-lock>添加人物</button></div>
        <div class="studio-stack" data-field="roles"></div>
        <button class="studio-secondary" type="button" data-field="drawDraft" data-lock>按这份提示词生成</button>
      </section>

      <section data-page="identity" hidden>
        <label>档案角色<select data-field="identityPerson" data-lock></select></label>
        <p class="studio-note" data-field="identityStatus" role="status"></p>
        <div class="studio-stack" data-field="identityForm" hidden>
          <label>角色类型<select data-field="identityType" data-lock>
            <option value="">请选择角色类型</option>
            <option value="fan">已确认同人角色</option>
            <option value="original">非同人角色</option>
          </select></label>
          <div class="studio-card studio-stack" data-field="fanFields" hidden>
            <div class="studio-row">
              <button type="button" data-field="identitySuggestion" data-lock hidden></button>
              <a data-field="identitySearch" target="_blank" rel="noopener noreferrer">在萌娘百科查找</a>
            </div>
            <div class="studio-grid">
              <label>原作角色名<input data-field="identityName" maxlength="80" data-lock></label>
              <label>原作作品名<input data-field="identityWork" maxlength="100" data-lock></label>
            </div>
            <label>原名或英文名（可选）<input data-field="identityRoman" maxlength="80" data-lock></label>
            <label>剧情中的其他称呼（可选）<input data-field="identityAliases" maxlength="200" placeholder="用逗号分隔" data-lock></label>
            <label>原作外貌特征<textarea data-field="identityFeatures" rows="3" maxlength="600" data-lock placeholder="发色、瞳色、脸部标记等容易辨认的特征"></textarea></label>
            <label>NovelAI 人物标签（可选）<textarea data-field="identityTags" rows="2" maxlength="400" data-lock></textarea></label>
            <label>资料来源（可选）<input type="url" data-field="identitySource" maxlength="500" data-lock></label>
            <a data-field="identitySourceLink" target="_blank" rel="noopener noreferrer" hidden>打开原作资料</a>
          </div>
          <button type="button" data-field="identitySave" data-lock>保存角色类型与原作资料</button>
          <div class="studio-card studio-stack" data-field="identityImageBox" hidden>
            <p class="studio-note">生图参考图用于人物身份。支持图片输入的线路会在自动草稿中附带它，可在人物分栏取消。</p>
            <img class="studio-identity-image" data-field="identityImage" alt="原作人物参考图" hidden>
            <div class="studio-row">
              <button type="button" data-field="identityOfficialImage" data-lock hidden>保存官方人物图</button>
              <a data-field="identityPortraitLink" target="_blank" rel="noopener noreferrer" hidden>打开官方人物图</a>
            </div>
            <label class="studio-file">上传人物参考图<input data-field="identityUpload" type="file" accept="image/png,image/jpeg,image/webp" data-lock></label>
            <button type="button" data-field="identityRemoveImage" data-lock hidden>移除人物参考图</button>
          </div>
        </div>
      </section>

      <section data-page="styles" hidden>
        <details class="studio-card">
          <summary>更多画师串来源</summary>
          <div class="studio-stack">${Object.values(ARTIST_SOURCES).map(({name,href,note})=>
            `<a class="studio-artist-source" href="${href}" target="_blank" rel="noopener noreferrer">${name}</a><p class="studio-note">${note}</p>`).join('')}</div>
        </details>
        <div class="studio-card studio-stack">
          <h3>管理画师串</h3>
          <label>选择要编辑的画师串<select data-field="artistEdit" data-lock></select></label>
          <label>名称<input data-field="artistName" maxlength="${ARTIST_NAME_LIMIT}" data-lock></label>
          <label>正面画师串<textarea data-field="artistPositive" rows="4" maxlength="${ARTIST_PROMPT_LIMIT}" data-lock placeholder="粘贴画师标签、权重或画风描述"></textarea></label>
          <label>负面词（可选）<textarea data-field="artistNegative" rows="2" maxlength="${ARTIST_PROMPT_LIMIT}" data-lock></textarea></label>
          <p class="studio-note">画风词、权重和顺序按原文保存。可在正面用 <code>{{scene}}</code> 指定场景位置，负面用 <code>{{negative}}</code> 指定本轮排除词的位置。</p>
          <div class="studio-row">
            <label class="studio-file">导入 TXT / JSON<input data-field="artistImport" type="file" accept=".txt,.json,text/plain,application/json" data-lock></label>
            <button type="button" class="studio-primary" data-field="artistSave" data-lock>保存新串并启用</button>
            <button type="button" data-field="artistUpdate" data-lock>更新所选</button>
            <button type="button" data-field="artistDelete" data-lock>删除所选</button>
          </div>
        </div>
        <h3>默认画风参考</h3>
        <p class="studio-note">上传后本轮使用这张图的画风。画面内容按当前剧情和要求绘制。</p>
        <label>当前参考<select data-field="styles" data-lock></select></label>
        <label class="studio-file">上传参考图并提取画风<input data-field="upload" type="file" accept="image/png,image/jpeg,image/webp" data-lock></label>
        <label class="studio-check" data-field="sendNaiStyleRow"><input type="checkbox" data-field="sendNaiStyle" data-lock>NAI 同时发送画风原图（额外消耗点数）</label>
        <details class="studio-card" open>
          <summary>编辑或新建画风</summary>
          <label>预设名称<input data-field="styleName" maxlength="70" data-lock></label>
          <div class="studio-grid" data-field="styleFields"></div>
          <label>补充画风要求<textarea data-field="stylePositive" rows="3" data-lock></textarea></label>
          <label>画风排除项<textarea data-field="styleNegative" rows="2" data-lock></textarea></label>
          <div class="studio-row">
            <button type="button" data-field="styleUpdate" data-lock>更新所选画风</button>
            <button type="button" data-field="styleNew" data-lock>另存为新画风</button>
            <button type="button" data-field="styleRemove" data-lock>删除所选画风</button>
          </div>
        </details>
      </section>

      <section data-page="gallery" hidden>
        <div class="studio-grid">
          <button type="button" class="studio-primary" data-field="openComicLibrary" data-lock>漫画库</button>
          <button type="button" class="studio-primary" data-field="openImageLibrary" data-lock>插图库</button>
        </div>
      </section>

      <dialog class="studio-library-window" data-field="imageLibrary" aria-labelledby="avs-image-library-title">
        <header><h2 id="avs-image-library-title">插图库</h2><button type="button" data-field="closeImageLibrary" autofocus>返回</button></header>
        <div class="studio-scroll studio-stack">
        <p class="studio-note" data-field="historyLabel"></p>
        <div class="studio-gallery" data-field="history"></div>
        <div class="studio-row">
          <button type="button" data-field="imageHistoryPrev">上一批</button>
          <button type="button" data-field="imageHistoryNext">下一批</button>
        </div>
        <figure data-field="historyDetail" hidden>
          <button type="button" data-field="imageHistoryBack">返回列表</button>
          <button class="studio-image-button" type="button" data-field="historyZoom" aria-label="查看原图"><img data-field="historyImage" alt="历史插画"></button>
          <p data-field="historyMeta"></p>
          <details class="studio-card" data-field="metadataBox">
            <summary>查看出图参数与提示词</summary>
            <dl class="studio-metadata" data-field="metadataValues"></dl>
            <pre class="studio-prompt-view" data-field="metadataPrompt"></pre>
          </details>
          <div class="studio-row">
            <a data-field="historyDownload">下载原图</a>
            <button type="button" data-field="insertHistoryArt" data-lock>插入正文</button>
            <button type="button" data-field="redrawHistory" data-lock hidden>重画这张</button>
            <button type="button" data-field="recipeCompare" data-lock hidden>以当前配方对照</button>
            <button type="button" data-field="reuse" data-lock>载入提示词与参数</button>
            <button type="button" data-field="removeImage" data-lock>删除记录</button>
          </div>
          <form class="studio-row" data-field="imageRename">
            <label class="studio-grow">插画名称<input data-field="imageName" maxlength="54" required></label>
            <button type="submit" data-lock>保存名称</button>
          </form>
        </figure>
        <details class="studio-card" data-field="compareBox" hidden>
          <summary>并排比较生成结果</summary>
          <div class="studio-grid studio-compare">
            <figure>
              <label>左侧插画<select data-field="compareLeft"></select></label>
              <img data-field="compareLeftImage" alt="左侧插画">
              <figcaption data-field="compareLeftCaption"></figcaption>
            </figure>
            <figure>
              <label>右侧插画<select data-field="compareRight"></select></label>
              <img data-field="compareRightImage" alt="右侧插画">
              <figcaption data-field="compareRightCaption"></figcaption>
            </figure>
          </div>
        </details>
        </div>
      </dialog>

      <dialog class="studio-library-window" data-field="comicLibrary" aria-labelledby="avs-comic-library-title">
        <header><h2 id="avs-comic-library-title">漫画库</h2><button type="button" data-field="closeComicLibrary" autofocus>返回</button></header>
        <div class="studio-scroll studio-stack">
          <p class="studio-note" data-field="comicHistoryStatus" role="status"></p>
          <div class="studio-gallery studio-comic-gallery" data-field="comicHistoryCards"></div>
          <div class="studio-row">
            <button type="button" data-field="comicHistoryPrev">上一批</button>
            <button type="button" data-field="comicHistoryNext">下一批</button>
          </div>
          <figure data-field="comicHistoryDetail" hidden>
            <div class="studio-row">
              <button type="button" data-field="comicHistoryBack">返回列表</button>
              <label class="studio-grow">预览页<select data-field="comicHistoryPage"></select></label>
              <button type="button" data-field="comicHistoryDownload">下载本页 PNG</button>
              <button type="button" data-field="comicHistoryInsert">把本页插入正文</button>
            </div>
            <canvas class="studio-comic-canvas" data-field="comicHistoryCanvas" role="img" aria-label="已保存漫画页"></canvas>
            <details class="studio-card">
              <summary>查看出图参数与提示词</summary>
              <label>画格<select data-field="comicHistoryPanel"></select></label>
              <label data-field="comicHistoryVersionLabel">版本<select data-field="comicHistoryVersion"><option value="current">当前</option><option value="previous">上一版</option></select></label>
              <dl class="studio-metadata" data-field="comicHistoryParams"></dl>
              <pre class="studio-prompt-view" data-field="comicHistoryPrompt"></pre>
            </details>
            <form class="studio-row" data-field="comicHistoryRename">
              <label class="studio-grow">漫画名称<input data-field="comicHistoryName" maxlength="54" required></label>
              <button type="submit">保存名称</button>
            </form>
            <div class="studio-row">
              <button type="button" data-field="comicHistoryClearPage">删除本页画格</button>
              <button type="button" data-field="comicHistoryDelete">删除漫画</button>
            </div>
          </figure>
        </div>
      </dialog>

      <dialog class="studio-library-window studio-insert-window" data-field="chatArtDialog" aria-labelledby="avs-chat-art-title">
        <header><h2 id="avs-chat-art-title">插入正文</h2><button type="button" data-field="chatArtBack" autofocus>返回</button></header>
        <div class="studio-scroll studio-stack">
          <p class="studio-note" data-field="chatArtTitle"></p>
          <label>插到哪一楼<select data-field="chatArtFloor"></select></label>
          <div class="studio-grid" data-field="chatArtPlace">
            <label>正文段落<select data-field="chatArtBlock"></select></label>
            <label>插入位置<select data-field="chatArtPosition">
              <option value="after">段落之后</option>
              <option value="before">段落之前</option>
              <option value="cursor">在光标处</option>
            </select></label>
          </div>
          <label>查看本段，点正文可定位到光标处<textarea data-field="chatArtText" rows="5" readonly></textarea></label>
          <details class="studio-card" data-field="chatArtManage" hidden>
            <summary>本楼已插入的图片</summary>
            <div class="studio-stack" data-field="chatArtAttached"></div>
          </details>
        </div>
        <footer class="studio-stack">
          <p data-field="chatArtStatus" class="studio-note" role="status"></p>
          <button type="button" class="studio-primary" data-field="chatArtInsert">确认插入</button>
        </footer>
      </dialog>

      <section data-page="settings" hidden>
        <h3>API 连接</h3>
        <div class="studio-card studio-stack">
          <h4>视觉提示词 API</h4>
          <label>API 地址<input data-field="visionBase" type="url" data-lock></label>
          <label>联网识别模型（可选）<input data-field="fandomSearchModel" autocomplete="off" data-lock placeholder="留空沿用视觉模型"></label>
          <p class="studio-note">开启同人识别时，提示词连接需支持联网搜索。该连接也用于读取所选的角色设定。</p>
          <div class="studio-row"><label class="studio-grow">视觉模型名<input data-field="visionModel" autocomplete="off" data-lock></label>
            <button type="button" data-field="models" data-lock>获取模型</button></div>
          <label>视觉 API 密钥<input data-field="visionKey" type="password" autocomplete="off" data-lock></label>
          <label class="studio-check"><input data-field="useVisionPreset" type="checkbox" data-lock>使用对话补全预设</label>
          <div class="studio-row" data-field="visionPresetRow" hidden>
            <label class="studio-grow">所选预设<input data-field="visionPresetName" readonly placeholder="请选预设"></label>
            <button type="button" data-field="chooseVisionPreset" data-lock>选择预设</button>
          </div>
          <h4>生图连接</h4>
          <label>使用的接口<select data-field="imageProvider" data-lock>
            <option value="official">NovelAI 官方生图 API</option>
            <option value="other">其它生图 API</option>
            <option value="comfy">ComfyUI 工作流</option>
          </select></label>
          <div class="studio-stack" data-field="officialConnection">
            <label>API 地址<input data-field="naiBase" type="url" readonly></label>
            <label>NovelAI Token<input data-field="naiKey" type="password" autocomplete="off" data-lock></label>
          </div>
          <div class="studio-stack" data-field="otherConnection" hidden>
            <label>兼容协议<select data-field="otherProtocol" data-lock>
              <option value="openai">OpenAI 兼容图片生成</option>
              <option value="nai">NovelAI 兼容图片生成</option>
              <option value="grok">${NATIVE_IMAGE_PROVIDERS.grok.label}</option>
              <option value="gemini">${NATIVE_IMAGE_PROVIDERS.gemini.label}</option>
            </select></label>
            <div class="studio-stack" data-field="compatibleConnection">
              <label>API 地址<input data-field="otherBase" type="url" data-lock></label>
              <label>API 密钥<input data-field="otherKey" type="password" autocomplete="off" data-lock></label>
              <div class="studio-row"><label class="studio-grow">生图模型名<input data-field="otherModel" autocomplete="off" data-lock></label>
                <button type="button" data-field="otherModels" data-lock>获取模型</button></div>
              <label data-field="otherSizeRow">画幅<select data-field="otherSize" data-lock>
                <option value="auto">由服务商决定</option>
                <option value="1024x1024">方形 · 1024 × 1024</option>
                <option value="1024x1536">竖幅 · 1024 × 1536</option>
                <option value="1536x1024">横幅 · 1536 × 1024</option>
              </select></label>
              <label data-field="otherReplyRow">回图格式<select data-field="otherReply" data-lock>
                <option value="default">服务商默认</option>
                <option value="b64_json">Base64（服务商支持时）</option>
              </select></label>
              <small data-field="gptReplyNote" hidden>GPT Image 使用服务商默认回图格式。</small>
            </div>
            ${nativeImageConnection('grok')}
            ${nativeImageConnection('gemini')}
          </div>
          <div class="studio-stack" data-field="comfyConnection" hidden>
            <label>ComfyUI 地址<input data-field="comfyBase" type="url" placeholder="http://192.168.1.20:8188" data-lock></label>
            <button type="button" data-field="comfyTest" data-lock>测试连接</button>
            <details class="studio-card">
              <summary>认证（可选）</summary>
              <label>访问令牌<input data-field="comfyKey" type="password" autocomplete="off" data-lock></label>
            </details>
            <label class="studio-file">导入 API 格式工作流<input data-field="comfyImport" type="file" accept=".json,application/json" data-lock></label>
            <p class="studio-note" data-field="comfyStatus"></p>
            <label>提示词格式<select data-field="comfyPromptMode" data-lock>
              <option value="tags">标签（适合 SDXL 等）</option>
              <option value="prose">自然语言（适合 FLUX 等）</option>
            </select></label>
            <details class="studio-card studio-stack" data-field="comfyBindings" hidden>
              <summary>工作流节点设置</summary>
              <label>正面词<select data-field="comfyPositive" data-lock></select></label>
              <label>负面词<select data-field="comfyNegative" data-lock></select></label>
              <label>回图节点<select data-field="comfyOutput" data-lock></select></label>
            </details>
          </div>
          <label class="studio-check"><input data-field="remember" type="checkbox" data-lock>在此浏览器记住密钥</label>
        </div>
        <div class="studio-card studio-stack">
          <h4>画面资料与通知</h4>
          <label><select data-field="contextCount" aria-label="前文范围" data-lock><option value="0">只读取目标楼层</option><option value="2">附带前两条 AI 回复作背景</option></select></label>
          <label class="studio-check"><input type="checkbox" data-field="useArchive" data-lock>有资料时参考 AVS 角色档案</label>
          <label class="studio-check"><input type="checkbox" data-field="toasts" data-lock>完成或失败时发送酒馆通知</label>
        </div>
        <button type="button" data-field="save" data-lock>保存连接与偏好</button>
      </section>
    </div>
    <footer>
      <div data-field="progressBox" class="studio-progress" hidden>
        <p data-field="progressText"></p>
        <progress data-field="progress" max="1" aria-label="生图任务进度"></progress>
      </div>
      <p data-field="status" role="status" aria-live="polite"></p>
      <div class="studio-row">
        <button type="button" class="studio-primary studio-grow" data-field="make" data-lock>一键画当前回复</button>
        <button type="button" data-field="retryDrawing" data-lock hidden>用现有草稿重试</button>
        <button type="button" data-field="cancel" hidden>取消任务</button>
      </div>
    </footer>`;
}
