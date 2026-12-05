# Architecture · v4 agent-scene + JPEG direct render

插件面向 **DSH agent**：agent 为每个需求写全新的 HTML/Canvas scene；
插件负责契约校验、抽帧、确定性渲染、成片审计。没有固定 demo、没有 route 目录、没有场景模板库。

```text
用户需求
   │
   ▼
DSH agent（模型）· skills/motion-director
   ├─ motion_library        读 v2/library/lemo/index.json（风格参考索引，不含 demo）
   ├─ motion_brief_questions / approve：固定八题 → APPROVALS.json（硬门）
   ├─ 写 brief.json、storyboard、plan、scenes + scenes/<id>/index.html
   ▼
motion_html_frames
   lib/html/project.js   解析/校验项目
   lib/html/audit.js     静态契约 + 抽样 PNG 审计
   lib/html/render.js    Chrome CDP → PNG（只用于看帧）
   ▼
motion_html_render
   lib/html/render.js    Chrome captureBuffer(JPEG)
                         → ffmpeg image2pipe
                         → H.264 / yuv420p / faststart
                         → 单个 out/final.mp4
   ▼
motion_probe / motion_review
   lib/html/render.js    probe/blank
   lib/html/review.js    probe + plan/scene 一致性 → REVIEW.md + review.json
```

## lib/html 模块

| 模块 | 职责 | 边界 |
|---|---|---|
| `lib/index.js` | 注册 `motion_*` 工具；参数 schema | 不含渲染逻辑；不依赖 Python |
| `lib/html/doctor.js` | Node、Chrome、ffmpeg、中文字体、Lemo 索引 | 只报告，不安装 |
| `lib/html/library.js` | 读 Lemo 索引，关键词/标签 top N + reasons | 只读索引，不下载 demo |
| `lib/html/project.js` | 解析/校验 brief.json、plan、scenes、source、时间线 | 只校验，不改项目 |
| `lib/html/brief-gate.js` | 固定八题、`APPROVALS.json`、`requireApproval` 硬门 | 不替用户做选择 |
| `lib/html/render.js` | 抽帧 PNG；整片 JPEG→ffmpeg 直出；probe | 不关心画面美学 |
| `lib/html/audit.js` | 静态检查 `__ready`/`render(t)`/禁时钟/随机/网络 | 不评审美分 |
| `lib/html/review.js` | probe/空镜/首帧/一致性 → `REVIEW.md` | 不打 10 分制 |
| `lib/html/errors.js` | `MotionError` + 错误码 | 只做错误建模 |

底层复用：

```text
v2/src/render/browser.mjs    Chrome 查找 + CDP；captureBuffer(JPEG)
v2/src/render/stream.mjs     JPEG Buffer → ffmpeg image2pipe（直出核心）
v2/src/render/html.mjs       静态服务
v2/src/render/probe.mjs      ffprobe + 空镜
v2/library/lemo/index.json   99 个 Lemo 风格参考（只读）
```

## scene 契约

每个 scene 是独立 HTML 页面：

```html
<!doctype html>
<meta charset="utf-8" />
<script>
  window.__ready = true
  window.render = (t) => { ... } // t 局部时间，纯函数
  // 可选：window.__audit()
</script>
```

硬性要求：

1. 同一 `t` 同一帧；禁 `Date.now` / `Math.random` / 网络 / 时钟驱动 CSS transition；
2. 首帧非空；
3. 文字不出画、不压字；
4. 字体/图片本地化；
5. 可选 `window.__audit()`。

## 直出管线

```text
scene HTTP 页面
  → Chrome CDP
  → 每帧 window.render(t)
  → Page.captureScreenshot(format:jpeg, quality:94)
  → JPEG Buffer
  → ffmpeg stdin: -f image2pipe -vcodec mjpeg -framerate fps
  → libx264 CRF18 yuv420p faststart
  → out/final.mp4
```

- **不写逐帧 PNG**；
- **不生成 per-scene mp4**；
- **不 concat**；
- 失败删除半成品 mp4；
- `motion_html_frames` 是唯一会写 PNG 的工具（用于看帧），不自动删除。

## 声音管线

画面永远静音（`-an` 是有意的）；声音是独立的后加层：

```text
`brief.json` 的 `bgm=auto` → scripts/music.mjs → Openverse CC0 检索 → audio/bgm/track.* + selection.json
  （失败）→ scripts/bed.mjs → audio/bgm/bed.wav（确定性氛围垫）
scenes.json audio{bpm,quantize,bgm,cues}
  → scripts/lib/cues.mjs   锚点解析（scene:秒 / scene:end）+ BPM 量化 + align=end 落位
  → scripts/lib/sfx.mjs    ffmpeg: anullsrc 定长 + adelay 各自落位 + amix
  → audio/sfx/stem.wav + audio/sfx/cues.json

narration.json
  → scripts/narrate.mjs    TTS → audio/<provider>/timing.json + captions.srt

audio/sfx + timing + bgm
  → scripts/mix.mjs        mix_audio.py：人声 + bgm（RMS 对齐 + ducking）+ sfx（不 duck）
  → audio/master.wav       loudnorm 两遍 → -14 LUFS / -1 dBTP / 48k 24-bit
  → ffmpeg mux             → out/final-narrated.mp4
```

- `cues` 的量化只作用在命中点：`align:"end"` 的 riser 尾音吸附到拍，起点由素材时长反推；
- 无旁白时 `mix.mjs` 用 `plan.duration` 定长，照样出 bgm + 音效；
- `motion_probe` 会报音轨（codec / 采样率 / 声道 / 与画面的 drift）；
- `bgm=file` 且没有 `audio.bgm` 时 `mix.mjs` 报错；`bgm=auto` 自动检索并快照，失败回退合成垫；插件不内置曲目。

## 项目契约

```text
dsh-motion-projects/<slug>/
  brief.json
  storyboard.json
  plan.json
  scenes.json
  scenes/<id>/index.html
  APPROVALS.json    # 需求题确认后才允许出帧/渲染
  out/
  REVIEW.md
```

- `plan.scenes[].start` 连续，`sum(duration)=duration ±1 帧`；
- `scenes[].source` 相对项目根且存在；
- `role` 是可选自由字符串，不限定枚举，不强制 title/point/close；
- 完整字段见 `docs/plugin/SCHEMA.md`。

## 工具边界

| 是 | 不是 |
|---|---|
| 校验 agent 写的项目、执行需求门禁 | 替 agent 生成内容/文案；替用户答题 |
| 确定性抽帧/直出/审计 | 播放预置 demo 当成品 |
| 用 Lemo 索引提供风格参考 | 下载/打包 Lemo demo |
| 报告空镜/帧率/首帧/一致性 | 10 分制审美评分 |
| 失败返回明确错误码 | 固定模板/route 兜底 |

旧 `routes/`、`templates/`、`python/motionkit/`、`library/`、`blocks/` 不在运行路径。
