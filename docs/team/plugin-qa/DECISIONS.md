# plugin-qa · DECISIONS

## D-001 lib/html 导出名以任务契约为准，并做窄适配

- 背景：`lib/html/` 由 plugin-core 并行实现，PLAN.md 只冻结了工具行为，没有冻结 JS 导出名。
- 选择：测试以任务书里点名的契约为准：
  - `lib/html/project`：至少一个“解析+校验项目”的入口；优先 `readProject`，
    兼容 `validateProject` / `loadProject` / `projectSummary`（任一存在即可，并且必须真实校验）；
  - `lib/html/render`：`renderFrames(project,{times})`、`renderProject(project,{frames,...})`、`isChromeAvailable()`；
  - `lib/html/audit`：`auditProject` 或 `auditScene`；
  - `lib/html/review`：`reviewProject(project)`，写 `review.json`（+ REVIEW.md）。
- 理由：不能因为导出名小差异让验收测试假失败；同时不允许静默跳过——找不到入口直接 FAIL 并列出尝试过的名字。
- 已给 plugin-core 发消息对齐；若对方最终用别的名字，以对方为准更新测试适配层，但 `renderFrames`/`renderProject`
  是 PLAN.md 工具契约的一部分，必须存在。

## D-002 examples 只用系统字体，不打包字体文件

- 选择：字体栈 `Songti SC / STSong / Noto Serif CJK SC`（标题）+ `PingFang SC / Hiragino Sans GB`
  （正文）+ `SF Mono / Menlo`（标签）。
- 理由：SCHEMA 要求“字体/图片本地化”；系统字体满足“无网络”，体积为 0，跨机器有合理 fallback。
- 影响：测试断言 scene HTML 不含 `@font-face` 外链、不含 `http(s)://` 资源引用。

## D-003 颗粒/噪点用种子 LCG 生成，不用 Math.random

- 选择：每 scene 初始化时用 `seed = seed * 1664525 + 1013904223`（LCG）在离屏 canvas 上生成静态颗粒，
  再以 CSS 铺满、低透明度叠加。
- 理由：视觉上要有胶片感（避免平涂 PPT 味），同时必须确定性；LCG 每次运行序列固定。
- 影响：scene HTML 中出现自定义伪随机函数是审计允许的（审计禁的是 `Math.random` / `Date.now`）。

## D-004 不做 route/template 抽象

- 选择：三个 scene 各自一个自包含 HTML，内联 CSS/JS，不共享外部 css/js 文件。
- 理由：PLAN 的 scene 契约就是“每 scene 一个 HTML 页面”；共享文件是 plugin-core renderer 的静态服务能力，
  不是验收必需；自包含页面最不容易在复制项目时坏掉。
- 影响：重复的 grain/vignette 辅助代码出现在每个 scene，属于可接受的样例冗余。

## D-005 测试分层：静态断言永远跑，渲染断言按 Chrome 可用性 skip

- 选择：
  - 静态层（不依赖 Chrome）：brief/plan/scenes/schema、scene HTML 契约、非 Lemo demo、examples 目录可读；
  - 动态层：`lib/html/project` 校验；`lib/html/audit` 静态审计；
  - Chrome 层：`renderFrames` 4 帧、`renderProject` 12 帧、probe CFR、`reviewProject` 写 review.json。
- Chrome 不可用时用 `t.skip()` 写明“未安装 Chrome / MOTION_CHROME 未设置”，绝不伪造 pass。
- `test/run-all.mjs` 对缺 `lib/html` 明确 exit 1（P1 未交付时 QA 不能绿）。

## D-006 渲染产生的产物不提交进 examples

- 选择：`renderFrames` 输出到系统临时目录；`renderProject` 输出到临时目录（或 examples/<slug>/out，但
  `.gitignore` 只保留源码）；review.json/REVIEW.md 写临时项目副本，避免污染提交的 examples。
- 理由：examples 是“可被 agent 写成成品”的样例项目，仓库里保留 mp4/帧会膨胀且有“伪造验收”嫌疑；
  真实渲染证据记录在 PROGRESS（命令 + 结果数值）。
- 影响：测试对 examples 只读源码；如需落盘，先复制到 `mkdtemp`。

## D-007 内容断言按“该 scene 应出现的内容”写，不要求全片关键词出现在每一幕

- 问题：初版测试要求每个 sky-blue scene 都含「瑞利散射」，但 title 幕只有「RAYLEIGH SCATTERING + 天空/蓝」，
  plugin-pack 跑 npm test 时该断言 fail；这是测试比内容严，不是 scene 缺内容。
- 选择：per-scene 断言改为 `/天空|蓝/`（sky-blue）与 `/矩阵|线性变换/`（matrix）；
  全片级 mustInclude（瑞利散射/线性变换）在 brief 契约与 storyboard 里断言。
- 理由：scene 的职责是画面与文案分工，不是关键词覆盖；强求每幕同词会逼出“为测试写文案”的假内容。
- 影响：test/plugin-html.test.mjs 的 scene 契约测试 9/9 绿。

## D-008 测试里自己解 PNG filter，验证“首帧非空”而不是只看文件大小

- 问题：只断言 PNG 存在/字节数 > 20KB 无法证明不是纯色空图；引入 sharp/pngjs 又增加依赖。
- 选择：用 `node:zlib` inflate IDAT + 手写 PNG 5 种 filter 还原 8-bit RGB/RGBA 非隔行图，
  每 8 px 抽样算 luma，断言 `range > 20 && avg > 5`；并断言同一 scene 两个时间点字节不同。
- 理由：Chrome `Page.captureScreenshot` 输出固定为 8-bit 非隔行 PNG（colorType 2/6），解码路径稳定；
  纯 Node、无网络、无新依赖，且是真像素证据。
- 影响：渲染测试多 ~1s 解码开销；Chrome 不可用时整组渲染测试 skip 并打印原因。

## D-009 review 只在 examples 的临时副本上跑

- 问题：`reviewProject` 按设计写 `<project>/review.json` + `REVIEW.md`，直接在 `examples/**` 上跑会污染提交目录。
- 选择：渲染/评审测试先 `cp examples/<slug> → mkdtemp`，`renderFrames` 输出与 12 帧 MP4 也落 `mkdtemp`；
  并在测试末尾断言 `examples/{sky-blue,matrix}/review.json` 不存在。
- 理由：examples 是“源码样例”，不应含运行产物；真实渲染证据写入本目录 PROGRESS（命令 + 数值）。
- 影响：测试结束自动清理临时目录；全片验收（450 帧 / 300 帧）单独手动跑在 `/tmp/qa-full`，不写仓库。

## D-010 全片验收与快速测试分离

- 选择：`npm test`（test/run-all.mjs → node --test）只跑 6 帧抽帧 + 12 帧短样本 + 局部 review，控制在 ~20s；
  全片 450 帧 / 300 帧 + 全片 review 作为人工验收步骤单独跑，结果记录在 PROGRESS。
- 理由：CI/打包要求快且稳定；全片渲染 ~1.5–2 min/支，且依赖 Chrome/ffmpeg 长时间占用，不适合默认测试。
- 影响：PLAN P3 的“CFR / 首帧非空 / review PASS”由全片人工验收补齐，短样本测试证明同一管线可跑。
