# plugin-core · PROGRESS

Task-15（P1 Plugin Core：HTML scene tools）。写域：`lib/index.js`、`lib/html/**`、本目录。

## 2026-12-05 开工

- 已读唯一契约：`docs/plugin/PLAN.md`、`docs/plugin/SCHEMA.md`；schema 不改。
- 现状：旧 `lib/index.js` 注册 motion_doctor/setup/frames/render/probe/formula_check
  + `lib/skills.js` provider；旧 manimgx 脚手架（templates/python）已移除。
  v2 渲染层可用：`v2/src/render/{browser,html,assemble,probe}.mjs`。
- 目标：新工具全部围绕“agent 写的 HTML/Canvas scene 工程”：
  `motion_doctor`、`motion_library`、`motion_html_frames`、`motion_html_render`、
  `motion_review`、`motion_probe`；旧 motion_frames/motion_render/motion_setup 注销。
- 先写本文件 + `docs/team/plugin-core/DECISIONS.md`，再落代码。

## 模块计划

| 文件 | 职责 | 关键导出 |
|---|---|---|
| `lib/html/errors.js` | 统一错误 `MotionError`（code 用 SCHEMA 错误码） | `MotionError`, `isMotionError`, `toErrorPayload` |
| `lib/html/project.js` | 解析/校验 brief.json + plan.json + scenes.json | `WORKSPACE_DIR`, `resolveProjectPath`, `readProject`, `validateProject`, `summarizeProject` |
| `lib/html/doctor.js` | node/ffmpeg/ffprobe/Chrome/字体/库索引 | `doctor` |
| `lib/html/library.js` | 只读 `v2/library/lemo/index.json`，风格参考检索 | `searchLibrary`, `getLibraryStyle` |
| `lib/html/audit.js` | scene HTML 静态契约审计（render/__ready/禁 API/资源本地） | `auditScene`, `auditProject` |
| `lib/html/render.js` | 复用 v2 render 层出帧/成片/探测 | `isChromeAvailable`, `renderFrames`, `renderProject`, `probeVideo` |
| `lib/html/review.js` | probe+blank+契约 → `review.json` + `REVIEW.md` | `reviewProject` |
| `lib/index.js` | 重写 `apply()`，只注册 v4 六个工具 | `apply`, `sessionCwd`, `toolConfig` |

## 验收清单

- [ ] `node --check lib/index.js lib/html/*.js` 全绿
- [ ] `motion_doctor` 在无 Python 环境下可调用（本模块不 import Python/旧 lib）
- [ ] `motion_library` 搜到 Lemo 风格并给 reasons
- [ ] 临时项目：校验/缺 scene 明确报错、frames 出 PNG、render 出短 MP4、review 写 REVIEW.md+review.json
- [ ] 删除旧工具注册（motion_frames/motion_render/motion_setup），无旧 import
- [ ] `apply(ctx, {})` 用 mock ctx 可跑通（QA 联调）

## 结果（完成后补）

## 2026-12-05 实现完成（P1）

- `lib/html/` 7 个模块落地：errors / project / audit / library / doctor / render / review；
  另加 `lib/html/errors.js` 统一 MotionError（SCHEMA 6 个码 + 5 个扩展，见 DECISIONS D-002）。
- `lib/index.js` 重写：注册 6 个 v4 工具；旧 motion_frames/motion_render/motion_setup 注销；
  formula_check 未注册（依赖 Python sympy，PLAN 标 optional，见 D-010）。
- 不 import 旧 lib/ops|design|approvals|env|project；v2 渲染层只读复用。
- skills provider：`lib/skills.js` 保留，apply 里走动态 import + ctx.inject(['skills'])，
  失败只记日志（新 skills 目录 motion-director/motion-review/motion-style 已验证可注册）。
- 三个 agent 的 API 询问已同步最终契约（qa/skills/pack）。

## 验收证据（本机，Node v26.8.2 / Chrome / ffmpeg 7）

- `node --check lib/index.js lib/html/*.js`：exit 0（逐文件 + 一次多文件都过）。
- `.tmp-verify/run-verify.mjs`（解析/校验/审计/library/doctor）：ALL PASS；
  覆盖：slug/相对/绝对解析、4 类非法项目分别报 project.missing / plan.invalid /
  brief.invalid / scene.missing、source 穿越与绝对路径拒绝、audit 抓缺 render/Date.now、
  library blueprint/空 query/无命中、doctor ready 全 true 且 cjk 字体存在、Python.required=false。
- `.tmp-verify/run-render.mjs`（临时 2-scene 8s 项目）：RENDER ALL PASS；
  frames 4 张 PNG（900ms）；12 帧样本 1.7s；**全片 240 帧 17s，probe 30fps/1920x1080/CFR**；
  `reviewProject` 全片 **PASS**（空镜 0、首帧非空、duration 8.000s）；坏 scene 渲染前被
  `scene.contract` 拦截；无成片 review 报 `review.failed`。
- `.tmp-verify/run-tools.mjs`（mock ctx 走 apply + 六工具 execute）：TOOLS ALL PASS；
  slug 走会话项目集、绝对路径、缺项目 `{ok:false,error:{code,hint}}`、无会话 cwd 时
  绝对路径可用 / slug 给绝对路径提示、skills provider 注册成功。
- QA 的两条真实样例（examples/sky-blue、examples/matrix，plugins-qa 正在落地）：
  契约校验通过（audit 0 error/0 warning），抽帧非空（YMAX-YMIN 190+），
  sky-blue 12 帧短样本 probe CFR 通过。目检标题/网格画面正常。
- `node scripts/smoke.mjs`：除 `test/run-all.mjs`（QA 写域，尚未落地）外全部通过；
  lib/index.js 无旧路径字符串/旧工具注册，6 个工具名齐全。

## 未做 / 交给集成

- `formula_check` 表单可选，本轮未注册（无 Python 也不启动）。
- 首帧非空在 `motion_html_frames` 阶段不做像素级判定，留给 `motion_review`/probe（DECISIONS D-006）。
- `npm run check` 包含 `node --check test/run-all.mjs`，等 QA 落地 test/ 后才能全绿。
- 临时自验目录 `.tmp-verify/` 跑完删除，不入库。

## 2026-12-05 集成验收（QA 落地后）

- `npm run check`：exit 0（lib/index.js + 7 个 lib/html 模块 + test/run-all.mjs）。
- `node scripts/smoke.mjs`：**smoke passed**（plugin v4 结构契约；旧脚手架 absent；v2 Lemo index 无 demo）。
- `npm test`（plugin-qa 的 test/plugin-html.test.mjs）：**9/9 pass**（16.6s）：
  examples 契约 / scene HTML 契约 / 非 Lemo demo / readProject+validateProject /
  非法项目错误码 / audit 0 error / renderFrames 6 帧 1920×1080 首帧非空 /
  renderProject 12 帧短样本 + probe CFR + review.json。
- 结论：P1 plugin core 与 P3 QA 测试真实联调通过，无接口返工。

## 2026-12-05 P2 清理（plugin-qa 全片验收反馈）

- plugin-qa 全片验收：sky-blue 450/450 帧 15.000s、matrix 300/300 帧 10.000s，CFR/1920x1080，
  full-gate review **PASS**（blankCount 0、issues []），独立 motion_probe 交叉一致。
- 采纳 QA 的 P2 建议：`renderProject` 过滤 v2 的 “plan.json 缺失 mode” 预期 warning
  （v4 SCHEMA 无 `mode` 字段），并把推断结果作为 `mode` 字段返回；见 DECISIONS D-019。
- 复验：符合 schema 的项目 `renderProject.warnings=[]`、`mode='generated'`；其他 warning 不吞。
  `node --check` / `scripts/smoke.mjs` 仍通过。
