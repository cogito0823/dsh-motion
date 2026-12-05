# motion 插件 v4 · 代码驱动的动画制作（历史中文笔记 · Legacy Chinese notes）

> **Legacy Chinese notes.** This is the original Chinese product/plan document, kept for
> historical context. It describes early goals and phases that the project has since moved past;
> do not treat it as current behaviour. Current references: [README.md](../../README.md),
> [ARCHITECTURE.md](../../ARCHITECTURE.md), and [docs/en/TOOLS.md](../en/TOOLS.md).
>
> **历史参考。** 这是最初的中文产品/计划文档，仅作历史参考；其中的目标和阶段已经演进，请勿当作
> 当前行为。现行参考见根目录 README、ARCHITECTURE 与英文工具文档。

> 最终目标：Agent 拿到一个创作需求，能写出一支全新的 HTML/Canvas 动画；
> 插件负责 **契约、风格参考、渲染、审计、修复闭环**，不再播放固定 demo。
>
> 关键认知：没有模型参与、只靠 CLI 无法从需求直接产出成片。插件是给 DSH Agent 用的；
> Agent 写 scene 代码，插件保证它能被确定性渲染。

---

## 1. 产品定义

```text
用户需求
  → Agent（DSH 模型）
      1. 读需求（`brief.json`），选 1–3 个 Lemo 风格参考（STYLE.md/tokens/preview）
      2. 写 storyboard + 每 scene 的 HTML/Canvas 代码
      3. 调 motion_html_frames 看帧、自检
      4. 修 scene
  → motion_html_render（JPEG → image2pipe 直出）
  → motion_probe / motion_review
  → MP4
```

不是：

```text
从 97 个 Lemo demo 里选一个 → 播放
```

Lemo 99 只提供**风格参考**；shotcraft 124 / HF 456 / Remotion 1000 当前不接入 v4，也不作为默认资产。

---

## 2. 插件工具

| 工具 | 作用 |
|---|---|
| `motion_doctor` | 环境：Node/ffmpeg/Chrome/字体；不再强依赖 Python/venv |
| `motion_library` | 搜索 Lemo 风格参考（index，不下载 demo） |
| `motion_brief_questions` | 固定八题需求门禁（观众/风格/旁白/字幕/背景音/时长/画幅/帧率；出帧 7 题） |
| `motion_brief_approve` | 写 requirements；confirmation 必填 |
| `motion_approvals` | 分阶段 init/set/check/show；渲染需全部 approved |
| `motion_html_frames` | 对 agent 写的 scene 工程抽帧，返回 PNG + 静态审计 |
| `motion_html_render` | Chrome 逐帧截 JPEG → ffmpeg image2pipe 直出 MP4（无 PNG/无中间 mp4/无 concat） |
| `motion_narrate` | narration.json → TTS 音频 + timing + SRT（edge-tts / macOS say） |
| `motion_audio_mix` | `audio{bgm,cues}`（scene 锚点 + BPM 量化）→ 音效层 → 混音 + loudnorm + mux 进 MP4 |
| `motion_review` | probe + 空镜 + 首帧 + plan/scene 一致性；写 REVIEW |
| `motion_probe` | 成片逐帧空镜/CFR/VFR |
| `formula_check` | 数学公式恒等校验（可选） |

旧 `motion_frames` / `motion_render`（manimgx）从默认注册中移除；旧 Python 脚手架已删除。

---

## 3. 项目契约

```text
dsh-motion-projects/<slug>/
  brief.json
  storyboard.json
  plan.json
  scenes.json
  scenes/<id>/index.html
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
  "aspect": "16:9",
  "tone": ["curious", "precise"],
  "mustInclude": ["瑞利散射"],
  "styleRefs": ["lemo/blueprint"]
}
```

`plan.json`：

```json
{
  "schema": 1,
  "duration": 15,
  "fps": 30,
  "aspect": "16:9",
  "scenes": [
    { "id": "open", "start": 0, "duration": 4 }
  ]
}
```

`scenes.json`：

```json
[
  { "id": "open", "source": "scenes/open/index.html", "start": 0, "duration": 4 }
]
```

每个 scene HTML 必须：

- 1920×1080 视口；`window.__ready=true`；
- `window.render(t)`，t 为 scene 局部时间；
- 同一 t 同一帧：无 `Date.now` / `Math.random` / 网络；
- 首帧非空；文本在安全区内；
- 字体/图片本地化；
- 可选 `window.__audit()` 返回文本/盒子信息。

---

## 4. Agent 技能

`skills/motion-director/SKILL.md`：

- 从需求写 storyboard；
- 选 Lemo 风格参考（只读 STYLE.md/tokens，不用 demo）；
- 写 scene 代码；
- 调 frames/render/review；
- 失败修 scene，不改模板库。

`skills/motion-review/SKILL.md`：

- 抽帧目检；
- 风格/版面/节奏问题；
- P0/P1/P2 修复。

---

## 5. 代码结构

```text
lib/
  index.js              # 注册新工具
  html/
    doctor.js           # Chrome/ffmpeg/字体检查
    library.js          # Lemo index 搜索
    project.js          # 读 brief.json/plan/scenes，校验
    render.js           # 静态服务 + Chrome CDP + ffmpeg
    audit.js            # 静态契约 + 首帧/空镜
    review.js           # REVIEW.md
    brief-gate.js       # 需求门禁 / APPROVALS
    errors.js           # MotionError
skills/
  motion-director/
  motion-review/
test/
  plugin-html.test.mjs
test/fixtures/acceptance/
  sky-blue/             # 仅测试夹具，不是模板库
```

---

## 6. 阶段

| 阶段 | 内容 | 验收 |
|---|---|---|
| P0 | 方案/schema/工具契约冻结 | 文档 |
| P1 | `lib/html/*` + 新工具注册 | `motion_doctor` / frames / render 可调用 |
| P2 | skills | agent 能按契约写给定需求 |
| P3 | 验收 | 至少 2 个不同需求各出全新片（不是 demo） |
| P4 | 打包/文档/清理 | package/smoke/README |

### P3 验收需求（必须全新场景）

1. 为什么天空是蓝的（`test/fixtures/acceptance/sky-blue`，15s，已全片 PASS）
2. 矩阵乘法的几何意义（`test/fixtures/acceptance/matrix`，10s，已全片 PASS）
3. 咖啡因如何让你清醒（可选，不阻塞 v4；证明扩展性）

验收：

- 每支片有自己的 storyboard 和 scene 代码；
- 不是 Lemo demo 的截取；
- 无 route、无固定 scene 模板库；
- 首帧非空、CFR、review PASS；
- `motion_html_frames` / `motion_html_render` 工具真实调用。

---

## 7. Agent 分工

| Agent | 写域 | 任务 |
|---|---|---|
| Lead | docs/plugin、schema、集成 | P0/P4 |
| `plugin-core` | lib/index.js、lib/html/** | P1 |
| `plugin-skills` | skills/motion-* | P2 |
| `plugin-qa` | test/** | P3 |
| `plugin-pack` | package.json、README、ARCHITECTURE、scripts/smoke | P4 |

---

## 8. 非目标

- 不播放固定 Lemo demo 当产品；
- 不把 97 demo 存仓库；
- 不承诺“无模型参与也能从需求直接成片”；
- 不做 manimgx 旧脚手架。
