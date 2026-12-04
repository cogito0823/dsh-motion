# plugin-qa · PROGRESS

任务：task-17 · P3 Plugin QA：examples + tests
写域：`examples/**`、`test/**`、`docs/team/plugin-qa/**`

## 2026-12-05

### 开工（读取契约）

- 已读 `docs/plugin/PLAN.md`、`docs/plugin/SCHEMA.md`；确认本轮 v4 契约：
  - 项目结构 `brief.json / plan.json / storyboard.json / scenes.json / scenes/<id>/index.html`；
  - scene 页面 1920×1080、`window.__ready=true`、`window.render(t)`（scene 局部秒）；
  - 确定性：无 `Date.now` / `Math.random` / 网络；首帧非空。
- `lib/html/` 尚未出现（plugin-core 并行实现中）。按任务要求先写 examples + 测试骨架，文件出现后真实跑。
- 已给 plugin-core 发消息，确认 `lib/html/{project,render,audit,review}.js` 的导出名与签名（见 DECISIONS D-001）。

### examples/sky-blue · 15s / 30fps / 16:9 / 三幕

- 全新场景代码（非 Lemo demo 截取、无 `window.DUR`、无 route）：
  - `scenes/title` 0–4s：夜幕渐变 + 地平线日落 + 光谱刻度，标题「天空为什么是蓝的」；
  - `scenes/scatter` 4–10s：瑞利散射光路图（白光束穿过大气，短波蓝光向四面散射，红光穿透），
    公式 `I ∝ 1/λ⁴`，450nm vs 650nm ≈ 4.4×；
  - `scenes/close` 10–15s：日落收束，「所以，天空是蓝的」。
- 统一设计语法：满幅天空、纸白字、单一暖日光强调、发丝线、胶片颗粒（种子 LCG 生成，非 Math.random）、
  暗角、等宽小标签 + 衬线大标题；不对称版式，不做卡片/圆角面板。
- 每 scene 独立 HTML（内联 CSS/JS），只依赖系统字体栈，无外部资源。

### examples/matrix · 10s / 30fps / 16:9 / 三幕

- 第二条片，证明测试不是单一硬编码样例：
  - `scenes/title` 0–3s：坐标纸世界 + 标题「矩阵乘法的几何意义」；
  - `scenes/grid` 3–8s：单位网格线性变换 A=[[2,1],[1,2]]，基向量 e₁→(2,1)、e₂→(1,2)，
    网格线随 t 连续变形，平行四边形的面积放大 det(A)=3；
  - `scenes/close` 8–10s：「矩阵 = 空间的线性变换」+ det=3 / 面积 ×3。
- 与 sky-blue 视觉区分：纸灰底 + 墨黑 + 暗红强调，坐标纸/打字机语法；同样确定性、无外部资源。

### 测试

- `test/plugin-html.test.mjs`（node:test）骨架已写：
  - examples brief/plan/scenes 静态校验；
  - scene 契约静态校验（1920×1080、`__ready`、`render`、禁止项、无 `window.DUR`、无外链资源）；
  - 动态 import `lib/html/project` 校验 examples；
  - `lib/html/audit` 静态审计（若导出）；
  - Chrome 可用时 `renderFrames` 渲染 4 帧、`renderProject` 12 帧短样本 + probe CFR、`reviewProject` 写 review.json；
    Chrome 不可用则 `t.skip()` 并写明原因（不伪造通过）。
- `test/run-all.mjs`：前置检查 `lib/html` 是否存在，缺失直接 FAIL 并打印缺失清单；存在则运行 plugin-html 测试。

### lib/html 就绪 · 真实跑（2026-12-05 04:40）

- plugin-core 交付 `lib/html/{project,render,audit,review,doctor,library,errors}.js`，导出名与 D-001 一致；
  `readProject`/`validateProject` 对非法项目抛 `MotionError(.code/.issues)`，测试按异常断言（不用返回值）。
- 实测 `validateProject`：
  - `examples/sky-blue` → 3 scenes / 450 帧（120+180+150）/ planFrames 450 / duration 15 / warnings 0；
  - `examples/matrix` → 3 scenes / 300 帧（90+150+60）/ duration 10 / warnings 0。
- 实测 `auditProject`：两支片均 0 error / 0 warning。
- 目检抽帧（renderFrames 输出到 `/tmp`）：修了 4 个 P1 视觉问题：
  1. sky-blue title 光谱刻度 `700 nm` 换行 → `.tick-label/.marker-label` 加 `white-space: nowrap`；
  2. sky-blue title 中央一条无意义竖线（`.plate`）→ 删除；
  3. sky-blue close 地平线压在太阳/大标题上 → 把 horizon 放到 sun 之前（z 序），句号改为 0.4em 小红点；
  4. matrix grid kicker 折行、matrix close「一次线性变换。」被 860px 容器挤断行 → 缩短 kicker + 容器加宽到 1080px + hero nowrap。
- `node --test test/plugin-html.test.mjs` → **9 tests / 9 pass / 0 fail**（约 15–19s，含真实 Chrome 渲染）：
  - `renderFrames`：sky-blue 4 帧（title:0 / title:2.6 / scatter:0 / close:0）+ matrix 2 帧（title:0 / grid:4.2）= 6 帧；
    每帧用 node:zlib 自行解 PNG filter 验证 1920×1080、亮度 range > 20、avg > 5（首帧非空）；
    title t=0 与 t=2.6 字节不同（`render(t)` 真的在动）；
  - `renderProject({frames:12})` → 12 帧 MP4，probe `frames=12 / fps=30 / CFR=true / 1920×1080 / duration=0.4`；
  - `reviewProject({mp4, allowPartial:true})` → verdict **WARN**（短样本放行）、`ok=true`、
    `firstFrameBlank=false`、写 `<project>/review.json` + `REVIEW.md`（测试在 `mkdtemp` 副本里写，examples 不污染）。
- `node test/run-all.mjs` → PASS（先查 lib/html/examples/scene 页面齐全，再 spawn `node --test`）。
- 遗留：`npm run check` 目前只 `node --check test/run-all.mjs`，没覆盖 `test/plugin-html.test.mjs`，
  已建议 plugin-pack 在 check 里补上（package.json 不在 QA 写域）。
- P2（已报 plugin-core）：`renderProject`/`renderFrames` 的 warnings 里出现
  「plan.json 缺失 mode，按文件布局推断为 generated」。SCHEMA.md 的 plan 没有 `mode` 字段，
  按 SCHEMA 写的项目都会带这条噪声 warning；不影响 review PASS。
  **已被 plugin-core 修复**：render.js 用 `filterV2Warnings()` 只过滤这条 v2 噪声，结果新增 `mode` 字段；
  测试已加断言锁定：`renderProject(...).warnings === []` 且 `mode === 'generated'`（9/9 仍绿）。
- P2（打包风险，已报 plugin-pack）：实测 `npm pack --dry-run` 的 files allowlist 会包含
  `examples/*/out/**`（.gitignore 的 `out/` 对 files allowlist 不生效）。全片验收若留在 examples/
  会让 tarball 从 ~1MB 涨到 GB 级；当前 examples 已无 out/。另 examples/*/contact.png（316KB×2）会进包，
  是否作为 preview 保留由 packaging 决定。

### 全片人工验收（P3 正式门，2026-12-05 04:44）

在 `/tmp/qa-full` 的 examples 副本上跑完整 `renderProject` + 全片 `reviewProject`（keepFrames:false，不写仓库）：

sky-blue（15s / 450 帧）：
- render：ok，frames=450 / plannedFrames=450，CFR 30fps，1920×1080，duration=15.000s，
  mp4 4,348,252 B，耗时 237.7s；
- review：verdict=**PASS**，partial=false，blankCount=0（采样 60 @4fps），firstFrameBlank=false，
  checks 全 PASS（project.contract / scene.audit / video.cfr / video.frames / video.duration /
  video.resolution / video.codec / blank.frames / blank.first），issues=[]。

matrix（10s / 300 帧）：
- render：ok，frames=300 / plannedFrames=300，CFR 30fps，1920×1080，duration=10.000s，
  mp4 3,872,837 B，耗时 128.6s；
- review：verdict=**PASS**，partial=false，blankCount=0（采样 40 @4fps），firstFrameBlank=false，issues=[]。

独立交叉验证：用本机 dsh-motion 的 `motion_probe` 直接扫两支成片：
- sky-blue：cfr=true / vfr=false / durationSec=15 / fps=30 / frames=450 / frameDelta=0 / blankCount=0（450 帧全扫）；
- matrix：cfr=true / vfr=false / durationSec=10 / fps=30 / frames=300 / frameDelta=0 / blankCount=0（300 帧全扫）。
- 另用 ffmpeg 从成片抽 6 帧拼 contact sheet 目检：三幕衔接、标题/公式/结语、网格变形与平行四边形均正常，
  无压字/出画；scene 拼接点无黑帧。

结论：examples 两支片满足 PLAN §6 P3 验收（全新 scene、非 Lemo demo、首帧非空、CFR、review PASS）。

### 收工（2026-12-05）

- 交付文件：
  - `examples/sky-blue/{brief,plan,scenes,storyboard}.json` + `scenes/{title,scatter,close}/index.html`
  - `examples/matrix/{brief,plan,scenes,storyboard}.json` + `scenes/{title,grid,close}/index.html`
  - `test/plugin-html.test.mjs`（9 个 node:test，含真实 Chrome 渲染）
  - `test/run-all.mjs`（交付物前置检查 + node --test；缺 lib/html 明确 exit 1）
  - `docs/team/plugin-qa/{PROGRESS,DECISIONS}.md`
- 最终验证命令与结果：
  - `node test/run-all.mjs` → PASS（9/9，约 16–20s）
  - `node --test test/plugin-html.test.mjs` → 9 pass / 0 fail / 0 skip（本机 Chrome 可用）
  - 全片验收（/tmp 副本）：sky-blue 450 帧 15.000s PASS；matrix 300 帧 10.000s PASS；blank=0
  - `motion_probe` 独立交叉验证：两支片 cfr=true / frameDelta=0 / blankCount=0
- 未改动：lib/**、skills/**、package.json、README、v2/**、v3/**（均不在 QA 写域）。
- 已知非阻塞项：`npm pack` 的 files allowlist 会包含 `examples/*/out/**`（已提醒 plugin-pack 加 .npmignore）；
  core 的 "missing mode" 噪声 warning 已由 plugin-core 修复并被测试锁定。
