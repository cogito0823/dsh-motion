---
name: motion-director
description: "按需求制作动画/科普视频的入口：风格可来自 Lemo 候选、自定义描述或让你决定；写 storyboard 和每个 scene 的 HTML/Canvas 代码，再用 motion_html_frames / motion_html_render / motion_review 闭环出片。要新做一支动画、或已有需求要开工时读这个；不播放固定 demo、不写 route。"
---

# motion-director · 从需求到 HTML/Canvas 成片

> v4 的唯一出片路径：**你写 scene 代码，插件逐帧确定性渲染**。
> 没有模板库、没有 route、没有 demo 播放。风格参考只借语法，不借内容。

---

## 0. 先看禁止清单（违反即返工）

| 禁止 | 为什么 |
|---|---|
| 把 Lemo demo 当成品：播放、截帧、复制 demo 的 HTML/JS/文案/画面 | 99 个 demo 只是**风格参考**；v4 验收要求每支片都是全新场景 |
| 写 route / FRAME.md / 引用 templates/html / 复制 showcase | v4 已没有 route 概念，这些目录不是入口 |
| 调 `motion_frames` / `motion_render` / `motion_setup`，或写 manimgx / scaffold / scene.py | 旧 Python/manimgx 脚手架已移除；v4 工具见下表 |
| 把旧 templates / blocks 当 scene 库来 import 或复制 | 模板库 ≠ scene 库；每个项目的 scene 由本案需求现场写 |
| scene 里用 `Date.now` / `Math.random` / 网络 / CSS transition | 逐帧 seek 要求「同一 t 同一帧」，否则渲染结果不可复现 |
| 改库或插件来迁就项目（v2/library、lib/**、test/fixtures/**） | 修复只改**自己的** scene 和分镜；库只读 |

v4 工具（实际注册 11 个）：`motion_doctor` · `motion_library` · `motion_brief_questions` · `motion_brief_approve` · `motion_approvals` · `motion_html_frames` · `motion_html_render` · `motion_narrate` · `motion_audio_mix` · `motion_review` · `motion_probe`。
PLAN 里的 `formula_check` 是**可选能力，v4 默认不注册**——不要调用；公式靠写之前自己代数验证（见 §7 第 6 条）。

| 工具 | 入参 | 返回 / 产物 |
|---|---|---|
| `motion_doctor` | `{}` | 环境检查（Node / FFmpeg / Chrome / 字体），`ready` 全 true 才开工 |
| `motion_library` | `{ query?, limit? }` | `results[]`（含 `id` / `nameZh` / `category` / `reference.styleUrl`）+ `needsInput`；空 query 不默认选片 |
| `motion_brief_questions` | `{ project, briefText? }` | 条件八题：观众/风格/是否旁白/（要旁白才问）字幕/背景音/时长/画幅/帧率（只出帧 7 题）；**必须交给用户确认** |
| `motion_brief_approve` | `{ project, answers, confirmation }` | 写 requirements；`confirmation` 是 ask_user_question id |
| `motion_approvals` | `{ project, action, mode?, stage?, status?, confirmation?, note? }` | init/set/check/show；下游阶段审批 |
| `motion_html_frames` | `{ project, times?, out? }` | `frames[]` PNG 路径 + `audit.issues`；省略 times 时每幕抽一张中段帧 |
| `motion_html_render` | `{ project, out?, frames?, width?, height?, fps?, crf?, quality? }` | `mp4`、`probe`、`issues`；`frames` 可只渲短样本 |
| `motion_narrate` | `{ project, provider?, voice?, rate?, force?, out? }` | 逐句 TTS + `audio/<provider>/timing.json` + `captions.srt` |
| `motion_audio_mix` | `{ project, video?, out?, cues?, music?, musicGainDb?, sfx?, duration?, python?, lufs? }` | 读 `audio` 段渲染音效层 + 混音 `master.wav`，可 mux 进 MP4 |
| `motion_review` | `{ project, video?, allowPartial? }` | 写 project/`REVIEW.md` + `review.json`，返回 `verdict`（PASS / WARN / FAIL） |
| `motion_probe` | `{ video, sampleFps? }` | 成片逐帧空镜 / CFR / VFR / 时长 |

工具入参统一用 `project`（项目名或项目路径）：裸名 = `<会话 cwd>/dsh-motion-projects/<name>`，相对路径按会话工作目录解析，绝对路径优先。
工具出错**不崩溃**，返回 `{ ok: false, error: { code, message, issues?, hint? } }`；常见 `code`：`brief.invalid` / `plan.invalid` / `scene.missing` / `scene.contract` / `render.failed` / `review.failed`。按 code 修项目，不要改插件。

`motion_html_frames` 发现 scene 缺 `window.render` / `__ready` 或用禁止 API 时，失败返回里带 `issues`（静态审计明细）——照 `issues` 改 scene 代码，**不要改插件、不要绕过审计**。

`allowPartial: true` 只用于**短样本迭代**：当 `render` 用了 `frames`（如 `frames: 12`）时，review 必须加它，否则会因帧数/时长不足判 FAIL；这只是“样本预览”，**交付验收必须全片 render + 全片 review（不加 allowPartial）**。

---

## 0.5 需求门禁（硬门，不许跳过）

**写 scene、抽帧、渲染之前，必须过需求题（八题，只出帧时 7 题）+ 分阶段审批。**

### 题目

```text
motion_brief_questions({ project, briefText })
→ 观众 / 风格 / 是否要旁白 /（要旁白才问）字幕 / 背景音 / 时长 / 画幅 / 帧率
   - 第 3 题先问“要不要旁白”；
   - 选“不要旁白”：跳过字幕题，captions=none；但要问背景音；
   - 选“要旁白”：第 4 题才出现“要不要字幕”；
   - 背景音三选一：不要 / 我提供文件 / 自动配乐（CC0 曲库优先，离线合成垫兜底）；只出帧时不问；
   - 风格题含 Lemo top3 + “自定义风格…” + “让你决定”；选自定义时把用户描述写进 `styleText`；画幅含 4K；帧率含 auto
```

用 `ask_user_question` 把**全部适用题**交给用户：不要只问其中几题，也不要用推荐项替用户默认。字幕题只在旁白=要时出现。答案交给：

```text
motion_brief_approve({
  project, answers,
  confirmation: "<ask_user_question 的 id>"
})
```

`confirmation` 是硬性凭据；`requirements` approved 必须带。

### 阶段审批

`motion_brief_approve` 只落 requirements。按 mode 继续：

| mode | 阶段 |
|---|---|
| light | requirements → script_storyboard → look → start |
| standard | requirements → script → storyboard → look → delivery → start |
| full | requirements → script → storyboard → animatic → look → delivery → start |

用 `motion_approvals`：

```text
motion_approvals({ project, action:"check" })
motion_approvals({ project, action:"set", stage:"script_storyboard", status:"approved" })
motion_approvals({ project, action:"set", stage:"start", status:"approved", confirmation:"<qid>" })
```

- 未全部 approved：`motion_html_render` 返回 `approval.pending` / `approval.missing`；
- 没有 `APPROVALS.json` 或 requirements 未 approved：`motion_html_frames` 与 `motion_html_render` **都拒绝**，没有临时探索后门；
- 有账本但 requirements 不完整，frames 也拒绝；
- 改 requirements 会把下游阶段重置为 pending，旧确认作废；
- 拒绝/绕过写 `<project>/.dsh-motion/approvals.jsonl`。

CLI 兼容入口：

```bash
node scripts/plan-questions.mjs "需求" --json
node scripts/approvals.mjs init <project> --mode light
node scripts/approvals.mjs set <project> requirements approved --confirmation qid ...
node scripts/approvals.mjs check <project>
```

### 旁白与混音

选“要旁白”后：

1. 先照常 `motion_html_render` 出**静音底片**（画面）；
2. 写/改 `narration.json`（逐句 text/start）；
3. `motion_narrate` → `audio/<provider>/timing.json` + `captions.srt`；
4. `motion_audio_mix` → `master.wav`，并把音轨 mux 进底片：
   ```text
   motion_audio_mix({ project, video: "out/final.mp4", out: "out/final-narrated.mp4" })
   ```
5. `motion_review` / `motion_probe` 对带音轨成片再做终检；静音底片在要求旁白/BGM 的项目里会 FAIL。

- macOS 默认 `provider: "say"`（离线，Tingting）；edge-tts 需 Python `edge-tts`；
- 没有音频/字幕时不要承诺旁白；SRT 由 `motion_narrate` 生成，不是另写。
- 字幕烧录是 scene 内文字；`captions.srt` 是旁白字幕文件，二者不要混。
- 旁白和背景音是两条独立轨：`motion_audio_mix` 会同时读 `narration` 的 timing 和 `scenes.json` 的 `audio`；BGM 不依赖 `--cues`。

### 配乐与音效

`motion_html_render` 出的是**静音底片**，声音必须单独加。门禁的 `bgm` 答案决定背景音来源：

| 门禁答案 | 怎么落实 |
|---|---|
| `none` | 不写 `audio.bgm`；只做旁白/音效 |
| `file` | 让用户把文件放进 `<project>/bgm/`；写 `"bgm": { "src": "bgm/<文件名>", "gainDb": -20 }` |
| `auto`（默认） | **不用写 `audio.bgm`**：`motion_audio_mix` 会先读 `audio/bgm/selection.json`，没有就查 Openverse 的 CC0 曲目、下载并快照；离线或挑不到时自动生成合成垫 |
| `synth`（旧值） | 只要合成垫：跑 `node scripts/bed.mjs <project>`，或直接依赖 `mix` 的自动兜底 |

自动配乐的顺手命令（排查用）：

```bash
node scripts/music.mjs discover <project>   # 只看候选（不下载）
node scripts/music.mjs pick <project>       # 检索 + 下载 + 写 audio/bgm/selection.json
node scripts/music.mjs show <project>       # 看选中的曲目/许可/分数
```

- 插件**不内置曲目**：`selection.json` 只存在项目里，用户级缓存是可选加速（不可写也不影响交付）；
- 只收 CC0：免署名、可商用；选中后把来源/许可/sha256 写进 `selection.json`；
- 首次挑选需要联网（Openverse 免 key）；之后重跑直接用快照，不联网；
- 不满意就改门禁答案为 `file` 或手动换 `bgm/` 里的文件。

**校验是软的兜底**：`bgm=file` 但 `scenes.json` 没有 `audio.bgm.src` 时，`motion_audio_mix` 会直接报错；`auto`/`synth` 不会报错，会自动回退合成垫（`bed.mjs --preset calm|cute`，默认 calm）。

写 `audio` 的位置（字段见 `docs/plugin/SCHEMA.md`）：

```json
"audio": {
  "bpm": 120,
  "quantize": "beat",
  "bgm": {
    "src": "bgm/bed.mp3",
    "gainDb": -20,
    "seek": 12.0,
    "delay": 0,
    "duration": 15.0
  },
  "cues": [
    { "at": "hook:2.0", "src": "sfx/whoosh.wav", "gainDb": -10 },
    { "at": "reveal:end", "src": "sfx/riser.wav", "align": "end", "gainDb": -6 },
    { "at": "reveal:end", "src": "sfx/impact.wav", "gainDb": -4 },
    { "at": "data:0.4", "src": "sfx/tick.wav", "gainDb": -16, "repeat": { "every": 0.08, "count": 12 } }
  ]
}
```

BGM 时间语义：

- `bgm.seek`：从曲子第几秒开始取（曲内入点）；
- `bgm.delay`：音乐在成片第几秒才入场（时间线延后）；
- `bgm.duration`：从 `seek` 起最多取多长；
- 旧字段 `bgm.start` 等同于 `seek`，**不是** `delay`。

写法与电平（照这个来，不要自由发挥）：

- **转场**只放 whoosh/swish（-8~-12 dB）；**揭示**用 riser（`align:"end"`，尾音落在揭示帧）+ impact（-3~-6 dB）；**数据/计数**用 tick（-14~-18 dB，`repeat` 等间隔）；**不要每个 cut 都加音效**。
- BGM 比旁白低 18~22 dB（`gainDb: -20` 起）；有旁白时 `duck` 保持默认 true。
- `quantize` 默认 `beat`；BPM 90~120。全片 cue 数控制在 `时长/3` 以内（30s ≈ 10 条），多了会吵。
- 素材必须真实存在：放 `bgm/` 和 `sfx/` 目录；没有文件就不要写 `src`，先找 CC0（freesound / kenney）或问用户，**不要编造路径**。

流程：

1. 先 `motion_html_render` 出静音底片；
2. 按上表落实 bgm 音源（`auto` 什么都不用做；`file` 要等用户放文件；`synth` 可跑 `bed.mjs`）；
3. 写 `audio`（有旁白就同时写 `narration.json` 并 `motion_narrate`）；
4. `motion_audio_mix({ project })` —— 默认 `cues:true`，自动渲染 `audio/sfx/stem.wav`、带上 bgm 和已有旁白，混成 `audio/master.wav` 并 mux 成 `out/final-narrated.mp4`；
5. 看 `audio/sfx/cues.json` 的 `start/end` 是否落在预期位置（量化后会偏移到拍点），再 `motion_probe` 确认成片有音轨。

没有旁白也可以只做 bgm + 音效；`duration` 默认取 `plan.duration`。

---

## 1. 环境预检：先跑一次 `motion_doctor`

- 看 Node / FFmpeg / Chrome / 字体：`ready` 全为 true 才开工。
- Chrome 或 ffmpeg 缺失：**直接报阻塞**（缺什么、怎么装），不许用静态截图、占位视频或手写 REVIEW 顶替。
- 不要为了冒烟先渲染整片：写完**第一个 scene** 就用 `motion_html_frames` 抽 2–3 帧，那就是冒烟。

---

## 2. 项目结构（一次写对，后面零返工）

```text
<会话 cwd>/dsh-motion-projects/<slug>/
  brief.json          # 需求
  storyboard.json     # 分镜 + design tokens（本文定义的工作文档）
  plan.json           # 时间轴（工具校验）
  scenes.json         # scene 清单（工具校验）
  scenes/<id>/index.html   # 每个 scene 一个自包含 HTML
  APPROVALS.json      # 需求门禁：需求题确认后才允许出帧/渲染
  out/                # 工具写 frames / final.mp4
  REVIEW.md           # motion_review 写
```

- `slug` 用小写 kebab-case（`sky-blue`），`brief.id == slug == 目录名`。
- 项目建在**会话工作目录**下，不建在插件包内。
- 先定**每幕帧数**（整数），再换算秒：`duration = frames / fps`。15s@30fps = 450 帧，按 120/180/150 帧分成 4/6/5 秒，避免浮点误差。

### 2.1 `brief.json`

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
  "styleRefs": ["lemo/blueprint"],
  "notes": "不要出现卡通太阳；结论要落到散射波长"
}
```

规则：

- `duration` 4–600 秒整数（>120 秒建议分 chapter，失败可只重跑一章）；`fps` 1–120；`aspect` 取 `16:9` / `9:16` / `1:1` / `custom`；custom 时写 `width`/`height`（正偶数）；
- `contentType` 用英文短语：`science-explainer` / `explainer` / `data-story` / `title-sequence` / `how-to` 等；
- `styleRefs` 可选：Lemo id 或空数组；自定义风格写 `styleText`，不强制 Lemo；
- `mustInclude` 是**必须被画面讲到的点**（不是必须念出来的字）；`notes` 放禁令与约束。

### 2.2 `plan.json`（时间轴，工具会校验）

```json
{
  "schema": 1,
  "duration": 15,
  "fps": 30,
  "aspect": "16:9",
  "scenes": [
    { "id": "open",    "start": 0,  "duration": 4 },
    { "id": "develop", "start": 4,  "duration": 6 },
    { "id": "landing", "start": 10, "duration": 5 }
  ]
}
```

- `role` 是**完全可选的自由字符串**，不限定枚举，不要求 `title/point/close`，也不要求固定幕数或顺序；
- 唯一硬要求是时间线连续；画面怎么组织由需求决定；
- `start` 必须连续：`下一幕 start = 上一幕 start + 上一幕 duration`，第一幕 `start = 0`；
- `sum(duration) = duration ± 1 帧`（30fps 时 1 帧 = 0.0333s；别写 14.97 / 15.04）；
- scene `id` 用短英文（`open` / `develop` / `landing` 等），不要空格、大写；id 不承担叙事角色。

### 2.3 `scenes.json`（和 plan.json 一一对应）

```json
[
  { "id": "open",    "source": "scenes/open/index.html",    "start": 0,  "duration": 4 },
  { "id": "develop", "source": "scenes/develop/index.html", "start": 4,  "duration": 6 },
  { "id": "landing", "source": "scenes/landing/index.html", "start": 10, "duration": 5 }
]
```

`id` / `start` / `duration` 和 `plan.json` **逐字段一致**；`role` 可选；`source` 相对项目根、文件必须真实存在。

### 2.4 `storyboard.json`（工作文档：工具不校验，但必须和 plan/scenes 一致）

它是**可选的画面清单**；工具不读它。只有用户要求统一风格时，才把 tokens 写进 `design` 并跨幕引用；没要求时不强制。

```json
{
  "schema": 1,
  "subject": "为什么天空是蓝的",
  "styleRefs": ["lemo/blueprint"],
  "attribution": "Style references: Lemo-Opuscar / blueprint (CC-BY-NC-4.0, non-commercial)",
  "design": {
    "palette": { "bg": "#F2EFE8", "ink": "#141414", "muted": "#5F5F5F", "accent": "#C8321E" },
    "type": {
      "title": "700 132px \"PingFang SC\", \"Noto Sans SC\", \"Helvetica Neue\", sans-serif",
      "body":  "400 44px \"PingFang SC\", \"Noto Sans SC\", \"Helvetica Neue\", sans-serif",
      "label": "600 26px ui-monospace, \"SF Mono\", Menlo, monospace"
    },
    "space": { "safePx": 96, "titleBaseline": 560 },
    "motion": { "ease": "easeOutCubic", "beat": 0.35 },
    "texture": { "grain": 0.06, "vignette": 0.04 }
  },
  "scenes": [
    {
      "id": "open",
      "start": 0,
      "duration": 4,
      "intent": "先让视觉系统/问题自己动起来，标题只是旁白式小字，不做封面",
      "content": { "kicker": "SCENE 01 · HOOK", "title": "把核心命题写成一句话", "lead": "一句可以被画面证明的话" },
      "visual": "网格/结构线先出现，主体图形从左生长；标题左对齐、小字号，叠在运动画面上",
      "firstFrame": "首帧不是空画布；具体构图/标题大小由需求和风格决定，不做默认审美规定",
      "motionBeats": [
        { "at": 0.0, "what": "网格与结构线起笔；标题已作为小字出现" },
        { "at": 0.5, "what": "主体图形生长/推进，标题不抢焦点" },
        { "at": 1.6, "what": "结构线完成，问题被视觉化" }
      ],
      "transition": "cut"
    }
  ]
}
```

每幕至少要写清：**intent（这一幕要观众记住什么）**、**content（真实文案）**、**visual（构图语法）**、**firstFrame（t=0 时已有什么）**、**motionBeats（按本幕局部时间的拍点）**、**transition**。

---

## 3. 选风格：Lemo 候选 / 自定义描述 / 让你决定

### 3.1 搜索与选型

1. 用题材关键词搜两次（英文 + 中文）：

   ```text
   motion_library({ query: "blueprint diagram 蓝图 图解", limit: 8 })
   ```

   返回 `results[]`：`id` / `slug` / `name` / `nameZh` / `category` / `demoTitle` / `score` / `reasons` / `reference`（`styleUrl` = STYLE.md 原始 URL、`demoEntry`、`cached`、`localStylePath`）。
   空 query 只返回 `categories` + `needsInput: true`——**没有默认风格，必须自己按需求选**。
   也可以直读 `v2/library/lemo/index.json`（schema 1，99 项，字段 id/slug/name/nameZh/category/demoTitle/folder/demoEntry/source/license）。相同题材多搜几个同义词再定。

2. 如果用户选自定义：把 `styleText` 原文作为视觉需求，不要强行映射到 Lemo；如果选 Lemo：可选 1 个主参考，辅助数量由项目决定，不强制上限。

3. 选型参照（按题材找类别，不要按 demo 名硬套）：

   | 题材 | 优先类别 | 可考虑 id |
   |---|---|---|
   | 结构/关系/原理图 | Line Diagrams | `lemo/blueprint`、`lemo/precise-mechanism`、`lemo/iso-infographic` |
   | 文字驱动/概念宣言 | Graphic & Type | `lemo/swiss-motion`、`lemo/art-deco`、`lemo/pictogram-motion` |
   | 数据/地图/转乘 | Data & Maps | `lemo/dataviz`、`lemo/transit-map`、`lemo/map-explainer` |
   | 自然/光/粒子 | Light & Lines | `lemo/flow-field`、`lemo/oscilloscope-math`、`lemo/firefly-pointillism` |
   | 科技/暗色/界面 | Screens & Interfaces | `lemo/dark-keynote`、`lemo/ascii-crt`、`lemo/hologram-hud` |
   | 历史/证据/档案 | Instruments & Evidence | `lemo/archive-lighttable`、`lemo/briefing-board`、`lemo/satellite-briefing` |
   | 印刷/版画/海报 | Print & Printmaking | `lemo/risograph`、`lemo/engraving`、`lemo/silkscreen-poster` |

4. 把 `id` 写进 `brief.json.styleRefs`。

### 3.2 读风格语法（有就多读，没有就转译）

按可得性从高到低：

1. **本地风格目录**：`reference.localStylePath`（或 `v2/library/lemo/<slug>/`、`~/.cache/dsh-motion/lemo/<slug>/`）存在时，读其中的 `STYLE.md` / `tokens.json` / `preview.png`——这是最准的。
2. **STYLE.md 文本**：`reference.styleUrl` 指向风格包的 STYLE.md。可用 `web_fetch` 读它，只提取“色 / 字 / 材质 / 构图 / 运动”语法；**不要** `web_fetch` `demoEntry`，不要下载任何 demo 资源，不要截图 demo 当素材。
3. **只有索引**：用 `nameZh` / `category` / `demoTitle` + 通用风格知识转译（做法见 [motion-style](../motion-style/SKILL.md)）。

- 只看**语法**，不看**内容**：色、字、材质、构图密度、运动动词可以借；demo 的文案、分镜、标志性画面、像素级布局不能抄。
- 一条可执行的判断：如果把你片子的标题换成其他文字后，画面仍然像你自己的片，才算转译成功；如果像 demo 截帧，就是抄。

### 3.3 license 必做

- Lemo-Opuscar：**风格/文档 CC-BY-NC-4.0（非商业），代码 MIT**。
- 成品里保留 attribution（`storyboard.json.attribution`，需要时进片尾 / REVIEW.md）。
- 商业项目不要套 CC-BY-NC 风格素材；风格语法可以学，但不要搬运受版权保护的具体表达。

---

## 4. 可选：需要统一风格时才做 tokens

**默认不做 tokens，也不规定任何视觉配额。**

只有用户明确要求“系列统一 / 品牌一致 / 多幕不能漂”时，才可以建立共享设计变量：

```json
{
  "design": {
    "colors": {},
    "type": {},
    "space": {},
    "motion": {},
    "texture": {},
    "signature": {}
  }
}
```

- 字段和数量由项目决定；不要求 3–5 色、不要求唯一 accent、不要求固定字号层级；
- 不要求一个版式母题、一种材质、2–3 个运动动词；
- scene 可以引用 tokens，也可以不引用；
- 风格来源可以是 Lemo、品牌规范、参考作品、用户自由描述；
- 如果用户没要求统一，直接按需求设计，不要为了“像系列片”强行收敛。

---

## 5. Scene 契约（硬性，逐条照做）

每个 `scenes/<id>/index.html` 是一个**能被确定性逐帧驱动的页面**。

| # | 契约 | 具体要求 |
|---|---|---|
| 1 | 视口 | 16:9 → 1920×1080；9:16 → 1080×1920；1:1 → 1080×1080。`html,body{margin:0;width:100%;height:100%;overflow:hidden;background:<底色>}`，不要滚动条 |
| 2 | 就绪 | `window.__ready = true` 在**首帧画完之后**设置；host 等 `__ready` 再调 `window.render(t)` |
| 3 | 渲染 | `window.render(t)` 的 `t` 是**本 scene 的局部秒**（从本幕开始算，`0 ≤ t ≤ duration`，可能带 ±1 帧误差）；同 t 必须同帧 |
| 4 | 纯函数 | 无 `Date.now` / `performance.now` / `new Date` / `Math.random` / `fetch` / XHR / WebSocket / 远程字体图片。要随机就用固定种子 PRNG（见下） |
| 5 | 无 CSS 动画 | 不能有 `transition` / `animation` / `@keyframes`：所有变化由 `t` 算出来。静态 `transform` / `filter` / `mask` 可用 |
| 6 | 首帧非空 | `t=0` 必须已能看到本幕核心内容（标题 / 主图 / 结论之一），不是空画布、骨架屏、纯底 |
| 7 | 边界 | `t` 先 clamp 到 `[0, duration]`；`t=0` 与 `t=duration` 都要是有效画面 |
| 8 | 安全区 | 可读内容离边 ≥ 5%（1920×1080 → 96px；1080 宽 → 54px）。满版图形可出血，文字不行 |
| 9 | 字体 | 只用系统字体栈：`PingFang SC` / `Noto Sans CJK SC` / `Source Han Sans` / `Helvetica Neue` / `Georgia`（公式）/ `ui-monospace`。不引 webfont；中文不用 200/300 字重的小字号 |
| 10 | 资源 | 图片/纹理用项目内相对路径（`scenes/<id>/assets/...`）或 canvas 现画；不引用 `http(s)://` |
| 11 | 审计（可选） | `window.__audit()` 返回 `{ texts: [{ text, box:{x,y,w,h}, fontSize, color, bg }] }`，静态审计压字/出画/字号时很有用 |
| 12 | 自包含 | 一个 scene 一个文件，`<style>` / `<script>` 内联；跨幕 token 从 `storyboard.design` 抄**同一组值**，不要每幕各发明一套 |

固定种子 PRNG（需要“随机感”时用它，别用 `Math.random`）：

```js
// mulberry32：同一 seed 永远同一序列，逐帧可复现
function prng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
```

> 注意：用 PRNG 预生成**静态**粒子/纹理数组（在加载时算一次），`render(t)` 里只按 t 取位置；不要在 `render(t)` 里重新抽随机数。

---

## 6. 最小技术契约（不是画面模板）

只演示「一个 HTML 页面如何被确定性驱动」，不规定构图、颜色、字号或标题。

```html
<canvas id="stage" width="1920" height="1080"></canvas>
<script>
  const canvas = document.getElementById('stage')
  const ctx = canvas.getContext('2d')

  window.render = (t) => {
    const time = Math.max(0, Number(t) || 0)
    // 在这里按 time 画你的画面；下面只是避免首帧空白的最简示例。
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, 1920, 1080)
  }

  window.render(0)       // 先画首帧
  window.__ready = true  // 首帧完成后再置 ready
</script>
```

技术约束见 §5；画面长什么样由需求决定。

---

## 7. 工作流：写 → 抽帧 → 修 → 渲染 → 评审

1. **最小闭环先跑通（单幕版）**：把 `brief.duration` 临时写成 4、`plan.json` / `scenes.json` 只留 `hook` 这一幕，示例保存为 `scenes/hook/index.html`，立刻调

   ```text
   motion_html_frames({ project: "<slug>", times: ["0", "1.5", "3.9"] })
   ```

   出图正常后，再扩成完整分幕（重写 brief.duration、plan、scenes，补齐所有 scene 文件）。**不要只写一幕却让 plan/scenes 指向三幕**——缺文件直接报 `scene.missing`。

   `times` 的写法：`"1.5"` = 全片绝对秒；`"hook:1.5"` = 在 hook 幕内取局部 1.5s；`"end"` / `"hook:end"` = 片尾 / 该幕尾帧；省略则每幕抽一张中段帧。返回的 `captures` 会标明每个文件对应的 scene 与时间，以它为准。无论哪种写法，`window.render(t)` 收到的都是**本 scene 的局部 t**，换算由工具做。

2. **必须真的看图**：返回 `frames[]`（绝对 PNG 路径）和 `audit.issues`（code/severity/message/scene），用 `read_image` 逐张看。至少每幕看 **首帧 + 中段 + 尾帧**；快节奏段落每 0.5–1s 补一帧。检查 `issues[]` 里的契约问题（缺 `render` / 命中 `Date.now` / 首帧空等）。
3. **修**：只改 scene / 分镜 / plan，重抽**同一组** `times` 对比；一次只改一类问题（先 P0 出画/空白，再 P1 节奏，再 P2 打磨）。
4. **全 scene 就绪后**：

   ```text
   motion_html_render({ project: "<slug>" })        // → <project>/out/*.mp4 + probe
   motion_review({ project: "<slug>" })             // → REVIEW.md + review.json + verdict
   ```

   需要逐帧空镜/CFR 自检时再 `motion_probe({ video: "<project>/out/final.mp4" })`（或直接看 render 返回的 `probe`；`sampleFps` 可降低逐帧扫描帧率）。

   如果这一轮只渲了短样本（`motion_html_render({ frames: 12 })`），review 要写成 `motion_review({ project: "<slug>", allowPartial: true })`，否则会因帧数/时长不足判 FAIL；**`allowPartial` 只配短样本迭代，交付前必须全片 render + 全片 review（不带 allowPartial）**。短样本 review 通过 ≠ 交付通过。

   **草稿档 vs 交付档（只影响体积/质量，不提速）**：`motion_html_render` 的 `quality` 默认 94——草稿/短样本用 80–85 大约省 8–14% 渲染时间，交付前用 90+ 重渲；`crf` 默认 18——交付保持 18，草稿/上传副本用 20–22 可让文件小约 25–43%（墙钟不变）；**不要改 x264 preset 来提速**——编码与抓帧重叠、余量很大，实测墙钟差 <1%，同 CRF 下更快的 preset 通常还会让文件更大。
5. **`verdict` 为 `FAIL` 不许交付**：`verdict` 分 `PASS` / `WARN` / `FAIL`（见 [motion-review](../motion-review/SKILL.md)）。`FAIL` = 有 P0，读 `REVIEW.md` 的 issue（scene + t + 现象），回到对应 scene 修，重抽帧 → 重渲染；`WARN` = 无 P0 但有 P1，逐条修掉或书面接受后才能交。**不许改 REVIEW.md 强行通过**。
6. 数学/公式内容：v4 **没有公式校验工具**（`formula_check` 未注册，别调用）。写进画面前的每个恒等式自己验证：左右两边独立化简/代入数值，确认相等；推导过程记进 `storyboard.json` 的 `content`，画面只放结论。宁可不放公式，也不要放一个没验过的式子。

---

## 8. 常见失败 → 修法

| 现象 | 原因 | 修法 |
|---|---|---|
| 首帧空白 / 抽帧全灰 | `__ready` 已置但 `render(0)` 还没画，或首帧本来就空 | 加载时先 `render(0)`，再 `__ready=true`；首帧必须有核心内容 |
| 中间帧忽然黑一下 | 某段 `t` 区间没画 / clear 后提前 return | `render(t)` 保证任何 t 都有完整画面；分支提前 return 前先铺底和常驻元素 |
| 时长/帧率对不上 | `plan.duration` 与 `sum(scenes.duration)` 差 >1 帧；用了 14.97 这种浮点 | 用整数帧反推秒；三处（`brief.json`/plan/scenes.json）对齐 |
| 文字压字 / 出画 | 版式没算安全区，长文案溢出 | 标题单行 ≤ ~14 字；正文按安全区宽度换行；长文拆幕 |
| 字太小/发虚 | 字号低于 26px，或中文用细字重 | 标题 96–160px、正文 40–56px、caption ≥26px；中文字重 ≥500 |
| 风格跑偏（仅当用户要求统一） | 每幕自己写了一套色/字 | 从 `storyboard.design` 取 tokens；没要求统一时不判这条 |
| 渲染报 scene.contract | 页面没有 `window.render` / `__ready` / 用了禁止 API | 跑一次静态审计输出，按 errors 修；不要改插件 |
| 字体回退成默认 | 引了 webfont 或写了本机没有的字体 | 只用 §5.9 的系统字体栈 |
| 改了库才能跑 | 动了 v2/library、lib、test/fixtures | 回滚；项目必须只靠自己的 scene 成立 |

---

## 9. 完成前自检（12 条全过再交付）

- [ ] `brief.json` / `plan.json` / `scenes.json` / `storyboard.json` 齐全且 id/role/start/duration 一致；
- [ ] `sum(duration)` 与 `brief.duration` 相差 ≤1 帧；fps / aspect 与 `brief.json` 一致；
- [ ] 每个 scene HTML 暴露 `window.__ready` + `window.render(t)`，局部时间从 0 开始；
- [ ] 无 `Date.now` / `Math.random` / 网络 / CSS transition / `@keyframes`；
- [ ] 每个 scene 的 `t=0` 首帧都有核心内容（不是空白/骨架）；
- [ ] 文字都在安全区内，无压字、无出画，最小字号 ≥26px；
- [ ] 每幕至少有 1 个动作拍子，全片节奏不是匀速淡入；
- [ ] 如果用户要求统一风格：tokens 在 storyboard 记录，并跨幕引用；没要求则不检查视觉配额；
- [ ] 没有复制 Lemo demo 内容，没有 route / templates / manimgx / scaffold 依赖；
- [ ] `motion_html_frames` 真实看过帧（不是只看代码）；
- [ ] `motion_html_render` 全片出 `out/*.mp4`，`motion_review`（**全片、未加 `allowPartial`**）写 `REVIEW.md`：`verdict=PASS`（或 `WARN` 且 P1 已逐条接受）；
- [ ] 交付渲染用的是交付档（`quality ≥90`、`crf` 18；草稿档的 80–85 / 20–22 不作为交付）；
- [ ] attribution 已写入 storyboard / REVIEW。

任一不过：回对应 § 修，不要交付“差不多”。
