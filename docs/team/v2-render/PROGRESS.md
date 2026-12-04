# V2-C · Render + Review + CLI · PROGRESS

Owner: `v2-render` · task-13 · 写域 `v2/src/render/**`、`v2/src/review.mjs`、`v2/bin/video.mjs`、`v2/test/render.test.mjs`、`v2/test/cli.test.mjs`、`docs/team/v2-render/**`

## 2026-12-05 · 开工：契约确认

已完整读 `docs/v2/00-overall.md`、`docs/v2/01-modules.md`、`docs/v2/02-schema.md`（唯一设计契约）。

确认要点（C 只消费，不改）：

- RenderPlan：`{schema,id,mode,duration,fps,aspect,scenes[],styleId|templateId}`；`scenes[].start` 连续，
  `sum(duration) === duration ±1 帧`；`role ∈ title|formula|statement|close`；fps/aspect 来自 plan。
- `renderHtmlProject(projectDir, {outDir, fps, width, height}) -> {framesDir, mp4}`。
- `encodeFrames(framesDir, outMp4, {fps, crf=18}) -> {ok, bytes}`；`concatClips(clips, outMp4)`。
- `probeMp4(file) -> {duration, fps, frames, cfr, vfr}`；`detectBlank(file) -> {blankCount, blankFrames}`。
- `reviewFilm({mp4, plan, projectDir}) -> {ok, checks, warnings, reportPath}`；不做审美分。
- CLI 子命令：`library search`、`plan`、`build`、`render`、`review`；`--json`；`--help` 必须工作。
- 依赖 A/B 模块：`v2/src/{schema,library,retrieve,plan,compile}.mjs`（A/B 并行实现；C 按文档接口动态 import，
  缺失时给明确错误、不复制/改其代码）。

### 契约歧义与 Lead 裁决

C 开工时记录 7 个未定义点，Lead 全部批准为 v2 契约（详见 DECISIONS D3–D9）：

1. scene 的 `window.render(t)` 用**场景局部时间** `t∈[0,scene.duration)`；start 只用于 scenes.json/assembly。
   B（v2-compiler）确认：不写 `window.__t0`，scene 页内嵌 duration，`window.render(t)` 同步。
2. `--frames N` = 整片总帧预算（按 scene 顺序取前 N 帧，短样本允许不完整 scene）。
3. aspect 映射 `16:9→1920x1080`、`9:16→1080x1920`、`1:1→1080x1080`；`--width/--height` 覆盖。
4. review 写 `projectDir/review.json` + `REVIEW.md`；`ok=false` exit 1。
5. 输出布局 `projectDir/out/frames/<sceneId>/frame-*.png`、`projectDir/out/scene-<id>.mp4`、`projectDir/out/final.mp4`。
6. template/generated 判定：plan.json.mode 优先；否则 scenes.json/文件布局推断；都不行给明确错误。
7. CLI 参数形态（严格模式、exit 0/1/2）见 DECISIONS D9。

### B 的 compile 产物契约（v2-compiler 确认，已实测一致）

- `project/plan.json` 必有；`project/scenes.json` 恒含 `{id,role,source,start,duration}`，`source` 相对 projectDir；
- generated：`scenes/<id>/index.html`，无 project/index.html；template：单条 `source:"index.html"` 且 project/index.html 存在。

## 2026-12-05 · 实现完成

| 文件 | 内容 |
|---|---|
| `v2/src/render/browser.mjs` | Chrome 查找（MOTION_CHROME → Playwright headless shell 缓存 → macOS/Linux/Win 常见路径 → PATH）；自写 CDP（Node 全局 WebSocket）：`CdpConnection` send/on/once、`openBrowser`（--remote-debugging-port=0、Page/Runtime/Emulation、navigate、`window.__ready` 等待含 thenable+fonts、`window.render(t)` + 双 rAF、`Page.captureScreenshot` PNG、清理 profile/进程）；失败给「设置 MOTION_CHROME / 已尝试列表 / Chrome stderr 末尾」。不 import 旧 `scripts/lib/browser.mjs`。 |
| `v2/src/render/assemble.mjs` | `encodeFrames`（libx264 CRF18 yuv420p `-g 2fps` faststart，帧数校验）；`concatClips`（concat demuxer `-c copy`，失败自动 reencode 兜底）；`runProcess`/`countFrameFiles`/`concatLine` 小工具。 |
| `v2/src/render/probe.mjs` | `probeMp4`（ffprobe：duration/fps/r/avg/frames(nb_frames→count_packets→derive)/cfr/vfr/width/height/codec/pixFmt）；`detectBlank`（4fps 采样 + `signalstats` YMIN/YMAX/YAVG，range≤10 判空镜，返回 blankCount/blankTimes/blankFrames/firstFrameBlank/thresholds）；纯函数 `parseSignalStats`/`isBlankSample`。 |
| `v2/src/render/html.mjs` | 静态服务（127.0.0.1 随机端口、mime、no-store、目录→index.html、路径穿越 403）；`readProjectFiles`；`planRenderJobs`（mode 判定、source 解析、累计取整分帧、`--frames` 预算、fps/size 校验、警告）；`renderHtmlProject`（逐 scene goto + 逐帧 render/截图 → 逐 scene 编码 → concat → probe；`out/frames`/`out/scene-*.mp4`/`out/final.mp4`；finally 必关 Chrome/server）。 |
| `v2/src/review.mjs` | `reviewFilm`：mp4 存在/probe/codec/cfr/duration/fps/frames/分辨率/blankCount/首帧非空/plan.scenes/plan.duration.sum/scene.start/项目 scenes.json 数量与文件；写 `review.json`+`REVIEW.md`（检查表/探针/空镜/警告，标明不打审美分）；FAIL 不抛异常而是 ok=false。 |
| `v2/bin/video.mjs` | 5 命令 + `--help/--version/--json`；严格参数（未知参数/短参数/缺值/缺位置参数/多余位置参数 → exit 2）；运行失败 exit 1；动态 import A/B 模块并给「依赖模块尚未就绪」错误；human 输出中文摘要，render 进度写 stderr，`--json` stdout 只有 JSON。 |
| `v2/test/render.test.mjs` | 15 项 node:test：Chrome 候选/显式路径/chromeArgs/CdpConnection 假 WS（resolve、error、timeout、close、event）/chromeLookupHint/静态服务+mime+穿越/planRenderJobs（分帧、预算、9:16、template、非法参数）/readProjectFiles/probe+blank（ffmpeg 生成内容与纯黑视频）/parseSignalStats/review FAIL 与缺失成片/真实 Chrome 渲染（10 帧短样本 + 全片 + review PASS + 缺 scene 页错误 + template 模式）。Chrome/ffmpeg 缺失时**明确 skip 并给出原因**，不伪造通过。 |
| `v2/test/cli.test.mjs` | 7 项：--help/no args/-h/--version；子命令 --help；未知命令 2；严格参数 6 类 exit 2；运行错误 exit 1；Chrome 下 `render --frames --json` 集成；ffmpeg 下 `review --json` 集成（报告文件/planId）。 |

## 2026-12-05 · 验收证据

环境：Node v26.8.2、ffmpeg 9.0.2、Chrome headless shell（Playwright 缓存，自动找到）、macOS arm64。

- `node v2/bin/video.mjs --help` → exit 0；`plan/render/review --help` exit 0；未知命令/参数 exit 2。
- `node v2/bin/video.mjs library search "欧拉公式 高中"` → 2 styles + 1 template（调用 A）。
- `node v2/bin/video.mjs plan v2/fixtures/brief-generated-swiss.json` → plan-euler-generated-swiss / generated / 15s / 30fps / 4 scenes（hook/formula/statement/close，start 0/4/10/13）。
- `node v2/bin/video.mjs plan v2/fixtures/brief-template-kinetic.json` → plan-euler-template-kinetic / template / 10s / 1 scene。
- `node v2/bin/video.mjs build v2/fixtures/brief-generated-swiss.json --project /tmp/v2-projects/euler-generated` → plan.json + scenes.json + 4 个 scene 页（调用 B）。
- `node v2/bin/video.mjs render /tmp/v2-projects/euler-generated --frames 10` → 3.2s 出 `out/final.mp4`：
  10 帧 / 1920x1080 / 30fps / h264 yuv420p / duration 0.333333 / `out/frames/hook/frame-000001..10.png`；
  帧目检：editorial-swiss 版式正常（kicker/标题/lead/页码），非空。
- 全片渲染（generated 15s/450 帧 + template 10s/300 帧）与 review 见下方「全片验收」。

### 测试结果

```text
node --test v2/test/render.test.mjs   # 15/15 pass（含真实 Chrome + ffmpeg），5.4s
node --test v2/test/cli.test.mjs      # 7/7 pass（含 Chrome render、ffmpeg review），5.4s
```

### 全片验收（真实 B 项目，B 的 aligned 项目 + C build 的项目）

| 项目 | 命令 | 结果 |
|---|---|---|
| generated 16:9（B `/tmp/v2-aligned-gen`，15s@30fps，4 scenes） | `render` 12 帧短样本 | mode=generated / 12/450 帧 / 1920x1080 / 30fps / CFR / warnings [] |
| generated 16:9（C build 自 `brief-generated-swiss.json`） | `render` 全片 | **450 帧 / 15.000s / 1920x1080 / 30fps / CFR / 4 clips(120/180/90/60) / 38.1s / 964KB**；`out/frames` 450 张 + `out/scene-*.mp4` + `out/final.mp4` |
| 同上 | `review` | **PASS**：14/14 checks 通过（duration 15 / fps 30 / frames 450 / CFR / size / blank 0 / 首帧非空 / plan scenes / scenes.json 文件齐全），warnings 0 |
| template 16:9（C build 自 `brief-template-kinetic.json`） | `render` 全片 | **300 帧 / 10.000s / 1920x1080 / 30fps / CFR / 1 clip / 23.0s / 365KB** |
| 同上 | `review` | **PASS**：13/13 checks（template project.entry=index.html） |
| generated 9:16 @24fps（B `/tmp/v2-aligned-auto`，12s@24fps，auto 回退） | `render` 12 帧短样本 | mode=generated / 1080x1920 / 24fps / 12/288 帧 / CFR / warnings [] |
| 同上 | `render` 全片 + `review` | **288 帧 / 12.000s / 1080x1920 / 24fps / CFR / 4 clips(77/115/58/38)**；review **PASS**（无 fail，blankCount 0） |
| template aligned（B `/tmp/v2-aligned-tpl`，10s@30fps） | `render` 12 帧短样本 | mode=template / 12/300 帧 / 1920x1080 / 30fps / CFR |

帧目检：generated hook/formula 帧（1920x1080 editorial-swiss 版式、公式 `e^{iπ}+1=0` 与圆环）非空且正确；
9:16 auto 帧（1080x1920 竖屏版式）正确；均无空镜（blankCount 0 / 首帧非空）。

### 统一验收（D 的 run-all）

```text
node v2/test/run-all.mjs
  [PASS] A/B/C 单测 112/112（含 C 的 render 15 + cli 7，全部真实 Chrome/ffmpeg，无 skip）
  [PASS] D acceptance 19/19（含 CLI render --frames 12、probe CFR、review 写 review.json/REVIEW.md）
  结果：全绿
```

### 硬化

- `browser.capture` 写帧前 `mkdirSync(dirname, {recursive:true})`：防止并发/外部清理帧目录时写盘 ENOENT。
- 已知限制（DECISIONS D10）：同一 projectDir 的 `outDir` 不支持两个 render 进程并发（都会清理 `out/frames`）；
  单进程串行是契约用法。

### 2026-12-05 · B 重编译后复验（中文行宽修复轮）

B 于 03:48:55 用修复代码重编译 aligned 项目（statement 正文 em 限宽、plan 文案 clamp），C 在**当前磁盘项目**上重跑全片：

| 项目 | 结果 |
|---|---|
| `/tmp/v2-aligned-gen`（重编译后） | 450 帧 / 15.000s / 1920x1080 / 30fps / CFR=true / clips 120/180/90/60 / warnings []；review **PASS**（14/14） |
| `/tmp/v2-aligned-auto`（重编译后） | 288 帧 / 12.000s / 1080x1920 / 24fps / CFR=true / clips 77/115/58/38 / warnings []；review **PASS**（无 fail） |
| `/tmp/v2-aligned-tpl`（重编译后） | 12 帧样本 / 1920x1080 / 30fps / CFR=true（B 侧已全片 300f） |

目检：statement 场景 16:9 正文右边界约 1420/1920（安全区内）、9:16 竖屏正文在 1080 宽安全区内，均无越出画面；
statement reveal 帧间有变化、后段静态 hold 属正常；`window.__ready` 布尔、`window.render(t)` 同步、页面自包含，
无需 `window.__t0`。未发现页面契约问题。
