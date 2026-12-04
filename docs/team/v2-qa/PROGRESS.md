# V2-D · QA / Fixtures / Acceptance · PROGRESS

任务：task-14（写域 `v2/fixtures/**`、`v2/test/acceptance.test.mjs`、`v2/test/run-all.mjs`、`docs/team/v2-qa/**`）。

契约（唯一）：`docs/v2/02-schema.md`；模块契约：`docs/v2/01-modules.md`。

## 2026-12-05 · 开工

- 已读 `docs/v2/00-overall.md`、`01-modules.md`、`02-schema.md`。
- 环境：node v26.8.2、ffmpeg/ffprobe 在 PATH、`/Applications/Google Chrome.app` 存在、Playwright headless shell `chromium_headless_shell-1217` 存在 → render 样本测试预期可以真跑（不得伪造）。
- A/B/C 三个写域 agent（v2-core / v2-compiler / v2-render）正在并行实现，`v2/` 尚未落盘。D 先写 fixtures 与测试骨架，等模块出现后联调。

### schema 确认 / 歧义（读契约后）

1. Brief 必填 9 字段；`mode` 枚举 `auto|template|generated`；`aspect` 仅 `16:9|9:16|1:1`；`duration` 6–60。fixtures 严格遵守。
2. 契约未列 `contentType` / `audience` / `language` 的枚举值 → 为避免与 A 的实现冲突，fixtures 采用文档示例值（`formula-proof` / `high-school` / `zh`），不发明新枚举。若 A 实现 enum 更严格，以 A 的 schema.mjs 为准调整 fixture 并记 DECISIONS。
3. RenderPlan 规则：`sum(duration) === duration ±1 帧`、`start` 连续、template 必带 `templateId`、generated 必带 `styleId`；验收按此断言。
4. 时长/画幅多样性要求：3 个 Brief 覆盖 template、generated、auto 三模式，画幅覆盖 16:9 与 9:16，时长覆盖 10s/12s/15s，fps 覆盖 30/24（plan 必须原样保留 brief 的 fps/aspect）。
5. render 验收口径：只渲染 12 帧样本（CLI `--frames 12`），不要求整片；Chrome 不可用时 skip 且写明理由，绝不伪造通过。

## 计划

- [x] `v2/fixtures/`：3 个 Brief + `README.md`（期望 plan 结构说明）
- [x] `v2/test/acceptance.test.mjs`：node:test + spawn，覆盖任务清单全部断言
- [x] `v2/test/run-all.mjs`：A/B/C 单测 + acceptance，失败 exit 1
- [ ] 联调：等 A/B/C 落盘 → 跑通 → 冲突写入 DECISIONS.md 并通知 lead

## 2026-12-05 · 第二轮：acceptance 首跑全绿

命令：`node --test v2/test/acceptance.test.mjs` → **19 tests / 19 pass / 0 fail / 0 skip**（约 4.4s）。

已真实跑通的链路（非 mock）：

- `validateBrief` 3 fixtures；非法 Brief 反例被拒；
- `loadLibrary({root:v2})`：2 styles（editorial-swiss / kinetic-type）+ 1 template（kinetic-card），卡片 schema 全过、warnings 为空；
- `retrieve`：template Brief 命中 template/kinetic-card 且 needsInput=false；generated/auto 有风格 needsInput=false；20s template Brief → templates=[] + needsInput=true；
- `planBrief`：template/generated/auto 三种 fixture 的 RenderPlan 全过 schema；sum duration ±1 帧、start 连续、mode/templateId/styleId 正确；同输入两次 deepEqual（纯函数）；
- `compilePlan`：generated → `plan.json`+`scenes.json`+`scenes/<id>/index.html`（含 window.render/__ready/__audit）；template → 复制 index.html、slots 填 `{{title}}` 无残留；
- CLI `plan --json --out`、`build --json`、`render --frames 12 --json`（Chrome CDP 真跑，3.4s）、`probeMp4`、`review --json`；
- render 样本：12 帧 / plannedFrames=450 / 1920x1080 / 30fps；probe cfr=true、frames=12、codec=h264/yuv420p；
- review 写 `review.json`（schema=1/kind=v2-review）+ `REVIEW.md`；短样本 0.4s vs plan 15s 只允许 `video.duration`/`video.frames` 两项 FAIL，其余 12 项检查全 pass——**未把 FAIL 洗成 PASS**；
- `v2/src`、`v2/bin` grep：无 `routes/`、`--route`、`templates/html`；v2/ 下无 routes/ 或 templates/html 目录。

修复的验收自身问题（不改 A/B/C）：

1. `retrieve().templates` 按契约是 `{id,score,reasons}` 引用（非完整卡片），hard filter 断言改为用 library 卡片按 id 核对 aspect/duration。
2. run-all 首跑时 A/B 的 `retrieve.test.mjs`、`plan.test.mjs`、`compile.test.mjs` 尚未落盘 → run-all 正确报 FAIL（缺单测不能假绿），等落盘后重跑。

## 2026-12-05 · 第三轮：A/B/C 单测落盘后跑 run-all

- A 的 `retrieve.test.mjs`、B 的 `plan.test.mjs`/`compile.test.mjs` 落盘后，`v2/test/run-all.mjs` 自动从「缺文件 FAIL」转为全绿。
- B/C 在 03:47–03:49 又更新了 `v2/src/plan.mjs`、4 个 scene 模块、`v2/src/render/browser.mjs`；在**最新快照**（v2 全部文件 shasum 聚合 `51c3a9d73b2feef05013b452dc3a616f5a9039fc`，跑前跑后一致）上重跑最终验收。

## ✅ 最终结果（task-14 验收证据）

命令：`node v2/test/run-all.mjs`（cwd = 仓库根）→ **EXIT 0**

| 套件 | 文件 | tests | pass | fail | skip |
|---|---|---|---|---|---|
| A/B/C 单测 | 7 个：schema / library / retrieve / plan / compile / render / cli | **112** | **112** | 0 | **0** |
| D acceptance | `v2/test/acceptance.test.mjs`（7 个 suite / 19 个 test） | **19** | **19** | 0 | **0** |

```
  [PASS] A/B/C 单测  (exit=0)
  [PASS] D acceptance  (exit=0)
结果：全绿（skip 项见上方 node:test 输出，skip 均有明确原因）
```

### skip 项说明

- **本次运行 0 skip**：本机 `isChromeAvailable()` 命中 Playwright headless shell（`chromium_headless_shell-1217`），12 帧渲染样本是**真跑 Chrome CDP**，非 mock。
- skip 机制已实现并可明确报告：若 `findChrome()` 返回 null，D6 的 render/probe/review 三个测试会 `t.skip('Chrome 不可用（findChrome() 返回 null）；跳过 12 帧渲染样本与 review 断言，不伪造通过。')`，其余纯 Node 断言照常执行；run-all 会把 node:test 的 skip 原样透出。

### 交付物

| 文件 | 内容 |
|---|---|
| `v2/fixtures/brief-template-kinetic.json` | template 模式 Brief：10s / 16:9 / 30fps，精确匹配 `template/kinetic-card` |
| `v2/fixtures/brief-generated-swiss.json` | generated 模式 Brief：15s / 16:9 / 30fps，4 场景，12 帧渲染样本输入 |
| `v2/fixtures/brief-auto-portrait.json` | auto 模式 Brief：12s / 9:16 / 24fps，无兼容模板 → 回退 generated |
| `v2/fixtures/README.md` | 3 个 Brief 的期望 RenderPlan 结构 / 契约断言说明 |
| `v2/test/acceptance.test.mjs` | node:test + spawn 独立验收（19 tests）：schema / library / retrieve / plan / compile / render(12 帧) / probe / review / 旧架构 grep |
| `v2/test/run-all.mjs` | 统一验收入口：A/B/C 7 个单测 + acceptance，缺单测文件即 FAIL，任一失败 exit 1 |
| `docs/team/v2-qa/DECISIONS.md` | Q1–Q9 验收口径（fixture 取值、review 短样本 FAIL 口径、run-all 假绿防护、skip 口径等） |

### 关键实测数据（非 mock）

- `loadLibrary`：2 styles（`style/editorial-swiss`、`style/kinetic-type`）+ 1 template（`template/kinetic-card`），卡片 schema 全过、0 warning。
- `retrieve`：template Brief 命中 kinetic-card 且 needsInput=false；20s/template 反例 → templates=[] + needsInput=true。
- `planBrief`：3 个 fixture 的 RenderPlan 全部通过 `validateRenderPlan`；模板路径 1 scene / generated 4 scenes；sum=duration 精确、start 连续、同输入两次 deepEqual。
- `compile`：generated → `plan.json` + `scenes.json` + `scenes/<id>/index.html`（含 window.render/__ready/__audit）；template → 复制 `index.html` 且 slots 无 `{{...}}` 残留。
- CLI 真跑：`plan --json --out`、`build --json`、`render --frames 12 --json`（约 3.4–4.3s）、`review --json`。
- 渲染样本：12 帧 / plannedFrames=450 / 1920x1080 / 30fps；probe `cfr=true, frames=12, fps=30, h264/yuv420p, duration=0.4s`。
- review 写 `project/review.json`（schema=1 / kind=v2-review）+ `REVIEW.md`：12 项检查 pass；仅 `video.duration` / `video.frames` 因短样本 vs 整片 plan 如预期 FAIL，退出码 = `ok?0:1`，未洗结果。
- `v2/src`、`v2/bin`：grep 无 `routes/`、`--route`、`templates/html`；`v2/routes/`、`v2/templates/html/` 不存在。

### 冲突 / 未决

- 无 schema 级冲突，未改 A/B/C 文件。唯一契约文字歧义（`01-modules` 的 “project/index.html” vs generated 路径）已按 B/C 对齐口径验收，记录在 DECISIONS Q9。
- 未改 `package.json`（不在 D 写域）；入口命令即 `node v2/test/run-all.mjs`，若 Lead 要 npm script 由其自行添加。


