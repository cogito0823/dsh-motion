# V2-B · DECISIONS

格式：问题 / 选项 / 选择 / 理由 / 影响。

## D1 · template 模式的 slot 值放哪

- 问题：`compilePlan` 是 template 模式唯一入口，契约要求 `planBrief(brief) -> RenderPlan`，但 RenderPlan schema 里没有 `slots` 字段；compile 需要拿到 title/subtitle/accent 才能填模板。
- 选项：A) 给 RenderPlan 加 `slots` 顶层字段；B) 放进 `scenes[0].content`；C) compile 自己从 brief 推导（但 compile 只收 plan）。
- 选择：**B**。template 模式的 plan 只产出一个 scene（`role:"title"`，覆盖 [0,duration)），slot 值放在该 scene 的 `content` 里；compile 从 `plan.scenes[0].content` 读取 input 名的值。
- 理由：`scene.content` 在 schema 中无子结构、本来就是场景内容载体；不新增字段、不改 schema、不跨写域。
- 影响：template 模式的 RenderPlan 是单 scene；compile 对 required input 缺失时报 `compile.slot.missing`。

## D2 · generated 的 scene.content 结构（B 内部契约）

- 问题：schema 不定义 content 内部结构，场景模块需要稳定输入。
- 选择：
  - `title`: `{kicker, title, lead, index, footer}`
  - `formula`: `{kicker, label, formula, note}`
  - `statement`: `{kicker, statement, support}`
  - `close`: `{kicker, title, note, source}`
- 理由：4 个角色各取所需，全部从 brief 派生（subject / mustInclude / notes / tone / contentType / audience / language / duration），无随机、无网络。
- 影响：场景模块对缺字段有 fallback；compile 只做透传，不做内容推断。schema 不改。

## D3 · auto 模式下"模板可用"的判定

- 问题：01-modules 说 auto 时"有匹配 template 且 slots 可满足 → template"，未定义兼容细节。
- 选择（全部满足才算可用）：
  1. 候选来自 `retrieval.templates`（有 retrieval 时按其顺序）否则 `library.templates`；
  2. 卡在 `library.templates` 中能找到（否则无法编译，跳过）；
  3. `engine === "html"`；
  4. `aspect` 与 brief 完全相等；
  5. `fps` 与 brief 完全相等；
  6. `|card.duration - brief.duration| <= 1/fps`（模板时长是成品时长，不随时间拉伸）；
  7. 所有 `required` input 都能从 brief 派生且非空。
- 理由：模板是固定时长/画幅的成品 composition，硬拉伸会破坏时间轴；fps/aspect 不同则模板像素与帧数契约不成立。宁可回退 generated（有三条 fixtures 里的 9:16/12s/24fps 用例验证回退）。
- 影响：`auto` 在 16:9/30fps/10s brief 上选 `template/kinetic-card`，在 15s、9:16、24fps 上都回退 generated；`mode:"template"` 强制时找不到可用模板抛 `plan.template-unavailable`，不静默回退。

## D4 · generated 的四段时长切分

- 问题：任务给的比例是 title 0-4 / formula 4-10 / statement 10-13 / close 13-15（15s 基准），任意 duration/fps 下需 sum=duration ±1 帧、start 连续、且不能切出 0 帧场景。
- 选择：在**帧**域按权重 `[4,6,3,2]`（总 15）做最大余数法分配整数帧：`totalFrames = round(duration*fps)`，每段先取 floor，按小数余量从大到小补帧，保证 `sum(frames) === totalFrames` 精确；`start_i = round(cumFrames_i/fps, 6)`，`duration_i = round((cum_{i+1}-cum_i)/fps, 6)`。最短 brief 6s@30fps=180 帧时四段仍 ≥ 24 帧。
- 理由：帧域整数分配天然精确满足 ±1 帧和连续 start；浮点只用一次 round(6) 输出。
- 影响：15s/30fps → 4/6/3/2s（450 帧）；12s/24fps → 77/115/58/38 帧（合计 288）；9:16 不影响时间轴。`scene.id` 固定 `hook/formula/statement/close`。

## D5 · planBrief 不写 `createdAt`、不 import schema.mjs

- 问题：schema 示例里有 `createdAt`，但必填清单没有；写 `new Date()` 会让 plan 不可复现，且 00-overall 原则禁止 Date.now。
- 选择：不产出 `createdAt`；plan 完全由 `(brief, library, retrieval)` 决定。plan.mjs 不 import `schema.mjs`（松耦合、A 未落地时也能独立跑），RenderPlan 合法性由测试用 A 的 `validateRenderPlan` 校验。
- 理由：确定性优先；schema 校验仍在验收链路上（测试硬校验），没有绕过契约。
- 影响：同一 brief 两次 planBrief `deepEqual`；compile 写 `plan.json` 内容稳定。

## D6 · generated 模式不写 `project/index.html`

- 问题：01-modules "输出统一 project/index.html + scenes.json" 与 task-12 的 generated 产物清单（scenes/<id>/index.html + scenes.json）字面冲突。
- 选择：generated 只有 `project/scenes/<id>/index.html` + `project/scenes.json` + `project/plan.json`；`project/index.html` 仅 template 模式存在（模板复制品）。与 C 已对齐：C 按 `plan.json.mode` + `scenes.json` 判定入口。
- 理由：generated 没有单一入口页面（逐 scene 渲染，assembly 由 plan.start 决定）；多写一个 index.html 会让 renderer/QA 的入口探测产生歧义。
- 影响：01-modules 那句话按"C 的入口约定"解释；已在 PROGRESS 通知 Lead/C。如果 Lead 要求 generated 也必须有 project/index.html，我加一个明确标注为 storyboard 的 hub 页即可（不影响 scene 页）。

## D7 · scene 页的 `window.render(t)` 时间基准 + 首帧非空

- 问题：renderer 逐 scene 渲染时传什么时间；首帧不能是空画面。
- 选择：局部时间 `t ∈ [0,duration)`；页内常量 `DURATION` 来自 buildScene 入参，`render(t)` 内 clamp。动画只做 transform / opacity / clip-path / 宽度等确定性函数；标题/公式/statement 主文本在 t=0 即处于可视区（opacity=1），入场只做位移/缩放/线条生长，保证 t=0 截图非空。
- 理由：Lead 已批准的时间契约；避免 renderer 需要传全片偏移，也避免 t=0 空白导致 review 首帧非空检查失败。
- 影响：`window.__sceneMeta = {id, role, duration}` 供 debug；不写 `__t0`。

## D8 · 场景 token 注入方式

- 问题：scenes 需要 tokens 驱动颜色/字体，但 scene 页是独立 HTML。
- 选择：`buildScene` 返回的 `css` 前置 `:root{--bg/--fg/--muted/--line/--accent/--font-display/--font-body/--font-mono}`（值全部来自入参 tokens，缺省用内置 editorial 兜底）；compile 把 css 内联进 `<style>`，把 js 内联进 `<script>`。不写外部 css/js 文件、无相对资源依赖。
- 理由：满足 task-12 "内联 css/js"；C 的静态服务只需页面本身；模板模式是唯一允许独立文件的路径。
- 影响：generated scene 是单文件自包含；改 tokens 只需重编译。

## D9 · 模板 preview.png 用真实截帧

- 问题：TemplateCard 的 `preview` 是可选字段；库/人工看卡时需要预览。
- 选择：用编译后的 demo 项目（`demo-kinetic` brief，title=KINETIC，subtitle="Type in motion — ten seconds of pure letterform."）在 t=2.2s 用 C 的 renderer 真实截帧，写入 `v2/library/templates/kinetic-card/preview.png`，并在 `template.json` 加 `"preview": "preview.png"`（schema 形状/存在性校验通过）。
- 理由：预览与真实渲染一致，不是手绘示意；且 preview 是 schema 允许的可选字段，未新增字段。
- 影响：模板目录多一个 ~46KB PNG；compile 复制模板目录时会一并复制（无副作用）。

## D10 · 画幅/中文排版自检口径

- 问题：contact sheet 目检发现 statement 正文用 `ch` 限量宽度时，中文字符宽度≈1em 而 `ch`≈0.5em，导致 9~10 行正文越过画面底部；title/close 的 lead/note 同理有拥挤风险。
- 选择：场景内文本量宽统一改成 `min(Nem, 100%)`（em 相对字号，对中英文都稳定）；plan 派生文案 clamp 收紧：title.lead 72 / statement 56→64 / close.note 64 / formula.note 96 / support 72 字符。
- 理由：中文排版的度量单位必须与字号挂钩；content 来自 brief，长度不可控，必须在 planner 和 scene CSS 两层兜底。
- 验证：重编译三个 fixture 项目，逐 scene 在 `t=0/25%/50%/75%/末帧` 调 `window.__audit()`：全画幅 `issues: []`（audit 会报 `box.outframe` / `box.collapsed` / `contrast.low`）；16:9、9:16、1:1 三画幅全部通过；全片渲染 blankCount=0。
- 影响：文案过长会确定性截断（加 `…`），不新增字段。
