# AVS 视觉工坊 R1.2.37 — ComfyUI 对照与检查记录

日期：2026-12-01。以 R1.2.36 为基线，仅修复视觉工坊 ComfyUI 接入。默认画风、角色档案及世界书 V4.2.1 未改动。

## 对照结果

| 项目 | 当前实际实现 | 对 AVS 的意义 |
|---|---|---|
| 柏宝绘 | 有真实 ComfyUI 后端；API 工作流模板、节点/模型读取、浏览器直连及酒馆转发、任务编号轮询、图片回收和读取重试。 | 参考工作流变量替换、依赖检查及已受理任务恢复。其默认地址与空工作流并不会自动提供服务、模型或 GPU。 |
| 智库 | 图片出图主要走酒馆 /api/sd/comfy 转发，工作流目录/节点信息可浏览器直连；有内置图、UI 图转换和自定义工作流填值。 | 借鉴连接检查与工作流分工。其服务端转发与 AVS 浏览器直连的跨域条件不同。 |
| 魔女画匣 | 所读版本只有 NAI/OpenAI/Gemini/Grok 原生后端，没有 ComfyUI /prompt、history、view 接入。 | 不能拿它作为 ComfyUI 已实现且可用的证据。外部把 Comfy 包装成 OpenAI API 属于额外服务。 |

可核对的源码：

- [柏宝绘 ComfyUI 后端](https://github.com/wuhehen176/ST-BaiBai-Image/blob/71748e4e6b3ea5ec3e695b88d1998c1c0ac5607a/src/backends/comfyui.ts)
- [柏宝绘默认设置](https://github.com/wuhehen176/ST-BaiBai-Image/blob/71748e4e6b3ea5ec3e695b88d1998c1c0ac5607a/src/state/settings.ts#L120)
- [智库 ComfyUI 模块](https://github.com/ruoege49-ship-it/zhiku-tavern-helper/blob/541ef9518cc438b7bcdc7872e11bacc504e4dc40/runtime.js#L6233)
- [智库连接与工作流](https://github.com/ruoege49-ship-it/zhiku-tavern-helper/blob/541ef9518cc438b7bcdc7872e11bacc504e4dc40/runtime.js#L6290)
- [魔女画匣后端列表](https://github.com/Elainadesne/witch-paintbox/blob/f90b4ec013b44258249321f1d625a6b6fcd5b0b8/src/image-settings.ts#L10)
- [ComfyUI 官方服务路由](https://docs.comfy.org/development/comfyui-server/comms_routes)
- [ComfyUI 官方 API 示例](https://docs.comfy.org/development/comfyui-server/api-examples)

本轮保留 AVS 的浏览器直连方式，没有引入额外代理或另一个常驻服务。

## 本轮确认并修复的问题

1. SD3 的 clip_g 未进入候选文本栏，会残留旧全局词。现连同 clip_l、t5xxl 等输入一起识别。
2. String 类节点此前把所有字符串都视为提示词，可能连 delimiter、action 等配置一起改写。现仅处理明确文本字段或显式占位符，配置保留；String 拼接节点的多输入不再自动整组覆盖。
3. Efficient Loader 等节点的 positive、negative 字符串入口此前无法选择。现支持明确正负字段，并防止同节点两者互相覆盖。
4. ControlNetApplyAdvanced 的正负通道此前可能混淆。现按明确的输出 0/1 规则溯源，未知多路节点不猜测，保留手选。
5. 所有 seed/noise_seed 数字此前被强制写成同一个值。现增加种子绑定，唯一入口可自动识别，多个独立种子保留原值，明确标记只换标记。
6. 增加 %prompt%、%negative_prompt%、%seed% 兼容，同时保留周围固定文本。未实现的模板变量在提交前明确报错，避免发送无效类型。
7. 连接检查此前只看 system 字段是否存在，可能把错误响应判为成功。现在检查标准系统信息结构，并区分网页、鉴权错误和地址路径错误。
8. 已知任务的临时读取失败可以有界重试。只有历史查询和图片读取重试，生成 POST 始终单次；中断状态优先于残留图片，不将中断当成功。

## 无需出图的检查

「检查连接与工作流」在有工作流时只 GET system_stats 和 object_info，检查：

- 服务是否返回标准 ComfyUI 信息。
- 所需节点类是否存在。
- 明确的必填输入是否缺失。
- 静态下拉字段及模型文件名是否在服务器公布的选项里。
- 已知输出节点条件及提示词绑定。

动态、远程、多选下拉等不能可靠静态判断的输入会保守跳过，避免误报。检查失败、取消或地址/令牌/工作流已变化时，不保留过时的通过结果。检查不提交任务，不启动模型执行。

## 保留的边界

- 必须有运行中的 ComfyUI 服务。工坊不附带服务端、模型文件或 GPU。
- 本版要求 API 格式工作流，不自动猜测普通画布 JSON 的所有自定义控件位置。
- 默认保持工作流的模型、尺寸和采样设置。占位符支持范围见 README，不声称完全兼容其它项目的全部模板变量。
- 用户锁定的画师串不会被私自转换权重语法；不同模型/工作流适合的提示词仍可能不同。
- 标准自部署 API 与 Bearer 入口认证是当前接入范围，官方 Comfy Cloud 和 Partner/API 节点的认证另需接入。
- 取消停止等待，不会向共享服务器无条件发送全局 interrupt；已受理任务可能继续运行。
- 单工作流自动保存和删除仍可用；删除只清当前本地配置，历史图和服务器文件保留。
- 多图输出当前选取指定输出中的第一张可用图片。

## 验证与结论

- 全套自动测试 133 项通过。
- 新增工作流兼容测试 12 项通过，覆盖 SD3、String 配置、Efficient Loader、ControlNet、占位符和独立种子。
- 连接与传输测试包含 5 个本地真实 HTTP 模拟服务用例，验证实际地址、GET-only 检查、缺节点/模型、错误、中断和不重复提交。
- 5 项临时实际界面处理函数回归通过，覆盖种子迁移保存、删除、检查结果、取消及过时回调。

这些证明客户端按所测试的标准协议组织工作流、提交和回收图片。它们不是 ComfyUI 扩散模型出图验收：本轮未安装并启动真实 ComfyUI 模型服务器，没有使用 GPU 执行 SDXL/FLUX/SD3，也未完成手机浏览器真机跨域验收。自定义节点校验、显存、模型依赖和完整运行结果仍需真实服务端验证。
