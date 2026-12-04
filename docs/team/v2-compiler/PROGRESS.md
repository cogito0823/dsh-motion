# V2-B · Planner + Compiler + Scenes · PROGRESS

任务：`task-12`。写域：`v2/src/plan.mjs`、`v2/src/compile.mjs`、`v2/src/scenes/**`、`v2/library/templates/**`、`v2/test/plan.test.mjs`、`v2/test/compile.test.mjs`、`docs/team/v2-compiler/**`。

## 2026-12-05 · 开工

已完整读契约：`docs/v2/00-overall.md`、`docs/v2/01-modules.md`、`docs/v2/02-schema.md`；并读 `v2/fixtures/README.md`（V2-D 的验收期望）。

### Schema 确认（无阻塞）

- RenderPlan 必填：`schema,id,mode,duration,fps,aspect,scenes`；`mode ∈ {template,generated}`；`scenes ≥ 1`；`role ∈ {title,formula,statement,close}`；`start` 连续；`sum(duration) === duration ±1 帧`。
- template 模式 `templateId` 非空且 `styleId` 为 null；generated 模式 `styleId` 非空且 `templateId` 为 null（与 V2-D fixtures README 一致）。
- `RenderPlan.createdAt` 不在必填列表：planBrief 不写墙钟时间（保证纯函数/可复现），保持计划可确定性复现。**不是字段改动**，只是不产出可选字段。
- `scene.content` 在 schema 中无子结构，由 B 定义（见 `DECISIONS.md` D2）；template 模式的 slot 值放在 `scenes[0].content`，compile 从那里取，不发明新的 RenderPlan 顶层字段。
- `scenes.json` 是编译产物、不是 schema 卡片；01-modules 只要求 `at least [{id,role,source,start,duration}]`，按此产出（source 相对 projectDir）。

### 时间契约（Lead 已批准，C 已对齐）

- 每个 scene 页 `window.render(t)` 只接受**场景局部时间** `t ∈ [0, scene.duration)`；`plan.start` 只用于装配；不写 `window.__t0`。
- `window.__ready = true`（布尔）在页内 `render(0)` 后置位；`window.render(t)` 同步；`window.__audit()` 返回文本/盒子/对比度。
- 页面内无 `Date.now` / `Math.random` / 网络 / CSS transition；首帧（t=0）非空。

### 待定接口（防御式实现，不阻塞）

- A 的 `loadLibrary(root)` 返回 `{styles, templates, warnings}`（01-modules 冻结）。模板卡到磁盘目录的映射未在 schema 中定义：
  - compile 的模板目录解析顺序：卡内 `dir/path/templateDir/root/_dir`（相对 library.root 或绝对）→ `library.root + library/templates/<id 去掉 "template/" 前缀>` → `library.root + templates/<尾段>`。
  - 若 A 最终给别的字段，只需改 `compile.mjs#resolveTemplateDir` 一处。
- `planBrief` 不 import `schema.mjs`（避免 A 未就绪时 plan 不可用，也避免循环依赖）；RenderPlan 的 schema 校验由测试对 A 的 `validateRenderPlan` 做。这是"plan 产出合法 + 测试校验"，未绕过契约。

### 分工内部顺序

1. scenes runtime + 4 个场景模块（先保证 HTML/render/__ready/__audit 契约与首帧非空）；
2. kinetic-card 模板；
3. compile（generated/template 两路 + plan.json + scenes.json）；
4. plan（auto 解析、template 兼容、generated 切分）；
5. node:test 两文件；等 A 的 `schema.mjs` 落地后接 schema 校验跑全绿；
6. 给 C 发可跑示例项目路径，等其 10 帧短渲染反馈。

## 2026-12-05 · 实现进度

- [x] `v2/src/scenes/{runtime,title,formula,statement,close,index}.mjs`
- [x] `v2/library/templates/kinetic-card/{template.json,index.html,preview.png}`
- [x] `v2/src/compile.mjs`
- [x] `v2/src/plan.mjs`
- [x] `v2/test/plan.test.mjs`、`v2/test/compile.test.mjs`
- [x] 与 A 的 `validateRenderPlan` 联调通过
- [x] 与 A 真实 `loadLibrary(v2)` + `retrieve()` 联调通过（3 个 QA fixture 全部规划/编译成功）
- [x] 与 C 的 renderer 联调：`renderHtmlProject` 能消费 B 生成的 generated/template/9:16 项目
- [x] 给 C 发可跑示例项目路径
- [x] 全片渲染通过（C renderer），blankCount=0 / CFR / duration 精确

### 联调结果（命令与证据）

```bash
node --test v2/test/plan.test.mjs v2/test/compile.test.mjs
# 27 tests / 27 pass / 0 fail（约 0.4s，纯 Node，无 Chrome）
```

用 A 的真实库跑 QA 的 3 个 fixture（`loadLibrary(v2)` → `planBrief` → `compilePlan`）：

| fixture | 结果 plan | 编译产物 |
|---|---|---|
| `brief-template-kinetic.json` | `mode=template`, `templateId=template/kinetic-card`, scenes `[main/title 0-10]` | `/tmp/v2-aligned-tpl`（10s, 30fps, 16:9） |
| `brief-generated-swiss.json` | `mode=generated`, `styleId=style/editorial-swiss`, 4 scenes 4/6/3/2s | `/tmp/v2-aligned-gen`（15s, 30fps, 16:9） |
| `brief-auto-portrait.json` | `mode=generated`（模板 16:9 不匹配 → 回退），4 scenes 3.208/4.792/2.417/1.583s | `/tmp/v2-aligned-auto`（12s, 24fps, 9:16） |

C renderer 抽样验证：`renderHtmlProject(..., { frames: 12 })` 三路都出 CFR mp4，`warnings: []`；
逐 scene 用 `openBrowser + setTime + capture` 目检了 16:9 / 9:16 / 1:1 三画幅的 t=0/中段帧：
首帧非空、无压字出画；`window.__audit()` 文本 5–6 条、盒子齐全、`contrast.min=5.26`（generated）/`5.69`（template）、`issues: []`。
模板 `preview.png` 由编译后的 demo 项目 t=2.2s 真实截帧生成。

grep 产出页面：无 `Date.now`、无 `Math.random`、无 `http(s)://`、无 `transition:`、无未替换 `{{slot}}`。

### 全片渲染回填（C 的 renderHtmlProject，无 --frames 限制）

| 项目 | 成品 | probe |
|---|---|---|
| `/tmp/v2-aligned-gen/out/final.mp4` | 450 帧 / 15.000s / 1920x1080 / 30fps | CFR=true, blankCount=0 |
| `/tmp/v2-aligned-tpl/out/final.mp4` | 300 帧 / 10.000s / 1920x1080 / 30fps | CFR=true, blankCount=0 |
| `/tmp/v2-aligned-auto/out/final.mp4` | 288 帧 / 12.000s / 1080x1920 / 24fps | CFR=true, blankCount=0 |

contact sheet：`/tmp/v2b-sheet-gen2.png`、`/tmp/v2b-sheet-auto2.png`；逐 scene 在 t=0/25/50/75%/末帧跑 `window.__audit()` 全画幅 `issues: []`。
目检发现并修复一轮中文行宽问题（见 DECISIONS D10）：statement 正文不再越出画面。


（后续阶段/阻塞续写在本节下方。）

### D 的独立验收（read-only 跑一次，作为跨模块集成证据）

`node --test v2/test/acceptance.test.mjs` → **19 tests / 19 pass / 0 fail**（约 3.6s，含 CLI render --frames 12 短渲染）。
其中 D2/D4/D5 覆盖 B 的模块文件落盘、plan 三 fixture（template/generated/auto 回退）、compile 两路产物与 scenes.json 契约；D7 确认 v2/src 无旧 route 引用。

## 最终状态（task-12 完成）

- 交付文件：`v2/src/plan.mjs`、`v2/src/compile.mjs`、`v2/src/scenes/{runtime,title,formula,statement,close,index}.mjs`、`v2/library/templates/kinetic-card/{template.json,index.html,preview.png}`、`v2/test/{plan,compile}.test.mjs`。
- 验收：`node --test v2/test/plan.test.mjs v2/test/compile.test.mjs` → 27/27 pass；`node --test v2/test/acceptance.test.mjs` → 19/19 pass；Lead 汇总 `run-all` 112+19 全过。
- 端到端（C renderer）：generated 450f/15s、template 300f/10s、generated-9:16 288f/12s，全部 CFR、duration 精确、blankCount=0；review PASS。
- 契约遵守：未改 schema/library/retrieve/render/bin/fixtures 与旧目录；plan 不产出可选 `createdAt`（确定性）；template 模式 `styleId:null` + `templateId`，generated 模式反之；scene page 局部时间 `render(t)`，`__ready=true` 布尔，`__audit()` 文本/盒子/对比度。
- 记录：`PROGRESS.md`（本文件）+ `DECISIONS.md`（D1–D10，含 slot 位置、auto 兼容规则、帧域切分、时间基准、token 内联、generated 无 index.html、preview、中文行宽兜底）。

### C 侧独立复验（03:48:55 重编译后的 aligned 项目）

- `/tmp/v2-aligned-gen`：450f / 15.000s / 1920x1080 / 30fps / CFR=true / warnings=[]，review **PASS 14/14**。
- `/tmp/v2-aligned-auto`：288f / 12.000s / 1080x1920 / 24fps / CFR=true / warnings=[]，review PASS 无 fail。
- `/tmp/v2-aligned-tpl`：重编译后 12 帧样本 CFR / 1920x1080 / 30fps 正常（B 侧此前已全片 300f 验证）。
- 目检 statement：16:9 帧 45/68、9:16 帧 30 中文正文在安全区内、不再越出画面；reveal 帧间有变化。
- 消费契约确认：`__ready=true`（布尔）、`render(t)` 同步、页面自包含（无需 `__t0`）均符合 C 的 renderer。

结论：C 无待 B 修改项，B 侧关闭。
