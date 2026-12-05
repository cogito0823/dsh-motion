# dsh-motion

[English](https://github.com/cogito0823/dsh-motion/blob/main/README.md) | **简体中文**

[![npm](https://img.shields.io/npm/v/dsh-motion.svg)](https://www.npmjs.com/package/dsh-motion)
[![CI](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml/badge.svg)](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/cogito0823/dsh-motion/blob/main/LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://github.com/cogito0823/dsh-motion/blob/main/package.json)

**这个插件让你用 DeepSeek Harness 制作动画短片。** 你描述想要的视频，Agent 把动画写成代码；`dsh-motion` 负责生成预览图、把代码变成 MP4、按需加入旁白和音乐，并检查成片。

![15 秒科普片的九帧：深蓝色标题卡、瑞利散射示意图与结尾标题卡](https://raw.githubusercontent.com/cogito0823/dsh-motion/main/docs/assets/preview.png)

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
- **帧可复现。** 每个场景的每一帧都由时间唯一决定：不用时钟、不用随机、不联网。同一台机器、同一浏览器上，同一时间点得到同一帧，所以预览能代表最终画面。
- **本地渲染。** Chrome 逐帧截图，交给 FFmpeg 编码；npm 包没有运行时依赖，也不把场景数据发到托管渲染服务。
- **声音按需后加。** 画面先静音渲染；只有需要旁白、音乐或音效时，才混成最终音轨。
- **验收看证据。** `motion_review` 检查时长、帧数、分辨率、空镜（近似纯色的无效帧）、场景契约和音轨，给出 `PASS` / `WARN` / `FAIL`；不评审美分。

**它不是什么：** 不是文生视频模型，不是模板库，不是视频剪辑器，也不是托管渲染服务。它不会复制 Lemo demo；Lemo 索引只是只读的风格语法参考。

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

- **英文技术文档：** [架构](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/ARCHITECTURE.md)、[项目字段](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md)、[11 个工具](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/TOOLS.md)、[迁移](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/MIGRATION.md)、[平台安装](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/PLATFORM.md)。
- **中文文档：** [架构](https://github.com/cogito0823/dsh-motion/blob/main/ARCHITECTURE.md)、[项目字段](https://github.com/cogito0823/dsh-motion/blob/main/docs/plugin/SCHEMA.md)。
- **项目契约：** [兼容性](https://github.com/cogito0823/dsh-motion/blob/main/docs/COMPATIBILITY.md)、[版本策略](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md)、[发布流程](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md)、[变更记录](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md)。

文档里的 `v4` 是内部管线代号，不是包版本；当前包版本是 `0.13.x`，详见 [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md)。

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
- **内容：** 不做文生视频，没有素材库、模板库或 demo 播放。Lemo 风格只作参考，不搬运素材。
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
| 验收因缺音轨 `FAIL` | 需求要求旁白或音乐，但成片静音 | 补上声音，再验收带音轨成片。 |
| `bgm=auto` 找不到音乐 | 离线，或没有可用的 CC0 结果 | 内置合成垫（氛围铺底）会兜底；也可以提供文件，或联网重试。 |

## 技术参考

> 这一节面向开发者、集成者，以及需要排查渲染问题的人。只做片子的用户可以停在这里。

**术语。** **场景（scene）**指一个自包含 HTML 页面；**创作需求**保存在 `brief.json` 里，中文正文称“需求”。文件名和工具名保留英文标识，例如 `motion_brief_questions`。

### 工具

| 工具 | 作用 |
|---|---|
| `motion_doctor` | 检查 Node、FFmpeg、FFprobe、Chrome、中文字体、Lemo 索引和渲染模块；返回 `ready`、`warnings`、`hints`。 |
| `motion_library` | 搜索只读的 Lemo 索引（99 个风格），返回带理由和参考路径的匹配项；不下载、不播放 demo。 |
| `motion_brief_questions` | 返回条件问题。只有要旁白时才问字幕；只出帧时不问背景音。 |
| `motion_brief_approve` | 把用户答案落成 `requirements` 阶段并写 `APPROVALS.json`；必须带 `ask_user_question` 的 `confirmation`。 |
| `motion_approvals` | 初始化、推进或检查分阶段审批记录；`requirements` 与 `start` 批准需要 confirmation。 |
| `motion_html_frames` | 对指定时间点抽 PNG 并跑静态审计；`times` 支持全片绝对秒、`scene:秒` 和 `end`。 |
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

`plan.json` 管时间轴：场景的 `start` 必须连续，第一幕从 0 开始，所有 duration 之和与 `duration` 相差不超过 1 帧。`scenes.json` 提供每个场景相对项目根的 `source`；文件必须存在，且以 `.html` / `.htm` 结尾。完整字段见 [docs/plugin/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/plugin/SCHEMA.md)。

### 场景契约

每个场景是一个独立 HTML 页面，必须暴露 `window.render(t)`（`t` 为场景局部秒），并在首帧画完后设置 `window.__ready = true`。

| 规则 | 要求 |
|---|---|
| 视口 | 16:9 → 1920×1080，9:16 → 1080×1920，1:1 → 1080×1080。自定义尺寸的宽高必须是偶数。 |
| 时间 | `render(t)` 收到场景局部秒。首帧（`t = 0`）必须已经能看到这一幕的核心内容。 |
| 纯函数 | 不用 `Date.now`、墙钟日期、`Math.random`、网络请求或远程模块。需要随机感时用固定种子 PRNG，并预生成静态数组。 |
| CSS | 不用 `transition`、`animation`、`@keyframes`；所有变化由 `t` 算出来。静态 `transform`、`filter`、`mask` 可以。 |
| 资源 | 图片、纹理和字体都留在项目内；字体只用系统字体栈。 |
| 版式 | 可读内容留在安全区内（离边 ≥ 5%）；不裁切、不压字。 |
| 审计 | 可选 `window.__audit()` 返回文本盒信息，便于检查版式。 |

静态审计会在抽帧和渲染前运行，检查缺失的 `window.render` / `window.__ready`、禁用 API、远程脚本与资源、缺失 charset/viewport，以及 Lemo demo 全局变量。error 级问题会阻止渲染，warning 会写进报告。匹配前会剥掉注释，避免注释里的提示造成误判。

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
- 渲染失败会删除半成品 MP4。
- `motion_html_frames` 是唯一会写 PNG 的工具，且只用于检查。

常用覆盖参数：`frames`（只渲染前 N 帧做短样本）、`crf`（0–51，默认 18）、`quality`（70–100，默认 94）、`fps`（1–120，默认取 plan）、`width`/`height`（必须偶数）。

参考数据：450 帧的 `sky-blue` 示例（15 秒、1920×1080、30 fps、CRF 18）在 Apple M3 Max 上单进程渲染约 **33.3 秒**，包含 Chrome 启动时间。

### 声音

画面始终以无音轨的形式编码。声音是第二遍处理。

- **旁白：** `narration.json` → `motion_narrate` → 音频、`audio/<provider>/timing.json` 和 `captions.srt`。默认用 edge-tts；macOS 可改用 `say` 离线合成（`--provider say`）。
- **音乐与音效：** `scenes.json` 里的 `audio` 定义背景音乐和按场景锚点落位的音效。`motion_audio_mix` 渲染音效层，混合旁白、音乐与音效，写出 **-14 LUFS / -1 dBTP / 48 kHz / 24-bit** 母带 WAV。
- **合并：** 母带转成 AAC 音轨合入 MP4，并带 `+faststart`。
- **音乐来源：** `none`、用户提供文件，或 `auto`。自动模式先读 `audio/bgm/selection.json`，再查 Openverse 的 CC0 曲目，并记录许可与 SHA-256；离线或失败时生成确定性的合成垫（一段无人声的氛围铺底）。
- **依赖：** 混音需要 FFmpeg 与带 numpy 的 Python；edge-tts 旁白需要 Python 和 `edge-tts`。

插件不内置曲目。`captions.srt` 是外挂字幕文件；画面内烧录字幕由场景自己绘制。

**隐私：** 画面管线在本地，但 edge-tts 会把旁白逐句发到 Edge TTS 服务，自动配乐会把情绪关键词发给 Openverse。需要完全离线时，旁白改用 `say`，背景音选 `none` 或使用本机文件。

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

`v2/` 里是 `motion_library` 读取的可选 Lemo 索引，加上开发者用的参考工具；它不在主渲染路径上，`npm run v2 -- list` 可查看参考命令。

### 开发

```bash
npm run check          # 逐个入口做语法检查
npm test               # node:test 套件，含验收项目
npm run test:coverage  # 同一套测试，附 Node 内置覆盖率报告
npm run smoke          # 打包与目录契约
npm run check:docs     # 本地 Markdown 链接与标题锚点
npm run check:examples # 校验 examples/<name>/ 下的每个示例项目
npm run check:package  # 包元数据、locale 与 tarball 内容
npm run changelog      # 从 git 历史重新生成 CHANGELOG.md
npm pack --dry-run     # 检查发布文件清单
```

测试覆盖项目校验、场景审计、抽帧、短样本渲染、验收、需求确认、音频卡点与配乐选择。音频集成测试需要带 numpy 的 Python；没有时会明确 skip，不会假通过。

CI 在 Ubuntu Node 22/24 上安装 FFmpeg 与 numpy，另在 macOS/Windows 跑 `check` + `smoke`，并执行 Markdown 链接检查、包/tarball 校验、CodeQL 与每周定时任务。发布 tag 走 Trusted Publishing，发布说明由 git 历史自动生成；见 [docs/RELEASE.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md)。

```text
lib/index.js            # 工具注册与参数 schema
lib/html/               # doctor、library、project、gate、audit、render、review
skills/                 # motion-director、motion-review、motion-style
scripts/                # 旁白、配乐、音效、混音、变更记录与检查脚本
v2/                     # 可选 Lemo 索引与参考工具
test/                   # node:test 套件与验收夹具
examples/               # 可运行示例（仅在仓库，不随 npm 包发布）
docs/                   # 中英文文档、schema、发布与兼容性
locale/                 # 插件管理器元数据
.github/                # CI、发布、CodeQL、Dependabot、issue/PR 模板
```

`examples/` 是可运行示例，不是模板或脚手架。`test/fixtures/acceptance/` 下的项目是回归夹具；两者都不随 npm 包发布。

### 更多文档

- [docs/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.md) — 文档索引。
- [docs/en/TOOLS.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/TOOLS.md) — 11 个工具的完整参考。
- [docs/en/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md) 与 [ARCHITECTURE.md](https://github.com/cogito0823/dsh-motion/blob/main/ARCHITECTURE.md) — 项目字段与模块/管线边界。
- [docs/COMPATIBILITY.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/COMPATIBILITY.md) — 已验证的平台与版本。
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

欢迎提交 issue 与 PR。提交前请跑 `npm run check`、`npm test`、`npm run smoke`、`npm run check:docs` 和 `npm run check:package`；详见 [CONTRIBUTING.md](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md)。

## 许可

本项目以 [MIT License](https://github.com/cogito0823/dsh-motion/blob/main/LICENSE) 发布。

第三方内容不随包分发，并各自保留条款：Lemo-Opuscar 风格文档为 CC BY-NC 4.0（代码 MIT）；Chrome/Chromium、FFmpeg 与系统字体由本机安装；自动配乐会查询 Openverse，只下载带许可元数据的 CC0 曲目。

`dsh-motion` 是 DeepSeek Harness 的社区插件。
