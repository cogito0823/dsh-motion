# dsh-motion

[English](https://github.com/cogito0823/dsh-motion/blob/main/README.md) | **简体中文**

> **翻译说明：** 本页是英文 [README.md](https://github.com/cogito0823/dsh-motion/blob/main/README.md) 的简体中文翻译，英文版为权威版本。中文页会随英文页更新，但可能略有滞后；两者不一致时以英文版和代码为准。文档全文的语言约定见 [docs/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.md)。

![dsh-motion — 尖括号包住播放三角](https://raw.githubusercontent.com/cogito0823/dsh-motion/main/assets/brand/logo-banner.png)

[![npm](https://img.shields.io/npm/v/dsh-motion.svg)](https://www.npmjs.com/package/dsh-motion)
[![CI](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml/badge.svg)](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml)
[![coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cogito0823/dsh-motion/badges/coverage.json)](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/cogito0823/dsh-motion/blob/main/LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://github.com/cogito0823/dsh-motion/blob/main/package.json)

**这个插件让你用 DeepSeek Harness 制作动画短片。** 你描述想要的视频，Agent 把动画写成代码；`dsh-motion` 负责生成预览图、把代码变成 MP4、按需加入旁白和音乐，并检查成片。

![15 秒科普片的九帧：深蓝色标题卡、瑞利散射示意图与结尾标题卡](https://raw.githubusercontent.com/cogito0823/dsh-motion/main/docs/assets/preview.webp)

*预览帧来自 `sky-blue` 示例项目：一支 15 秒的「为什么天空是蓝的」科普片，1920×1080 / 30 fps。*

没有文生视频模型，没有模板库，也不播放预置 demo。内容就是 Agent 按需求写的代码，插件负责把它渲染成可复现、可验收的视频。

## 目录

- [从这里开始](#从这里开始) — 它是什么、安装、快速开始、限制、常见问题。
- [示例](#示例) — 一个完整项目与渲染好的演示。
- [文档](#文档) — 中英文指南、兼容性、版本与发布。
- [技术参考](#技术参考) — 工具、需求确认、场景契约、渲染、声音、配置、CLI、开发。
- [项目](#项目) — 贡献、安全、治理、路线图与发布。
- [许可](#许可)

## 从这里开始

### 它是什么

`dsh-motion` 是一个用 DeepSeek Harness 制作动画短片的插件：

1. 你描述想要什么样的视频。
2. Agent 把动画写成代码。
3. 插件生成预览图、把代码变成 MP4、按需加入声音，并给出验收结果。

内容由模型创作；插件负责需要一致、可验证的部分：需求确认、画面检查、渲染、音频和验收。

- **先确认需求，再开始制作。** 观众、风格、旁白、需要时问字幕、音乐、时长、画幅、帧率，这些问题必须先交给你确认。需求确认通过后才能抽帧；整条审批流程通过后才能渲染。
- **帧可复现。** 每个场景的每一帧都由时间唯一决定：不用时钟、不用随机、不联网。同一台机器、同一浏览器上，同一时间点得到同一帧，所以预览能代表最终画面。渲染器用两层机制保证“只在本机”的场景模型：静态契约审计在渲染前拒绝禁用 API；浏览器会话会拦截场景网络请求，只有项目自己的回环服务器和本地资源能加载。
- **本地渲染。** Chrome 逐帧截图，交给 FFmpeg 编码；npm 包没有运行时依赖，也不把场景数据发到托管渲染服务。
- **声音按需后加。** 画面先静音渲染；只有需要旁白、音乐或音效时，才混成最终音轨。
- **验收看证据。** `motion_review` 检查时长、帧数、分辨率、空镜（近似纯色的无效帧）、场景契约和音轨，给出 `PASS` / `WARN` / `FAIL`；不评审美分。

**它不是什么：** 不是文生视频模型，不是模板库，不是视频剪辑器，也不是托管渲染服务。Lemo 风格只作只读的语法参考：本包只携带 Lemo 风格元数据，从不携带 Lemo 的 demo 成片或素材。Lemo 的逐文件许可与署名要求见 [NOTICE.md](https://github.com/cogito0823/dsh-motion/blob/main/NOTICE.md)。

### 环境要求

| 组件 | 用途 | 说明 |
|---|---|---|
| Node.js ≥ 22 | 全部能力 | `engines` 已声明。 |
| DeepSeek Harness | 宿主 | 以 bundle 安装；插件通过 `lib/index.js` 注册工具。 |
| Chrome / Chromium | 预览与渲染 | 会自动查找 Google Chrome、Chromium、Edge、Brave 与 Playwright headless shell；可用 `MOTION_CHROME` 覆盖。 |
| FFmpeg + FFprobe | 编码、探测、音频合并 | 需在 `PATH`，或设置 `MOTION_FFMPEG` / `MOTION_FFPROBE`。 |
| Python 3 + numpy | 仅音频混音 | 可选。没有 numpy 时，画面渲染与评审照常工作。 |
| edge-tts | `edge` 旁白 | 可选；需要 Python 与 `edge-tts`。macOS 可改用 `say` 离线合成。 |
| 中文字体 | 中文场景 | `motion_doctor` 会列出已安装的中文字体，缺失时给出 warning。 |

第一个项目开工前先跑 `motion_doctor`。它会检查 Node、FFmpeg、FFprobe、Chrome、中文字体、Lemo 索引和渲染模块。`ready` 里某项为 false 表示环境需要处理；缺中文字体只是 warning，不会阻塞画面管线。

### 安装

```bash
# 按你使用的 DSH profile 选择：web 或 desktop
dsh plugin --profile web add dsh-motion
```

也可以在 **插件 → 发现**（社区索引）或插件管理器中安装。未启用时先启用 `dsh-motion`，然后新开一个会话并运行 `motion_doctor`。如果安装前已有会话打开，建议新开会话让工具列表刷新。

本包也收录在社区索引：[awesome-dsh-plugin.com](https://awesome-dsh-plugin.com/p/cogito0823/dsh-motion/)。

### 快速开始

1. 直接用自然语言对 Agent 说：

   ```text
   用 dsh-motion 做一支 30 秒、16:9 的科普片，讲为什么天空是蓝的。
   中文旁白，不要字幕，配一段舒缓的背景音乐。
   ```

2. 回答需求问题。所有适用问题都必须由 Agent 交给你确认，不能替用户默认。

3. Agent 会写项目、抽帧自检、修掉问题、渲染画面；如果选了旁白或配乐，再加上声音；最后做一次成片验收。

4. 产物落在项目目录：

   ```text
   dsh-motion-projects/<slug>/out/final.mp4             # 静音画面
   dsh-motion-projects/<slug>/out/final-narrated.mp4    # 带音轨成片（要求声音时）
   dsh-motion-projects/<slug>/REVIEW.md                 # 验收记录与结论
   dsh-motion-projects/<slug>/review.json               # 机器可读报告
   ```

项目默认位于 `<会话工作目录>/dsh-motion-projects/<slug>/`。想放到别处，先切换会话工作目录；接受项目参数的工具也支持绝对路径。

## 示例

[`examples/sky-blue/`](https://github.com/cogito0823/dsh-motion/tree/main/examples/sky-blue) 是一个完整的 15 秒项目：三个场景、1920×1080、30 fps。它是真实项目，不是模板或脚手架。

![演示 GIF：sky-blue 示例的标题、瑞利散射示意图与结尾画面](https://raw.githubusercontent.com/cogito0823/dsh-motion/main/examples/sky-blue/demo.gif)

先看 [examples/README.md](https://github.com/cogito0823/dsh-motion/blob/main/examples/README.md)：它说明如何直接验证、预览和渲染这个示例，或把它复制到会话工作目录走一遍正常的 Agent 流程。

## 文档

文档索引在 [docs/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.md)。从这里开始，或直接跳转：

- **英文技术文档（权威版本）：** [架构](https://github.com/cogito0823/dsh-motion/blob/main/ARCHITECTURE.md)、[项目字段](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md)、[11 个工具](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/TOOLS.md)、[迁移](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/MIGRATION.md)、[平台安装](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/PLATFORM.md)、[决策记录](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/DECISIONS.md)。
- **简体中文：** [docs/README.zh.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.zh.md) 是本英文指南的翻译；[docs/plugin/](https://github.com/cogito0823/dsh-motion/tree/main/docs/plugin) 下的中文笔记属于历史参考。英文页与代码为准。
- **项目契约：** [兼容性](https://github.com/cogito0823/dsh-motion/blob/main/docs/COMPATIBILITY.md)、[版本策略](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md)、[发布流程](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md)、[变更记录](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md)。

文档里的 `v4` 是内部管线代号，不是包版本；当前包版本是 `0.14.x`，详见 [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md)。

### 工作方式

```text
你的需求
  → 需求问题与确认
  → Agent 写场景代码（HTML/Canvas）
  → 抽帧预览与检查
  → Chrome + FFmpeg 渲染
  → 可选：旁白、配乐、音效
  → 成片验收（PASS / WARN / FAIL）
```

创作与验收刻意分开：模型负责内容和场景代码，插件负责契约、编码、音频母带和证据。预览有问题，修的是场景或时间轴，不是插件。

### 限制

- **时长：** 4–600 秒。
- **帧率：** 1–120 fps；常用 24、25、30、50、60。
- **画面：** H.264 / `yuv420p` / SDR MP4，带 `faststart`；不支持透明通道或 HDR。
- **声音：** MP4 使用 AAC 音轨；内部母带是 48 kHz / 24-bit WAV。
- **渲染：** 单进程。4K 和长片会按比例变慢；很大的任务建议拆成多个项目。
- **内容：** 不做文生视频，没有素材库、模板库或 demo 播放。Lemo 风格只作参考；本包不内置、也不再分发 Lemo 的 demo 成片或素材。
- **审美：** 插件只报事实，不评审美分；视觉判断属于评审技能和用户。
- **版本：** 包版本遵循 [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md)；`v4` 是管线代号，不是包版本。

### 常见问题

| 现象 | 可能原因 | 处理 |
|---|---|---|
| `motion_doctor` 报 Chrome 缺失 | 标准位置没有 Chrome/Chromium | 安装 Chrome，或用 `MOTION_CHROME` 指向可执行文件。 |
| `motion_doctor` 报 FFmpeg 缺失 | `ffmpeg`/`ffprobe` 不在 `PATH` | 安装 FFmpeg，或设置 `MOTION_FFMPEG` / `MOTION_FFPROBE`。 |
| `approval.missing` / `approval.pending` | 需求确认还没走完 | 先回答需求问题，再补齐剩余阶段。 |
| `plan.invalid` | 时间轴有空隙、时长不符，或 fps/画幅不一致 | 让场景起点连续，并让时长与画幅和需求保持一致。 |
| `scene.contract` | 缺 `window.render`/`__ready`，或用了禁用 API | 按 `issues` 修对应场景，再抽帧。 |
| `scene.script.missing` | 本地 `<script src>` 指向的文件不存在 | 修正路径（相对场景目录），或把脚本内联。 |
| CSS 动画 warning | 场景里写了 `transition`/`animation` | 改用 `render(t)` 驱动运动；墙钟动画逐帧不可复现。 |
| 验收因缺音轨 `FAIL` | 需求要求旁白或音乐，但成片静音 | 补上声音，再验收带音轨成片。 |
| `bgm=auto` 找不到音乐 | 离线，或没有可用的 CC0 结果 | 内置合成垫（氛围铺底）会兜底；也可以提供文件，或联网重试。 |

## 技术参考

> 这一节面向开发者、集成者，以及需要排查渲染问题的人。只做片子的用户可以停在这里。

**术语。** **场景（scene）**指一个自包含 HTML 页面；**创作需求**保存在 `brief.json` 里，中文正文称“需求”。文件名和工具名保留英文标识，例如 `motion_brief_questions`。

### 工具

| 工具 | 作用 |
|---|---|
| `motion_doctor` | 检查 Node、FFmpeg、FFprobe、Chrome、中文字体、Lemo 索引和渲染模块；返回 `ready`、`warnings`、`hints`。 |
| `motion_library` | 搜索只读的 Lemo 元数据索引（99 个风格），返回带理由和参考 URL 的匹配项；不下载、不播放、不分发 demo。 |
| `motion_brief_questions` | 返回条件问题。只有要旁白时才问字幕；只出帧时不问背景音。 |
| `motion_brief_approve` | 把用户答案落成 `requirements` 阶段并写 `APPROVALS.json`；必须带 `ask_user_question` 的 `confirmation`。 |
| `motion_approvals` | 初始化、推进或检查分阶段审批记录；`requirements` 与 `start` 批准需要 confirmation。 |
| `motion_html_frames` | 对指定时间点抽 PNG 并跑静态审计；浏览器会话同时拦截非本地场景网络。`times` 支持全片绝对秒、`scene:秒` 和 `end`。 |
| `motion_html_render` | 通过 Chrome 与 FFmpeg 把项目渲染成一个 MP4；支持 `frames` 短样本、`crf`、`quality`、`fps` 与输出覆盖。 |
| `motion_narrate` | 按 `narration.json` 逐句合成，写出音频、`timing.json` 和 `captions.srt`。 |
| `motion_audio_mix` | 渲染音效层，混合旁白、音乐与音效，归一化母带，并可选合并进 MP4。 |
| `motion_review` | 探测成片、采样空镜、检查首帧与音轨、跑场景审计，写 `REVIEW.md` 与 `review.json`。 |
| `motion_probe` | 检查已有 MP4：时长、帧数、CFR/VFR、分辨率、音轨和空镜采样。 |

### 需求确认

确认流程把一份需求变成记录在案、经过批准的规格。完整题目为：

1. 观众
2. 风格（Lemo 候选、自定义描述，或让 Agent 决定）
3. 旁白
4. 字幕——只有要旁白时才出现
5. 背景音乐——只出帧时不出现
6. 时长
7. 画幅
8. 帧率

`motion_brief_approve` 把答案写进 `APPROVALS.json`。抽帧要求 `requirements` 阶段已批准且完整；渲染要求当前模式的所有阶段都已批准。

| 模式 | 阶段 |
|---|---|
| `light` | requirements → script_storyboard → look → start |
| `standard` | requirements → script → storyboard → look → delivery → start |
| `full` | requirements → script → storyboard → animatic → look → delivery → start |

批准 `requirements` 时会推导模式：超过 60 秒用 `full`；要旁白或超过 15 秒用 `standard`；否则 `light`。也可以用 `motion_approvals` 显式初始化某个模式。

- `requirements` 与 `start` 必须携带 `ask_user_question` 的 `confirmation` id。
- 重新批准 `requirements` 会把下游阶段重置为 `pending`。
- 需求记录会计算哈希；手改导致哈希不一致会报 `tampered`。
- 拒绝与批准都会追加到 `<project>/.dsh-motion/approvals.jsonl`。

### 项目结构

```text
dsh-motion-projects/<slug>/
  brief.json                 # 创作需求：主题、观众、时长、画幅、风格
  plan.json                  # 会校验的时间轴
  scenes.json                # 场景清单与 source
  scenes/<id>/index.html     # 每个场景一个自包含页面
  storyboard.json            # 可选，工具不校验
  narration.json             # 可选，旁白逐句内容
  APPROVALS.json             # 确认流程写入
  out/                       # 帧与 MP4
  REVIEW.md / review.json    # motion_review 写入
```

`brief.json` 必填字段是 `schema`、`id`、`subject`、`contentType`、`audience`、`language`、`duration`、`fps`、`aspect`。可选字段包括 `tone`、`mustInclude`、`styleRefs`、`notes`、`style`、`styleText`、`delivery`、`captions`、`narration`、`bgm`。确认答案存在 `APPROVALS.json`，`brief.json` 继续只做创作规格。

`plan.json` 管时间轴：场景的 `start` 必须连续，第一幕从 0 开始，所有 duration 之和与 `duration` 相差不超过 1 帧。`scenes.json` 提供每个场景相对项目根的 `source`；文件必须存在，且以 `.html` / `.htm` 结尾。完整字段见英文权威文档 [docs/en/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md)；[docs/plugin/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/plugin/SCHEMA.md) 是历史中文笔记。

### 场景契约

每个场景是一个独立 HTML 页面，必须暴露 `window.render(t)`（`t` 为场景局部秒），并在首帧画完后设置 `window.__ready = true`。

| 规则 | 要求 |
|---|---|
| 视口 | 16:9 → 1920×1080，9:16 → 1080×1920，1:1 → 1080×1080。自定义尺寸的宽高必须是偶数。 |
| 时间 | `render(t)` 收到场景局部秒。首帧（`t = 0`）必须已经能看到这一幕的核心内容。 |
| 纯函数 | 不用 `Date.now`、墙钟日期、`Math.random`、网络请求或远程模块。需要随机感时用固定种子 PRNG，并预生成静态数组。渲染器还会在浏览器层拦截非本地网络。 |
| CSS | 不用 `transition`、`animation`、`@keyframes`；所有变化由 `t` 算出来。静态 `transform`、`filter`、`mask` 可以。静态审计会把 CSS 动画声明报成可复现性 warning。 |
| 资源 | 图片、纹理和字体都留在项目内；字体只用系统字体栈。 |
| 版式 | 可读内容留在安全区内（离边 ≥ 5%）；不裁切、不压字。 |
| 审计 | 可选 `window.__audit()` 返回文本盒信息，便于检查版式。 |

### 场景隔离：两层保障

“只在本机”的场景契约由两层独立机制保障：

1. **静态契约审计**（`lib/html/audit.js`）在抽帧和渲染前运行。它读取每个场景的源码（匹配前会剥掉注释，避免注释里的提示造成误判），报告：
   - error：缺失 `window.render` / `window.__ready`、`Date.now` / `Math.random`、`fetch` / `XHR` / `WebSocket` / `EventSource` / `sendBeacon`、Service Worker 注册、WebRTC / WebTransport、`Worker` / `SharedWorker`、远程模块与外部脚本、缺失 charset/viewport，以及指向不存在文件的本地 `<script src>`；
   - warning：`performance.now`、外部资源 URL、缺失的本地样式表、CSS `transition` / `animation` 声明（墙钟动画破坏 `render(t)` 的确定性），以及 Lemo demo 全局变量。

   error 级问题会阻止渲染。审计是**契约检查，不是沙箱**：它无法证明场景一定不联网。

2. **运行时网络拦截**（`v2/src/render/browser.mjs`）在第一个场景页面加载之前，就在 headless Chrome 会话里生效。场景页面只能访问**本项目自己的 render server origin**（服务该项目的精确 `http://127.0.0.1:<port>`）和本地 scheme（`data:`、`blob:`、`about:`；`file:` 不再放行）；其他回环 host/端口与所有外部请求都会被 CDP `Fetch` 拦截。页面脚本执行前，沙箱还会把 WebSocket、EventSource、`Worker`/`SharedWorker`、`navigator.serviceWorker.register`、WebRTC、WebTransport、`sendBeacon` 替换成抛错实现，并让 Chrome 的外部 DNS 解析失败——`Fetch` 覆盖不到的 WebSocket/SW/Worker/非 HTTP 通道由这层关闭。抽帧和渲染默认开启，没有开关。

Headless Chrome 为了在 CI 和容器里可启动，使用 `--no-sandbox`，这会关闭 Chrome 自带的 OS 级沙箱。请把场景代码当作在本机运行的代码：不要渲染来路不明的场景；不确定时在一次性环境里渲染。详见 [SECURITY.md](https://github.com/cogito0823/dsh-motion/blob/main/SECURITY.md)。

一个最小场景：

```html
<!doctype html>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b1020; }
  canvas { display: block; }
</style>
<canvas id="stage" width="1920" height="1080"></canvas>
<script>
  const canvas = document.getElementById('stage')
  const ctx = canvas.getContext('2d')
  window.render = (t) => {
    ctx.fillStyle = '#0b1020'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // 按时间画这一帧
  }
  window.render(0)
  window.__ready = true
</script>
```

### 渲染

`motion_html_render` 使用一条连续管道：

```text
Chrome CDP
  → Page.captureScreenshot(format: jpeg, quality: 94)
  → ffmpeg -f image2pipe -vcodec mjpeg -framerate <fps>
  → libx264, CRF 18, yuv420p, +faststart
  → out/final.mp4
```

- 不生成逐帧 PNG、不生成逐场景中间视频、不做拼接。
- 静态审计发现错误时，在编码开始前拒绝渲染。
- 场景网络在浏览器层被限制在回环/本地资源（见[场景隔离](#场景隔离两层保障)）。
- 渲染失败会删除半成品 MP4。
- `motion_html_frames` 是唯一会写 PNG 的工具，且只用于检查。

常用覆盖参数：`frames`（只渲染前 N 帧做短样本）、`fps`（1–120，默认取 plan）、`width`/`height`（必须偶数）。

**草稿档 vs 交付档编码。** 编码不是渲染瓶颈，所以画质参数换来的是体积和保真度，不是速度：

- `quality`（70–100，默认 94）是每帧截图的 JPEG 质量。交付用 90–94；草稿/短样本用 80–85，单次渲染大约省 8–14% 墙钟时间。低 JPEG 质量带来的压缩噪声会让同 CRF 的 H.264 流略变大，所以交付前要用 90+ 重渲一次。
- `crf`（0–51，默认 18）控制 H.264 的体积/画质权衡，不是速度。交付保持 18；草稿和上传副本用 20–22，体积大约小 25–43%，墙钟时间不变。
- 不要为了提速改 x264 preset。编码和抓帧是重叠的，余量很大（实测 1080p 抓帧约 10–14 fps，而 Apple M3 Max 上 1080p libx264 编码 200+ fps、4K 约 72 fps），所以 preset/CRF 的墙钟差异实测 <1%；同 CRF 下更快的 preset 通常还会让文件更大。只有在异常慢的 CPU 或远超 4K 的分辨率下才需要自行 benchmark。

参考数据：450 帧的 `sky-blue` 示例（15 秒、1920×1080、30 fps、CRF 18）在 Apple M3 Max 上单进程渲染约 **33.3 秒**，包含 Chrome 启动时间。本节与编码相关的数字由 `node scripts/bench-render.mjs`（dev-only 脚本）测得，环境为 2026-12-05：macOS 27.3、Apple M3 Max、Node 26.8.2、Google Chrome 158.0.8127.108、FFmpeg/FFprobe 9.0.2。请在自有硬件上重跑该脚本后再引用；这些数字是参考值，不是保证。

### 声音

画面始终以无音轨的形式编码。声音是第二遍处理。

- **旁白：** `narration.json` → `motion_narrate` → 音频、`audio/<provider>/timing.json` 和 `captions.srt`。默认用 edge-tts；macOS 可改用 `say` 离线合成（`--provider say`）。
- **音乐与音效：** `scenes.json` 里的 `audio` 定义背景音乐和按场景锚点落位的音效。`motion_audio_mix` 渲染音效层，混合旁白、音乐与音效，写出 **-14 LUFS / -1 dBTP / 48 kHz / 24-bit** 母带 WAV。
- **合并：** 母带转成 AAC 音轨合入 MP4，并带 `+faststart`。
- **音乐来源：** `none`、用户提供文件，或 `auto`。自动模式先读 `audio/bgm/selection.json`，再查 Openverse 的 CC0 曲目，并记录许可与 SHA-256；离线或失败时生成确定性的合成垫（一段无人声的氛围铺底）。
- **依赖：** 混音需要 FFmpeg 与带 numpy 的 Python；edge-tts 旁白需要 Python 和 `edge-tts`。

插件不内置曲目。`captions.srt` 是外挂字幕文件；画面内烧录字幕由场景自己绘制。

**隐私：** 画面管线在本地，场景页面也无法访问回环/本地资源以外的网络。可选的音频功能是仅有的联网例外：edge-tts 会把旁白逐句发到 Edge TTS 服务，自动配乐会把情绪关键词发给 Openverse。需要完全离线时，旁白改用 `say`，背景音选 `none` 或使用本机文件。

### 验收

`motion_review` 根据客观事实给出交付结论：

| 检查 | 看什么 |
|---|---|
| 容器 | 时长、帧数、CFR、分辨率、编码、像素格式 |
| 空镜 | 全片采样（默认 4 fps）找近似纯色帧，并检查首帧非空 |
| 契约 | plan/scene 校验与场景静态审计 |
| 音轨 | 需求要求旁白或音乐时，成片是否真的有音轨 |
| 结论 | `PASS`、`WARN` 或 `FAIL`，并列出导致结论的问题 |

它把 `REVIEW.md` 和 `review.json` 写进项目根目录，不会改场景。它不评审美分；视觉审查由 `motion-review` 技能在用户要求时按 P0/P1/P2 给出清单。

`allowPartial: true` 只用于短样本迭代。交付验收必须全片渲染、全片验收。

### 配置

| 环境变量 | 使用方 | 作用 |
|---|---|---|
| `MOTION_CHROME` | doctor、预览、渲染 | Chrome/Chromium 可执行文件路径。 |
| `MOTION_FFMPEG` | 编码、探测、合并 | `ffmpeg` 路径。 |
| `MOTION_FFPROBE` | 探测、验收 | `ffprobe` 路径。 |
| `MOTION_TTS_PYTHON` | edge-tts 旁白、音频混音 | 装有 `edge-tts` 和/或 numpy 的 Python 解释器。 |
| `DSH_HOME` | 日志 | 工具日志写到 `$DSH_HOME/logs/motion.log`（默认 `~/.dsh/logs/motion.log`）。 |
| `DSH_MOTION_LEMO_CACHE` | 可选 v2 工具 | Lemo 参考物料的缓存目录。 |

裸项目名解析到 `<会话工作目录>/dsh-motion-projects/`；相对路径按会话工作目录解析；绝对路径优先。拿不到会话工作目录时，请传项目绝对路径。

### CLI

`motion_*` 工具是受支持的接口；它们背后的 Node 脚本适合调试和自动化：

```bash
node scripts/narrate.mjs dsh-motion-projects/<slug> --provider edge
node scripts/music.mjs discover dsh-motion-projects/<slug>
node scripts/music.mjs pick     dsh-motion-projects/<slug>
node scripts/bed.mjs  dsh-motion-projects/<slug> --preset calm
node scripts/sfx.mjs  dsh-motion-projects/<slug>
node scripts/mix.mjs  dsh-motion-projects/<slug> --cues
node scripts/brief-questions.mjs "需求文本" --json
node scripts/approvals.mjs check dsh-motion-projects/<slug>
```

`v2/` 里是 `motion_library` 读取的可选 Lemo 元数据索引、主渲染复用的冻结 Chrome/FFmpeg 渲染层，以及开发者参考工具；它不在主产品路径上，`npm run v2 -- list` 可查看参考命令。旧的 showcase 成片已在 0.14.0 从 git 中移除，本地再生成方法见 [docs/v2/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/v2/README.md)。

### 开发

发布出去的包**没有运行时依赖**。开发环境只用少量 dev 依赖（eslint、TypeScript）做 lint 与类型检查；它们不参与运行时，也不会进 tarball。

```bash
npm ci                 # 安装 dev 工具（lint、typecheck、覆盖率）
npm run check          # 逐个入口做语法检查
npm run lint           # eslint .
npm run typecheck      # tsc -p tsconfig.json（allowJs + checkJs，不产出文件）
npm test               # node:test 套件，含验收项目
npm run test:coverage  # 覆盖率报告（CI 通过 COVERAGE_MIN 强制行覆盖率阈值）
npm run smoke          # 打包与目录契约
npm run check:docs     # 本地 Markdown 链接与标题锚点
npm run check:examples # 校验 examples/<name>/ 下的每个示例项目
npm run check:package  # 包元数据、locale 与 tarball 内容
npm run changelog      # 从 git 历史重新生成 CHANGELOG.md
npm pack --dry-run     # 检查发布文件清单
```

测试覆盖项目校验、场景审计、抽帧、短样本渲染、验收、需求确认、音频卡点与配乐选择，以及场景网络拦截、审计加固的回归测试。音频集成测试需要带 numpy 的 Python；本机没有时会明确 skip，不会假通过。CI（Node 22/24 测试任务与 coverage 任务）和发布工作流都设置 `MOTION_REQUIRE_INTEGRATION=1`，skip 会直接让任务失败，所以 CI 和发布都会真实跑音频集成测试。

CI 在 Ubuntu Node 22/24 上安装 FFmpeg 与 numpy 跑完整套件，另有必需的 `quality` 任务（`npm run check`、`npm run lint`、`npm run typecheck`）、必需的 `coverage (node 22)` 任务（强制行覆盖率阈值）、必需的 `CodeQL` 任务（JavaScript/TypeScript 与 Python）、`docs` 任务（Markdown 链接与示例校验）、`package` 任务（元数据 + tarball 安装冒烟），以及 macOS/Windows 上仅供参考的 `check` + `smoke` 与每周定时任务。另外有一个只在 push `main` 时运行的 `coverage badge` 任务：它用最小写权限下载覆盖率 artifact 并把 `coverage.json` 发布到 `badges` 分支，README 上的覆盖率徽章读取的就是它。依赖 Chrome 的任务失败时会自动重试一次再判红。

合入 `main` 的 PR 必需通过：`test (node 22)`、`test (node 24)`、`quality`、`docs`、`package`、`coverage (node 22)`、`CodeQL`。仓库 ruleset 要求走 PR 且这些检查全绿才能合入（不允许直接 push `main`）；macOS/Windows 的 `check+smoke` 仅供参考。发布 tag 走带环境门禁的 Trusted Publishing 工作流，发布说明由 git 历史自动生成；见 [docs/RELEASE.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md)。

```text
lib/index.js            # 工具注册与参数 schema
lib/html/               # doctor、library、project、gate、audit、render、review
skills/                 # motion-director、motion-review、motion-style
scripts/                # 旁白、配乐、音效、混音、变更记录与检查脚本
v2/                     # 可选 Lemo 元数据索引、冻结渲染层与参考工具
test/                   # node:test 套件与验收夹具
examples/               # 可运行示例（仅在仓库，不随 npm 包发布）
docs/                   # 英文权威文档、schema、发布与兼容性
locale/                 # 插件管理器元数据
.github/                # CI、发布、CodeQL、Dependabot、issue/PR 模板
```

`examples/` 是可运行示例，不是模板或脚手架。`test/fixtures/acceptance/` 下的项目是回归夹具；两者都不随 npm 包发布。

### 更多文档

- [docs/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.md) — 文档索引。
- [docs/en/TOOLS.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/TOOLS.md) — 11 个工具的完整参考。
- [docs/en/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md) 与 [ARCHITECTURE.md](https://github.com/cogito0823/dsh-motion/blob/main/ARCHITECTURE.md) — 项目字段与模块/管线边界。
- [docs/en/DECISIONS.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/DECISIONS.md) — 代码注释引用到的决策记录。
- [docs/COMPATIBILITY.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/COMPATIBILITY.md) — 已验证的平台与版本。
- [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md) — 版本策略、历史空缺与回滚/弃用规则。
- [docs/RELEASE.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md) 与 [CHANGELOG.md](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md) — 发布流程与自动生成的变更记录。
- [NOTICE.md](https://github.com/cogito0823/dsh-motion/blob/main/NOTICE.md) — 第三方许可与署名。

## 项目

- [贡献指南](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md) — 开发环境、测试、提交与 PR 规则。
- [安全策略](https://github.com/cogito0823/dsh-motion/blob/main/SECURITY.md) — 私下报告漏洞。
- [支持](https://github.com/cogito0823/dsh-motion/blob/main/SUPPORT.md) 与 [Discussions](https://github.com/cogito0823/dsh-motion/discussions) — 去哪里提问。
- [治理](https://github.com/cogito0823/dsh-motion/blob/main/GOVERNANCE.md) 与 [维护者](https://github.com/cogito0823/dsh-motion/blob/main/MAINTAINERS.md)。
- [路线图](https://github.com/cogito0823/dsh-motion/blob/main/ROADMAP.md) 与 [发布页](https://github.com/cogito0823/dsh-motion/releases)。
- [赞助](https://github.com/sponsors/cogito0823) — 可选的项目支持渠道。
- [变更记录](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md) — 由提交自动生成，不手写。

欢迎提交 issue 与 PR。提交前请跑 `npm run check`、`npm run lint`、`npm run typecheck`、`npm test`、`npm run test:coverage`、`npm run smoke`、`npm run check:docs`、`npm run check:examples` 和 `npm run check:package`；详见 [CONTRIBUTING.md](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md)。所有必需检查必须通过，且需要维护者 review 才能合入。

## 许可

本项目以 [MIT License](https://github.com/cogito0823/dsh-motion/blob/main/LICENSE) 发布。

第三方内容不随包分发，并各自保留条款。Lemo-Opuscar 使用逐文件的自定义许可（GitHub 元数据显示为 `NOASSERTION`）：其文档（含每个风格的 `STYLE.md`）为 CC BY-NC 4.0，demo 成片与图片为 CC BY 4.0，代码为 MIT。本包只携带 Lemo 风格元数据，并保留上游要求的署名（见 [NOTICE.md](https://github.com/cogito0823/dsh-motion/blob/main/NOTICE.md)）；超出 Lemo 额外许可范围的文档商用需要 Lemo 授权。Chrome/Chromium、FFmpeg 与系统字体由本机安装；自动配乐会查询 Openverse，只下载带许可元数据的 CC0 曲目。

`dsh-motion` 是 DeepSeek Harness 的社区插件。
