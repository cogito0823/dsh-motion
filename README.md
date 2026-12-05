# dsh-motion · 任意动画生成插件

`dsh-motion` 是给 **DSH agent** 用的动画工具：agent 为每支 brief 写 HTML/Canvas 场景代码，
插件负责**契约校验、抽帧预览、确定性渲染、成片自检与评审**。

它不播放固定 demo，也不是“一条命令生成任意动画”的纯 CLI——**内容是 agent 写的代码**，
插件保证这段代码能被确定性地渲染成 MP4。

```text
brief → Agent 写 storyboard + 每 scene 的 HTML/Canvas
      → motion_html_frames（看帧、自检、修 scene）
      → motion_html_render（JPEG 直出 → H.264）
      → motion_probe / motion_review（成片审计）
      → MP4
```

## 工具

| 工具 | 作用 |
|---|---|
| `motion_doctor` | 环境自检：Node / Chrome / FFmpeg / 中文字体 |
| `motion_library` | 检索 Lemo 风格参考（只读索引/STYLE.md/tokens，不下载 demo） |
| `motion_brief_questions` | 条件八题：观众/风格/是否旁白/（要旁白才问）字幕/背景音/时长/画幅/帧率 |
| `motion_brief_approve` | 写 requirements；`confirmation` 必须是 ask_user_question id |
| `motion_approvals` | 分阶段审批：init/set/check/show；未全部 approved 禁止渲染 |
| `motion_html_frames` | 对 agent 写的 scene 工程抽帧，返回 PNG + 静态审计 |
| `motion_html_render` | Chrome 逐帧截 JPEG → ffmpeg `image2pipe` 直出 MP4（无 PNG / 无中间 mp4 / 无 concat） |
| `motion_narrate` | 读 `narration.json`，逐句 TTS（edge-tts / macOS say）→ 音频 + timing + SRT |
| `motion_audio_mix` | 读 `scenes.json` 的 `audio`（bgm + 按 scene 卡点/BPM 量化的 cues）→ 音效层 → 混音 + loudnorm + mux；`bgm=auto` 时自动检索 CC0 曲目并快照 |
| `motion_review` | probe + 空镜 + 首帧 + plan/scene 一致性，写 `REVIEW.md` |
| `motion_probe` | 已有 MP4 的逐帧空镜 / CFR / VFR 自检 |

旧版 manimgx 场景工具与 Python 脚手架已移除；插件启动不依赖 Python。
旁白是可选能力：macOS 用 `say` 离线兜底；edge-tts 需 Python（TTS 阶段才用）。
音效/配乐也是可选的：`audio.bgm` + `audio.cues` 写在 `scenes.json` 里，`motion_audio_mix` 按 scene 锚点和 BPM 网格落位；没有旁白也能单独出声。字段见 `docs/plugin/SCHEMA.md`。
需求门禁（条件八题 + `APPROVALS.json` 分阶段）保留；没有账本/requirements 未 approved 时，**frames 和 render 都拒绝**，不能绕过。
门禁要求旁白/BGM 时，必须 `motion_narrate` / `motion_audio_mix` 出带音轨成片，再 `motion_review` 终审；静音底片会因缺音轨 FAIL。

门禁升级说明（七题 → 八题，契约变更；目标版本 0.13.2）：

- 新增第 5 题「背景音」：`bgm: none / file / auto`（`synth` 作为旧值保留）；只对 MP4 交付询问，`delivery=frames`（只出帧）时不问；
- **非加法破坏面有两处**：`motion_brief_approve` 对非出帧项目新增必答项 `bgm`（用旧答案重提会返回「还有题没答完：缺 bgm」）；`motion_brief_questions` 的返回从 7 条变 8 条，`QUESTION_IDS` 同步从 7 项变 8 项；
- **加法变更**：`briefFromAnswers` 和落账的 brief 多一个 `bgm` 字段，不 `deepEqual` 整个 brief 就不受影响；
- **旧项目的 `APPROVALS.json` 不需要迁移**：`briefHash` 只对账本里存的 brief 对象计算，`missingBriefFields` 不要求 `bgm`；七题时代落账的项目仍判 approved（已用 `spider-hero` 实测，并加了回归测试）；
- **安装态需要重装**：旧安装副本仍可能保留旧工具/skill；重装到 `0.13.2` 后代码和 skill 一起更新；
- `bgm=file` 而 `scenes.json` 没有 `audio.bgm` 时，`motion_audio_mix` 报错；`bgm=auto` 会先查 Openverse 的 CC0 曲目，失败则自动回退合成垫。
`formula_check`（sympy）在 PLAN 中为可选能力，v4 默认不注册，不影响本工作流。

## 3 步工作流

### 1. 规划（agent）

- **先过需求门禁**：`motion_brief_questions` → 先问要不要旁白，要旁白才问字幕，再问背景音（只出帧不问）→ `motion_brief_approve` 写 requirements → `motion_approvals` 审批后续阶段；
- 读 `brief.json`：主题、受众、时长、画幅、语言；
- 用 `motion_library` 选 1–3 个风格参考（STYLE.md / tokens / preview，只取风格语法，不复制 demo 内容）；
- 写 `storyboard.json` / `plan.json` / `scenes.json`，并为每个 scene 写 `index.html`。

### 2. 出帧（`motion_html_frames`）

- 调工具对每个 scene 抽样出 PNG；
- 看首帧是否为空、文字是否压字/出画、节奏是否成立；
- 失败修 **scene 代码**，不换模板、不换 route。

### 3. 成片（`motion_html_render` → `motion_probe` / `motion_review`）

- 渲染：Chrome 逐帧截 JPEG → ffmpeg `image2pipe` 直出 → H.264/yuv420p/faststart；
- 不落 PNG、不生成 per-scene 中间 mp4、不 concat；
- `motion_probe` 查空镜/帧率，`motion_review` 写 `REVIEW.md`（P0/P1/P2 问题清单）；
- 可选 `crf` / `quality`；10 分钟片按 `width/height/fps` 降规格。

## 声音

画面渲染（`motion_html_render`）永远是静音的；声音是后加的独立层：

```bash
node scripts/music.mjs discover dsh-motion-projects/foo   # 只列 CC0 候选，不下载
node scripts/music.mjs pick     dsh-motion-projects/foo   # 检索 + 下载 + 写 audio/bgm/selection.json
node scripts/bed.mjs  dsh-motion-projects/foo            # 合成垫（离线兜底；--preset cute 轻快版）
node scripts/sfx.mjs  dsh-motion-projects/foo            # audio.cues → audio/sfx/stem.wav
node scripts/mix.mjs  dsh-motion-projects/foo --cues      # bgm + 音效 + 可选旁白 → audio/master.wav
node scripts/mix.mjs  dsh-motion-projects/foo --cues --mux out/final.mp4
```

- 需求门禁会问「背景音」：不要 / 用户给文件 / 自动配乐（Openverse CC0 优先，离线合成垫兜底）；
- 插件**不内置任何曲目**：选中后把文件 + 许可 + sha256 写进项目 `audio/bgm/selection.json`，重跑不联网；
- `bgm=file` 但 `scenes.json` 没有 `audio.bgm` 时，`mix.mjs` 报错；`bgm=auto` 失败会自动回退合成垫；

- `at` 支持 `"hook:0"` / `"hook:end"` / 绝对秒；`align:"end"` 让 riser 尾音落在转场上；
- `quantize`（beat/half-beat/bar/拍数）把命中点吸附到拍网格，`bpm` 必填；
- 母带固定 -14 LUFS / -1 dBTP / 48 kHz 24-bit，BGM 默认在旁白下 ducking；
- 没有 `timing.json`（无旁白）时用 `plan.duration` 定长，照样能混。

## 直出渲染

`motion_html_render` 不走 PNG/中间 mp4：

```text
Chrome captureBuffer(JPEG quality 94)
→ ffmpeg -f image2pipe -vcodec mjpeg
→ H.264 / yuv420p / faststart
→ out/final.mp4
```

实测：sky-blue 15s / 450 帧约 **34s**，matrix 10s / 300 帧约 **19s**（同一台机器，单进程）。
不产生逐帧 PNG，不需要 concat；失败会删除半成品 mp4。

## 测试夹具

真实回归项目在 `test/fixtures/acceptance/`，只用于测试，不是模板，也不随 npm 包发布。

## 项目契约

项目放在会话工作目录的 `dsh-motion-projects/<slug>/`：

```text
dsh-motion-projects/<slug>/
  brief.json
  storyboard.json
  plan.json
  scenes.json
  scenes/<id>/index.html
  narration.json
  APPROVALS.json
  out/
  REVIEW.md
```

`brief.json`：

```json
{
  "schema": 1,
  "id": "sky-blue",
  "subject": "为什么天空是蓝的",
  "contentType": "science-explainer",
  "audience": "high-school",
  "language": "zh",
  "duration": 15,
  "fps": 30,
  "aspect": "16:9"
}
```

每个 scene 的 HTML 必须满足：

- 视口按画幅：`16:9` → 1920×1080、`9:16` → 1080×1920、`1:1` → 1080×1080；
- `window.__ready = true`，并提供 `window.render(t)`（t 为 scene 局部时间，单位秒）；
- 同一 `t` 渲染同一帧：不用 `Date.now` / `Math.random` / 网络请求 / CSS transition；
- 首帧非空；文字在安全区内；字体/图片本地化；
- 可选 `window.__audit()` 返回文本/盒子信息，供静态审计使用。

`brief.json` / `plan.json` / `scenes.json` 是工具消费的三件套；`storyboard.json` 是 agent
自己的叙事层，可选。`plan.json` 的 scene `start` 必须连续，`sum(duration) = duration ±1 帧`；
`scenes.json` 的 `source` 是相对项目根的 HTML 路径。完整字段见
[docs/plugin/SCHEMA.md](docs/plugin/SCHEMA.md)。

## 环境

- Node ≥ 22；
- Chrome / Chromium（渲染用，插件会按 `MOTION_CHROME`、常见安装路径查找）；
- FFmpeg（编码用，`ffmpeg` / `ffprobe` 在 PATH 即可）。

先用 `motion_doctor` 自检。Chrome 与 FFmpeg 是外部依赖，**不随插件打包**。

## 目录

```text
lib/
  index.js              # 注册 motion_* 工具
  html/                 # doctor / library / project / render / audit / review
skills/
  motion-director/      # agent 写任意动画的工作流
  motion-review/        # 抽帧评审
test/                   # plugin 测试（node:test）
v2/                     # 可选 Lemo 风格索引/参考 adapter（不参与默认渲染）
```

旧 `routes/`、`templates/`、`python/motionkit/`、`library/`、`blocks/` 已清理，不再参与构建与运行。
`v2/` 只保留 Lemo 风格索引与可选参考 adapter，供开发者查看；插件默认渲染与验收都不经过它
（`npm run v2 -- --help` 可查看参考命令，不要求任何 demo 入库）。

## 开发

```bash
npm run check    # node --check 全部入口 + 测试入口
npm test         # test/run-all.mjs（node:test）
npm run smoke    # 打包/目录契约冒烟
```

音频层的集成测试（sfx / mix / bed）需要 Python + numpy；没有 numpy 时这几项会明确 skip，不会假通过。
CI 用 `.venv-audio` 提供 numpy，并通过 `MOTION_TTS_PYTHON` 指给插件；本地也可以用同一变量覆盖 Python 解释器。

## 许可

本项目代码以 MIT 发布（见 [LICENSE](LICENSE)）。Lemo 风格文档/代码、Chrome、FFmpeg
等第三方声明见 [NOTICE.md](NOTICE.md)。
