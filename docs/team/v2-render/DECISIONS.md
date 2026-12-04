# V2-C · Render + Review + CLI · DECISIONS

格式：问题 / 选项 / 选择 / 理由 / 影响。

## D1 · 不改 schema，按文档接口消费 A/B

- **问题**：A/B 模块与 C 并行开发，C 需要 import 其导出。
- **选项**：a) 复制需要的逻辑；b) 按 docs 接口动态 import，缺失时明确报错。
- **选择**：b。`v2/src/{schema,library,retrieve,plan,compile}.mjs` 一律动态 `import()`，失败给出
  「依赖模块缺失：v2/src/plan.mjs（V2-B 未完成）」类错误。
- **理由**：并行开发下不产生第二份 schema/规划逻辑，schema 冻结；避免 C 写域越界。
- **影响**：CLI 在 A/B 未就绪时仍能 `--help`；`library search/plan/build` 在 A/B 落地后自动可用。

## D2 · 自写 CDP 客户端，不依赖旧 `scripts/lib/browser.mjs`

- **问题**：任务要求自写 CDP、禁止 import 旧 browser/旧 compose/check。
- **选项**：a) import 旧实现；b) 重写；c) 用 puppeteer/playwright 依赖。
- **选择**：b。用 Node 26 全局 `WebSocket` + `fetch` 直连 `--remote-debugging-port=0` 的 DevTools
  ws，自己实现 `send/on/once` 与 `Page.enable`、`Runtime.evaluate`、`Page.navigate`、
  `Page.captureScreenshot`、`Emulation.setDeviceMetricsOverride`。
- **理由**：零新依赖、可确定性截图；旧实现只作参考（Chrome flags/等待 ready 的经验）。
- **影响**：`v2/src/render/browser.mjs` 完全独立；Chrome 查找支持 `MOTION_CHROME`、macOS 常见路径、
  Playwright headless shell（只读缓存目录，不 import playwright）。

## D3 · generated 场景按局部时间渲染

- **问题**：`window.render(t)` 的 t 是场景局部时间还是全片时间，文档未明说。
- **选项**：a) 局部 `t∈[0,scene.duration)`；b) 全局 `t∈[scene.start, scene.start+duration)`。
- **选择**：a 为默认。scene 页由 `SceneCompiler` 按 role/content/style/duration 生成，页面自身不知道全片；
  逐 scene 编码后 concat 与局部时间自洽。若 B 的 page 暴露 `window.__t0`（数字）则用作偏移兼容全局时间。
- **理由**：符合「一个 scene 一个工程」与逐 scene 编码；两套时间基都能通过 `__t0` 兼容。
- **影响**：已通知 `v2-compiler`；B 的 scene 页最好把 duration 写成页内常量、t=0 即场景首帧。

## D4 · `--frames N` = 整片总帧预算

- **问题**：短样本参数语义未定义。
- **选项**：a) 每个 scene N 帧；b) 全片前 N 帧；c) 每秒采样 N 帧。
- **选择**：b。按 plan 的 scene 顺序，渲染前 N 帧后停止，把已渲染部分编码并 concat 成短 mp4。
- **理由**：测试只需毫秒级快速出片；「总帧预算」最可预测（N 帧 → N/fps 秒），也方便验收 10 帧。
- **影响**：帧时间戳仍严格 `i/fps`；短样本不是全片节选而是片头；正式渲染不带 `--frames`。

## D5 · 输出布局与帧命名

- **选择**：默认 `projectDir/out/frames/<sceneId>/frame-000001.png`（1 基、6 位补零）、
  `projectDir/out/scene-<sceneId>.mp4`、`projectDir/out/final.mp4`；`--out`/`outDir` 覆盖根。
- **理由**：任务要求 out/frames、out/scene-*.mp4、out/final.mp4；scene 名做文件后缀便于排查。
- **影响**：渲染前清理本次帧目录，避免旧帧混入；不改其它目录。

## D6 · 编码参数

- **选择**：libx264、`-crf 18`、`-pix_fmt yuv420p`、`-movflags +faststart`、`-r <fps>`、`-g <fps*2>`；
  concat 用 concat demuxer `-c copy`（同源编码参数一致），copy 后校验失败则自动 re-encode 兜底。
- **理由**：文档冻结 CRF18/yuv420p/faststart；逐 scene 同参编码可无损（-c copy）拼接。
- **影响**：输出 CFR；probe 会核对 frames = round(duration*fps) 与 cfr。

## D7 · blank 检测用帧亮度（signalstats），不用黑场过滤

- **问题**：blank 需覆盖黑底空镜与白/纸底空镜；blackdetect 只查黑。
- **选择**：ffprobe 取下尺寸后，用 ffmpeg `fps=4,signalstats,metadata=print` 采样，解析每帧
  `YMIN/YMAX/YAVG`；`YMAX-YMIN <= 10` 或（`YAVG<3` / `YAVG>252` 且范围 `<=24`）视为 blank。
  `detectBlank` 返回 `{blankCount, blankFrames, sampledFrames}`；review 的「首帧非空」取 t=0 采样帧。
- **理由**：纯 ffmpeg、无需额外依赖；对纸灰/深墨风格都能识别「无内容」帧。
- **影响**：sample 频率固定 4fps（最多几千帧解析，很快）；非审美判断，只报空镜。

## D8 · review 只测「可测量项」，不打审美分

- **检查项**：probe 存在/时长/帧率/帧数/CFR；blankCount=0；首帧非空；plan 存在且 `sum(duration)≈plan.duration`；
  scene 数与文件存在（generated 时核对 `project/scenes.json` 与目录）。
- **输出**：`review.json`（机器）+ `REVIEW.md`（人读，含 checks 表、blank、限制说明）+ `reportPath`。
- **理由**：00-overall §5「先测量再判断，不打审美分」。

## D9 · CLI 参数形态（严格模式）

```text
node v2/bin/video.mjs --help | -h
node v2/bin/video.mjs library search <query...> [--limit N] [--root DIR] [--json]
node v2/bin/video.mjs plan <brief.json> [--mode auto|template|generated] [--out FILE] [--json]
node v2/bin/video.mjs build <brief.json> --project DIR [--force] [--json]
node v2/bin/video.mjs render <projectDir> [--out DIR] [--fps N] [--width N] [--height N] [--frames N] [--chrome PATH] [--json]
node v2/bin/video.mjs review <projectDir> [--mp4 FILE] [--out DIR] [--json]
```

- 未知参数/缺必填 → stderr 用法 + exit 2；运行失败 → exit 1（--json 时 stdout 只输出 JSON，错误仍是 stderr 文本）。
- `--json` 输出稳定机器结构（`ok` + 模块结果）；人类模式输出摘要。
- `review` 的 `ok=false` 但报告已写 → exit 1，便于 CI。
- 不发明 `--route`/`routes/` 概念（D 验收会 grep 旧架构引用）。

## D10 · 同一 projectDir/outDir 的 render 不并发

- **问题**：`renderHtmlProject` 开始时会清理 `out/frames` 与旧 `out/scene-*.mp4`/`final.mp4`，两个进程对同一
  项目并发渲染时会互相删帧目录（实测外部并发全片渲染时出现写帧 ENOENT）。
- **选择**：契约用法为同一项目同一时刻只跑一个 render；`browser.capture` 写帧前 `mkdirSync(dirname)` 只做
  幂等兜底，不做跨进程锁。
- **理由**：加文件锁/临时目录会复杂化「out/frames 固定路径」的验收契约；并行渲染同一工程不是 v2 需求。
- **影响**：CI/验收脚本串行跑 render；不同项目可并行（不同 outDir）。

## D11 · review 对 `--frames` 短样本如实 FAIL

- **问题**：短样本只渲染前 N 帧，时长/帧数必然小于 plan.duration，review 的 duration/frames 检查会失败。
- **选择**：不把 FAIL 洗成 PASS、不特判 `--frames`；review 仍然写 report（`ok=false`，exit 1），由调用方判断。
  D 的 acceptance 已按此处理（允许 exit 0/1，只断言报告存在 + 退出码与 ok 一致）。
- **理由**：review 的职责是测量成片与 plan 的一致性；短样本本来就不是合规成片，掩盖差异会破坏报告可信度。
- **影响**：完整成片验收应不带 `--frames`；短样本只用来验证渲染管线（probe/CFR/尺寸/编码）。

## D12 · 不修改 package.json / v2 其它模块

- C 的 npm scripts 集成（`v2/test/run-all.mjs` 已由 D 提供）与旧目录清理由 Lead 统一处理；
  C 只交付自己写域内的文件，未改 schema/library/retrieve/plan/compile/fixtures/旧目录。
