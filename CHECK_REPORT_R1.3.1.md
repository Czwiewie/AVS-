# AVS 视觉工坊 R1.3.1 — Seedream 与 Qwen-Image 接入检查

日期：2026-12-01。基于 R1.3.0。只更新独立视觉工坊 GitHub 扩展，角色视觉档案和世界书 V4.2.1、原有默认画法保持不变。本包不新增酒馆助手导入脚本。

## 新增连接

| 线路 | 已接入内容 | 范围与限制 |
|---|---|---|
| Seedream | 火山方舟 / BytePlus 原生图片 JSON 请求，独立地址、密钥、可手填模型或部署 ID、画幅、分辨率、水印；支持 Base64 回图和安全下载链接回图。 | 推荐列表区分中国区与 BytePlus。按 4.0、4.5、5.0 Lite / Pro / Flash、5.5 的已核实能力配置。未知部署 ID 只用保守文字模式；官方中国区已下线旧模型明确报错，不自动换模型。 |
| Qwen-Image | DashScope 原生同步图片接口，独立模型与连接，地域地址快捷选择，画幅和分辨率，原生图片结果及 Base64 / 链接回图解析。 | 已核对的 2.0、2.1、3.0 型号；未知有效日期别名仅文字模式。旧版 qwen-image / max / plus 异步协议不发送，错误地址会提示。模型、地址与密钥须同地域。 |

两条线路均复用剧情插画、剧情漫画和角色海报流程；支持默认画风、参考画风和画师串。支持图片输入的 Seedream 型号最多发送四张参考，Qwen 最多三张，画风原图占一张。人物参考与画风参考的用途在请求中区分，不把参考图里的人物和服饰自动套进当前画面。客户端上限低于部分服务端上限。

画风方案、专家配方、队列设置快照、历史参数、历史重画、漫画续画及配置备份均接入新线路。密钥单独保存，备份和请求预览不含明文密钥。图片仍入原来的两类图库；插入正文仍须用户确认。

## 本轮修正与保护

- Qwen 的 `input` 是结构化对象。最终提示词单独从画面与画风编译，避免出现 `[object Object]` 或漏掉人物穿搭。
- 原图参考通过两家各自的原生 JSON 字段发送，不套用 GPT multipart 编辑协议。NAI 采样器、CFG 和 Vibe 编码不发送到新线路。
- Qwen 关闭服务端自动扩写。2.0 按 1300 Token 上限做近似估算，已知 2.1 / 3.0 按官方建议 4500 Token 预算检查；超预算提交前提示，绝不截短默认画法、画师串或人物细节。估算不等于官方分词器，仍以服务端实际限制为准。
- Qwen 默认选 3.0 Pro，避免复杂画法频繁触及 2.0 的短提示窗口。具体账号和地域是否开放该模型以控制台为准。
- 下载签名回图链接不携带 API 密钥或 Cookie。链接下载失败不自动重新发送生图 POST；异步任务编号不会被当成成图或自动重发。
- Seedream 水印、画幅和分辨率写入历史与配方。切换型号后，方案和备份先更新可选参数，再恢复值，避免 3K / 4K 被旧型号的下拉选项丢掉。
- 新线路当前不提供涂选遮罩局部修图；原 NAI / GPT 的可用范围保持不变。

## 验证

自动测试 325 项全部通过，0 失败、0 跳过。运行命令：`node --test avs/tests/*.test.mjs`。

- 三入口 × 三画风 × 四型号，共 36 个组合：33 个组合完成模拟规划、生图 POST 和 PNG 解码；3 个 Qwen 2.0 默认画风长提示组合按预期在提交前拒绝，确认没有付费图片 POST，也没有截改原画面方案。
- 另验证 Qwen 2.0 短单人默认画风无参考图可完整发送并模拟回图。
- 覆盖原生请求字段、图片数量、模型分辨率、旧型号与异步错误、Base64 / 链接回图、断链不重发、错误信息密钥遮蔽，以及方案、配方、历史与无密钥备份互配。
- 两项针对参数回填的测试实际执行 studio 控制器函数，验证 5.5 → 4.5 / 4K、5.0 Lite / 3K，以及非激活线路的备份恢复，确认导入后的配置不会被回填改写。
- 静态检查：48 个 JavaScript 模块语法通过；439 个界面字段唯一，控制器静态字段目标完整。

测试使用模拟网络、存储及 DOM，没有调用真实付费 Seedream / Qwen 账号，没有真实 GPU、ComfyUI 或手机浏览器验收。现有浏览器脚本仍附在包内；本环境缺少可执行 Chromium 且下载受阻，不能声称浏览器端到端通过。自动测试只能证明已覆盖的客户端路径，不能保证所有第三方接口、账号权限和最终画质零问题。

## 官方依据

接口和型号资料核对于 2026-12-01：

- [火山方舟图片生成教程](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-tutorial)
- [火山方舟模型下线公告](https://console.volcengine.com/ark/region:cn-beijing/docs/model-deprecation-notice)
- [BytePlus 图片接口](https://docs.byteplus.com/en/docs/modelark/image-generation-api)
- [BytePlus 模型列表](https://docs.byteplus.com/en/docs/modelark/model-list)
- [千问 Qwen-Image 文生图接口](https://help.aliyun.com/zh/model-studio/qwen-image-api)
- [千问 Qwen-Image 图片编辑接口](https://help.aliyun.com/zh/model-studio/qwen-image-edit-api)
- [Qwen 图片生成与编辑接口国际文档](https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference)
