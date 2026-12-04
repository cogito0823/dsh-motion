# plugin-skills · PROGRESS

任务：task-16（P2 Plugin Skills：director/review）。写域：`skills/**`、`docs/team/plugin-skills/**`。

## 2026-12-05 · 开工

- 读 `docs/plugin/PLAN.md`、`docs/plugin/SCHEMA.md`；确认 v4 目标：agent 写任意 HTML/Canvas scene，插件负责契约/渲染/审计/评审闭环，不再播放固定 demo。
- 读 `v2/library/lemo/index.json`（99 项，schema 1，字段 id/slug/name/nameZh/category/demoTitle/folder/demoEntry/source/license）与 `v2/src/lemo-library.mjs`；确认库只存索引、demo 不在仓库。
- 确认旧 skills 已不在工作区（`animation-router` / `design-spec` / `qa-rubric` 均已移走），`skills/` 是空目录；本任务从零建 3 个新 skill。
- 已给 plugin-core 发消息对齐 v4 工具入参/返回；给 plugin-pack 确认 `package.json.files` 含 `skills`（pack 回复：已落地，smoke 会断言 `skills/motion-director/SKILL.md`）。

## 交付

- `skills/motion-director/SKILL.md`（440 行）：完整工作流 + 项目结构（brief/storyboard/plan/scenes 模板）+ 选 1–3 个 Lemo 风格参考 + scene 契约 12 条 + 最小可运行 Canvas 示例 + 常见失败修法 + 12 条自检。
- `skills/motion-review/SKILL.md`（181 行）：抽帧计划（首帧/入场/中段/尾帧/切点/快速段）+ P0/P1/P2 + PASS/WARN/FAIL 判定 + `REVIEW.md` 结构 + 修复回路 + 6 个常见误判；明确不评 10 分制。
- `skills/motion-style/SKILL.md`（157 行）：六层提取表（色/字/材质/构图/运动/签名）+ token 模板 + 3 个转译样例 + 反抄三问。
- 旧 skills 未恢复；`skills/` 下只有这 3 个新目录，无散落文件。

## 与 plugin-core 的契约对齐（2026-12-05）

core 确认的最终契约已写进 skill 正文：

- `motion_library { query?, limit? }` → `results[].reference.styleUrl / localStylePath / demoEntry / cached`；空 query 只给 categories + needsInput（不默认选片）。
- `motion_html_frames { project, times?, out? }` → `frames[]`（绝对 PNG 路径）+ `captures` + `audit.issues{code,severity,message,scene}`；times 支持 `"1.5"`（全片绝对秒）、`"title:1.5"`（幕内局部）、`"end"` / `"title:end"`。
- `motion_html_render { project, out?, frames?, width?, height?, fps? }` → `mp4` + `probe` + `issues`。
- `motion_review { project, video? }` → 写 `REVIEW.md` + `review.json`，`verdict = PASS | WARN | FAIL`（无审美分）。
- `motion_probe { video }` → 空镜/CFR/VFR。
- 所有工具 `project` 解析一致：裸名 = `<会话 cwd>/dsh-motion-projects/<name>`；错误返回 `{ok:false,error:{code,message,issues?,hint?}}`。
- `lib/skills.js` 的 bundled-skills provider 保持不变：目录名 == frontmatter name 即可注册。

## 验收证据

1. **frontmatter 可解析**
   - `node /tmp/validate-skills.mjs`（调用真实 `lib/skills.js` 的 `listSkillCandidates()`）：3 个 skill 全部解析，`dir == name`，description 单行非空；67/67 checks passed（含与 `lib/index.js` 实际注册工具清单、落地参数/错误形状的交叉校验）。
   - 独立用 PyYAML 再解析 3 份 frontmatter：`name` / `description` 均正确，无多余字段。
2. **文档内 JSON 模板可用**
   - director 的 brief/plan/scenes/storyboard 4 个 JSON 块全部 `JSON.parse` 通过；plan `sum(duration)=15 == brief.duration`、start 连续、role 合法、scenes 与 plan 逐字段一致；storyboard 与 plan 一致；styleRefs 为合法 `lemo/*` id。
   - style 的 design JSON 块可解析。
   - 正文引用的 22 个 `lemo/<slug>` 风格 id 全部真实存在于 `v2/library/lemo/index.json`。
3. **最小示例 scene 真跑过**
   - 用 v2 CDP 客户端（Chrome headless 1920×1080）加载 `file:///tmp/motion-scene-example.html`：`window.__ready === true`、`typeof window.render === 'function'`，t=0 / 2 / 3.95 三帧截图成功。
   - 像素检查（PIL）：t=0 首帧非空（安全区内采样 19,334 个非底色像素）；安全区外（0–90px 边条）非底色像素 = 0；t=0→t=2 画面差异 bbox (96,449,1824,985)，t=2→t=3.95 差异只在进度点区域——证明画面由 `render(t)` 驱动。
   - 示例 HTML 静态扫描：无 `Date.now` / `Math.random` / fetch / XMLHttpRequest / 外链 / CSS transition / animation / @keyframes；含 `window.render`、`window.__ready=true`、`SAFE`、1920×1080。
4. **“读文档能直接产出项目结构”**
   - 用 director 的 4 个 JSON 模板 + 示例 HTML 在 `/tmp/dsh-motion-projects/skill-demo` 生成完整项目（brief/plan/scenes/storyboard/scenes/hook/index.html）。
   - 用 v2 渲染管线 `renderHtmlProject(project, {frames:30})` 真实出片：`out/final.mp4`，H.264 / yuv420p / 1920×1080 / 30fps / CFR / 30 帧，`ok:true`——说明文档产出的项目结构可被 v4 复用的渲染层消费。
5. **禁止清单覆盖**
   - director §0 明确禁止：固定 Lemo demo 当成品、route、manimgx/scaffold、把模板库当 scene 库、Date.now/Math.random/网络/CSS transition、改库适配。
6. **工具清单与注册一致**
   - 校验脚本从 `lib/index.js` 提取真实注册的 6 个工具（motion_doctor / motion_library / motion_html_frames / motion_html_render / motion_review / motion_probe），逐个断言 director 工具清单包含；断言 `formula_check` 未注册、skills 中无 `formula_check(...)` 调用形态、所有提及其处均标注“未注册/可选”。

## 2026-12-05 · 交叉检查修正（plugin-pack P4 提出）

- 问题：director 把 PLAN 里 optional 的 `formula_check` 列成了 v4 工具，但 plugin-core D-010 明确本轮不注册（依赖 Python sympy），`lib/index.js` 实际只注册 6 个工具。
- 修正：director 工具列表改为“实际注册 6 个”，删掉 formula_check 表格行，加“可选能力、默认不注册、不要调用”；§7 公式步骤改成“自己代数验证（左右独立化简/代入），不调用不存在的工具”；review 的 P0 内容错行同步改。
- 复核：校验脚本新增与 `lib/index.js` 的注册清单交叉检查，60/60 checks passed；skills 中 formula_check 仅剩 3 处“未注册/可选”说明（后续增量对齐后为 67/67）。

## 2026-12-05 · 与落地实现对齐（plugin-core 确认）

plugin-core 的 `lib/index.js` + `lib/html/**` 已落地，并确认 skills provider 正常（3 个 skill 的 list+get 均可用）。按实现补齐 SKILL.md 的增量契约：

- `motion_html_render` 增加 `keepFrames?`（默认 true，保留逐帧 PNG）；
- `motion_review` 增加 `allowPartial?`：**只配短样本渲染**（如先 `render({ frames: 12 })` 看效果）；否则全片交付门会因帧数/时长不足判 FAIL。skill 明确“短样本 review 哪怕 PASS 也不是交付结论，交付必须全片 render + 全片 review”；
- `motion_probe` 增加 `sampleFps?`（空镜采样帧率，默认 4）；
- `motion_html_frames` 在 scene 契约失败时返回 `{ok:false, error:{code,message,issues:[...audit]}}`——skill 明确“照 issues 改 scene 代码，不改插件、不绕过审计”；
- 未注册 `formula_check` 已在上一轮修正，本轮复核仍只有“未注册/可选”说明。
- 实现核对：`lib/index.js` 注册 6 个工具；`allowPartial` / `keepFrames` / `sampleFps` 均在 schema 与实现中出现；校验脚本新增 7 项增量契约断言，**67/67 checks passed**。

## 遗留 / 交接

- 参数名已按 core 最终契约写死；若 core 后续改名，只需改 skill 文案（不改插件）。
- `motion_review` 的 `WARN` 语义已在 review skill 与 director 的工作流里对齐（P0=0 但有 P1）。
- plugin-pack 可跑 `npm run smoke`（smoke 断言 `skills/motion-director/SKILL.md` 存在）；package.json `files` 已含 `skills`。
