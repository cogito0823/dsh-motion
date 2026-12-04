# v2-core · DECISIONS（A：schema + library + retrieve）

> 格式：问题 / 选项 / 选择 / 理由 / 影响。只定实现口径，不改 `docs/v2/02-schema.md` 字段。

## D1 · `path.missing` 如何在纯函数 schema 里实现

- 问题：错误码表要求 `path.missing`（entry/spec/preview 文件不存在），但 01-modules 要求 schema 纯函数、无 IO。
- 选项：① schema 内直接 stat（违反无 IO）；② 删除该校验（缺错误码）；③ 注入存在性谓词。
- 选择：③。四个 validator 都接受第二参数 `{exists(relPath)=>boolean}`；默认不注入时只校验路径形状（非空字符串、相对路径、无 `..`/盘符/前导 `/`）。注入时失败报 `{code:'path.missing'}`。
- 理由：结构校验保持纯；library 扫描可用 fs 注入真实存在性；测试可注入假 `exists` 精确覆盖 `path.missing`。
- 影响：B/C 直接调 validator 时默认不做文件存在性检查；需要时传 `exists`。library 对 template 的 `entry/preview` 注入真实谓词（相对模板目录），style 的 `spec` 注入相对 styles 目录的谓词。

## D2 · id 正则

- 问题：文档只给示例（`style/editorial-swiss`、`template/kinetic-card`、`plan-euler`），未给正则。
- 选择：Brief/Plan/Scene id = `^[a-z0-9][a-z0-9-]*$`；Style = `^style/[a-z0-9][a-z0-9-]*$`；Template = `^template/[a-z0-9][a-z0-9-]*$`。
- 理由：与三处示例完全一致；小写短横线便于做文件/目录名与 CLI 参数。
- 影响：B 的 template.json 必须写 `id: "template/kinetic-card"`（目录名 kinetic-card）；style 必须 `style/...` 前缀。

## D3 · RenderPlan scene 必填 `content`

- 问题：02-schema 只写「scenes≥1、start 连续、role 枚举」，未逐条列 scene 必填字段；但 `v2/fixtures/README.md` 的验收断言要求「每个 scene 含 `id,role,start,duration,content`」。
- 选择：必填 `id,role,start,duration,content`；`content` 必须是对象（内容键由 scene 模块自定，schema 不限制内部字段）。
- 理由：与 D 的验收契约一致；有 content 才能让 compile/scenes 拿到内容。
- 影响：B 写 plan 时每个 scene 必须带 content 对象，否则 schema 不过。

## D4 · template/generated 的互斥字段

- 问题：文档规则只说「template 模式必须有 templateId，generated 必须有 styleId」，没说另一字段是否必须为 null。
- 选择：template 模式 `templateId` 必须为合法 `template/*`；`styleId` 只能缺省或 `null`，非空报 `mode.fields`。generated 模式 `styleId` 必须为合法 `style/*`；`templateId` 只能缺省或 `null`。
- 理由：与 D 的 fixtures README「template 模式 styleId === null/undefined」契约一致，避免 plan 同时挂两条路径。
- 影响：B 生成 plan 时把另一侧字段显式写 `null` 最稳。

## D5 · TemplateCard duration 的硬过滤

- 问题：StyleCard 的 duration 是范围，TemplateCard 的 duration 是固定值；Brief 10/12/15s 与唯一 10s 模板的关系未定义。
- 选项：① 不按 duration 过滤模板；② 严格相等；③ ±1 帧容差。
- 选择：③ `abs(template.duration - brief.duration) <= 1/fps`，可用 `retrieve(...,{durationTolerance})` 覆盖。
- 理由：模板是固定时长 composition，不能无损拉伸；±1 帧避免浮点/帧率差异误杀。D 的 auto-portrait(12s/9:16) 与 generated-swiss(15s) fixture 注释明确预期「没有匹配模板 → 回退 generated」。
- 影响：template 模式 Brief 必须时长匹配模板；不匹配时 `retrieve` 返回 templates=[]，`needsInput` 按 mode 判定（auto 下为 false，因为仍有 style 可走 generated）。

## D6 · 种子风格支持三种画幅

- 问题：StyleCard.aspect 是能力列表；D 的 auto-portrait fixture 是 9:16。
- 选择：`editorial-swiss`/`kinetic-type` 都声明 `["16:9","9:16","1:1"]`，duration `[6,60]`。
- 理由：风格是视觉语法而非固定画幅；若只有 16:9，9:16 Brief 会检索不到任何风格，generated 路径断掉。
- 影响：B 的 generated 场景/compile 需按 plan.aspect 适配（C 的 renderer 用 plan 的宽高）；16:9 仍是验收主路径。

## D7 · 视觉种子值

- 问题：schema 文档的 StyleCard 示例本身就是 editorial-swiss 的 token 值；「不要复制路线概念」怎么落。
- 选择：`editorial-swiss` 沿用 02-schema 示例 tokens（文档即契约种子）；`kinetic-type` 重新设计：墨黑底 `#0A0B0D`、纸白 `#F2EFE8`、酸性青柠强调 `#C6F24E`，不使用旧的 route tokens 文件/route.json/FRAME.md 结构。banned 写成可判读的具体项。
- 理由：v2 风格是扁平 JSON 卡片，不引入 route 目录概念；两组 tokens 有明显气质区分（纸灰/墨黑）。
- 影响：B/C 只从 StyleCard.tokens 取色与字体，不读 routes/。

## D8 · 检索的硬过滤与词法评分

- 问题：如何把「硬过滤 aspect/duration/engine」与「词法 tags/name/uses/moods」组合，且无命中不默认。
- 选择：
  - retrieve 先硬过滤：style（aspect 含、duration 范围含）、template（engine===选项默认 `html`、aspect 全等、duration ±1 帧）。
  - 再用词法评分：query 字段权重 contentType 2.5 / tone 2.0 / tags 2.0 / subject 1.2 / audience 0.8 / mustInclude 0.5 / banned 0.6 / notes 0.3；卡片字段权重 name 3 / tags 2.5 / uses 2.2 / moods 1.8 / inputs 1.0。逐 term 取最佳字段，避免跨字段重复计分。
  - `Brief.id` 不参与词法（fixture 的 id 含风格提示词，会泄漏成虚假命中）；`Brief.notes` 以 0.3 低权重参与。
  - 附加：style.banned 与 brief.banned 的 token 交集 +0.5/项（上限 1.5，复数保守去 s 归一）；兼容分：style aspect +1.0 / duration 范围 +0.5；template duration 命中 +2.0 / aspect +1.0 / engine +0.5。
  - template 硬过滤除 engine/aspect/duration 外还要求 `fps` 全等（模板是固定 composition；D 的 acceptance `hasCompatibleTemplate` 同口径）。
  - 排序：score 降序，同分按 id 字典序；取 top3（`limit`）。
  - **score=0 不返回**：searchLibrary 只留词法命中（>0）；retrieve 只留词法或兼容分命中（>0）。因此「无命中」= 空数组 + needsInput，不塞默认风格/模板。
- 理由：中文 Brief 的英文桥接主要靠 `contentType`/`tone`（如 formula-proof、precise），与 `uses`/`moods` 天然对齐；banned 对齐是真实约束信号。
- 影响：9:16/12s Brief 仍能拿到风格（硬过滤后按 contentType/tone 排序）；10s/16:9 template Brief 能拿到 kinetic-card（duration/aspect 兼容分保证非零 confidence）。

## D9 · confidence / needsInput 公式

- 选择：`confidence = round(min(1, topScore / (queryMass*2.5 + 1.5)), 2)`，`queryMass` = 查询 term 权重之和（无词法信号时为 0，此时 confidence 取 `topScore/1.5` 归一）。
  `needsInput`：mode=template → templates 为空；mode=generated → styles 为空；mode=auto → 两者皆空。
  另：confidence < 0.35 且有候选时加 warning `retrieve.low`（不改变结果）。
- 理由：分数是可解释的加权和，不需要概率语义；needsInput 表示「该走哪条路径缺资产」，而不是「分数低」。
- 影响：CLI `--json` 可直接透出；D 的 acceptance 可用 needsInput 判断回退路径。

## D12 · 所有 A 模块 API 为同步函数

- 问题：01-modules 的接口写法（`loadLibrary(root)` / `retrieve(...)`）没有 Promise 标记；并行 agent 可能写 `await` 也可能直接取返回值。
- 选择：library/retrieve/schema 全部同步导出（库很小，readFileSync/readdirSync）。C 的 `await loadLibrary(rootDir)` 对非 Promise 值 `await` 是合法的，因此两种写法都兼容。
- 影响：C 的 CLI 已按 `await` 编写，实测可用；B 直接同步调用即可。

## D13 · 校验错误的类型映射（错误码表冻结）

- 问题：文档错误码只有 9 个，没有 `type.invalid`；字段类型不对时用哪个 code 未定义。
- 选择：缺字段/类型不对/空字符串 → `required`（message 写清 expected type）；数值越界/非正数/数组长度不对 → `range`；枚举值 → `enum`；id → `id.invalid`；路径 → `path.missing`。
- 理由：不新增错误码（Lead 批准冻结），保持调用方可按 code 分类处理。
- 影响：断言类型错误时看 `required` + message，不要期待独立 type code。

## D10 · library 返回带路径元数据

- 问题：Lead 2026-12-05 消息批准：`loadLibrary({root})` 返回 `{styles,templates,warnings,root}`；template 卡带 `dir`（绝对路径）与 `path`（相对 root），style 卡带 `path`（相对 root）。
- 选择：按此实现；扫描期不修改卡片原始字段（path/dir 为附加键，validator 允许未知键）。`root` 统一解析为绝对路径。兼容旧调用 `loadLibrary('v2')`。
- 理由：B 的 compile 要复制模板目录，需要绝对 dir；C 的 CLI 要打印根路径。相对 path 便于日志/JSON 稳定。
- 影响：B 用 `card.dir` 解析模板目录，不要自己拼 `library/templates/<id>`;C 用 `library.root`。

## D11 · 模板扫描时序

- 问题：B 的 `v2/library/templates/kinetic-card/` 目前为空；A 的 loadLibrary 遇到缺 `template.json` 时不能崩。
- 选择：缺目录/缺文件/坏 JSON/坏卡片 → 进 warnings（`library.missing`/`library.invalid`/`library.duplicate`），不抛异常；合法卡片照常返回。重复 id 保留路径排序靠前者。
- 理由：A/B/C 并行写，轮询式集成必须可容错；D 的 acceptance 在全部就绪后才断言 templates≥1。
- 影响：B 写坏 template.json 时 CLI 会打出 warning 而不是 crash；收工前 B 应保证 `node -e "loadLibrary()"` 无 warning。
