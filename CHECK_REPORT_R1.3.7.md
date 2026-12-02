# AVS 视觉工坊 R1.3.7：非 NAI 原图输入检查

日期：2026-12-03。基于 R1.3.6。角色档案、原 UI、世界书继续使用历史 V4.2.1 的三个原文件，默认 Azur Lane 绘画规则、用户画师串文字与权重保持。

## 发现与修复

已知型号的 GPT、Gemini、Grok、Qwen、Seedream、MiniMax H3 之前就有实际图片输入，不能笼统说它们全都只收文字。本轮发现缺口主要在接口变体、上传前置条件和历史边界：

- 非 NAI 线路也能在未配置视觉 API、看图提取失败时先保存原图画风，随后补文字。元数据原文待分析时仍保存原文，但仅原图模式不会把旧人物、衣服和场景混入提示词。
- 通用附图开关按每套画风保存；未知/不支持线路不能把用户的附图意图自动改成 false。必须明确选择文字模式，或配置真正支持图片的接口。仅原图画风关闭附图时停止。
- OpenAI 兼容改名模型可由用户按服务商文档选择图片文件 edits，或 Qwen JSON 图片协议。选择与当前规范化地址、当前型号绑定，不复制到其它地址、型号或便携方案。已知 GPT 默认自动识别。
- Qwen OpenAI 兼容编辑使用 images/generations 的 JSON image，单图为字符串、多图为数组；不能照搬 GPT 的 images/edits multipart。限制图片数量、每张及总大小，禁用自动扩写；已知 Qwen 2.1 请求不支持的 Base64 回图时明确提示。
- Gemini 增加 generateContent，保留 Interactions 默认。两者分别构造图片数据和请求参数，不混用字段；完整端点切换模型也会规范化。最终回图排除 thought 图片。方案、配方、备份、队列和历史保留接口选择，旧方案/配方/历史缺失时默认 Interactions。
- GPT 1.5 图片输入使用 input_fidelity=high；GPT 2 及后续不盲目添加旧参数。未添加删除 artist 名、权重或原始画师串的清洗步骤。
- 非 NAI 参考图现在计算 SHA-256；历史与漫画基线保留原图指纹、实际附图方式和原图开关。丢失 imageId、原图不存在、被替换、无法核验时停止。
- 每条路线保留原图字节和图片用途映射，画风图不自动当作人物身份。图库记录实际请求附图情况、人物图数量、附图方式，Gemini 显示具体接口。明确要求附图但请求没有数据时也拒绝提交。
- 没有增加失败后改文字、换端点或自动重发的收费请求。图片返回错误和下载失败不再次提交。

## 三仓库对照

| 项目 | 代码证据 | 采用或保留边界 |
|---|---|---|
| 智库 | f8e89c297f99dc8d46a2a1747e0f962522d163a8，runtime.js 6485 起，GPT FormData 经 images/edits 发送图片 | 使用实际文件输入；不复制清洗 artist/权重、超额静默裁图的做法。 |
| 魔女画匣 | 6a7b06ae99a18edbc65b8eb2b0c92cbc63935470，src/openai-image.ts、gemini-image.ts、grok-image.ts、image-provider.ts | 借鉴独立 provider、Gemini 双接口、任务快照与明确图片用途；不把其角色锚点功能说成画风保证，不统一有损 JPEG 压缩。 |
| 柏宝绘 | 71748e4e6b3ea5ec3e695b88d1998c1c0ac5607a，src/state/settings/types.ts、src/generate.ts、src/api/client.ts | 当前后端为 webui/comfyui/nai；LLM 规划接口里的 image_url 不能当作 GPT 生图模型收到图片的证据。参考其格式/大小/张数预检，不额外引入服务器桥接。 |

## 验证与边界

582 项自动测试通过，0 失败、0 跳过；53 个 JavaScript 模块语法检查通过；458 个静态界面字段无重复，控制器字段目标完整。

新增本地真实 HTTP 测试接收 multipart 或 JSON 请求，把其中原图数据还原并与原 Blob 比对 SHA-256，核对 MIME、顺序和用途。覆盖 GPT、Grok、Gemini 两接口、Qwen 原生及兼容、Seedream、MiniMax H3。新增 21 项实际工坊编排测试覆盖插画/漫画/海报×七条路线，验证实际附图、固定图片回包、历史原图指纹、Gemini 接口选择和等待用户确认插入。其它测试覆盖上传、提取失败、历史编辑、方案/配方/备份、缺图/替换/无 WebCrypto 和不重复付费提交。

这是受控传输与流程测试：服务端响应是固定测试图，并非收费模型推理。未配置用户外部 API 凭据，没有完成这些真实服务商的图片生成、安卓酒馆端到端验收或 80%/90% 画风相似度验收。不能把“工坊确实发了图片”写成“模型必然理解并遵循了画风”。此前用户认可 GPT A5/B5 是针对当时样张的验收，不代表本轮所有接口。

当前 ComfyUI 通用工作流仅注入文字，未绑定图片上传和参考节点，明确保留这一边界，不假称支持原图。旧 MiniMax image-01 只支持人物类参考，不用作画风原图。未知模型和中转不能仅靠一个名字被推定具备看图能力。

## 官方接口依据

- GPT：https://developers.openai.com/api/reference/resources/images/methods/edit
- Gemini：https://ai.google.dev/gemini-api/docs/generate-content/image-generation ，https://ai.google.dev/api/generate-content
- Grok：https://docs.x.ai/developers/model-capabilities/images/editing ，https://docs.x.ai/developers/model-capabilities/images/multi-image-editing
- Qwen：https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference
- Seedream：https://docs.byteplus.com/en/docs/ModelArk/image-generation-api
- MiniMax：https://platform.minimax.io/docs/api-reference/image-generation-h3-edits
