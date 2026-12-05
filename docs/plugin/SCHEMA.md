# motion plugin v4 · schema（历史中文笔记 · Legacy Chinese notes）

> **Legacy Chinese notes.** This page is an early Chinese schema note kept for historical
> reference. It is not the authoritative field reference: the English
> [docs/en/SCHEMA.md](../en/SCHEMA.md) is canonical, and the implementation in `lib/html/project.js`
> and `scripts/lib/cues.mjs` decides what is accepted.
>
> **历史参考。** 本页是早期中文 schema 笔记，仅作历史参考；权威字段参考是英文版
> [docs/en/SCHEMA.md](../en/SCHEMA.md)，实际行为以代码为准。

> 本文面向开发者。`brief.json` 是保存创作需求的文件名，正文称“需求”；工具名与字段名保留英文标识。

## Brief

必填：`schema,id,subject,contentType,audience,language,duration,fps,aspect`。
可选：`tone,mustInclude,styleRefs,notes,delivery,captions,narration,style,styleText,bgm`。

`bgm` 是门禁第 5 题的结果：`none` / `file`（用户提供，放 `bgm/`）/ `auto`（自动检索 Openverse 的 CC0 曲目并快照；离线或失败时用合成垫）。`synth` 是旧值，等价于"只要合成垫"。
`bgm=file` 时，`motion_audio_mix` 要求 `scenes.json` 里有 `audio.bgm`，否则报错；`auto`/`synth` 会自动产出音源。
`aspect`：16:9 / 9:16 / 1:1 / custom；custom 时用 `width`/`height`（正偶数，如 2560×1080）。`duration`：4–600 秒（超过 120 秒建议按 chapter 分段渲染）。

## Plan

`schema:1, duration, fps, aspect, scenes[]`。
每个 scene：`id,start,duration`；`source` 由 scenes.json 提供。`role` 是可选自由字符串；不限定枚举，也不强制 title/point/close；缺失时按 scene 显示。
`start` 连续，`sum(duration)=duration ±1 帧。

## Scenes

数组：`id,source,start,duration`；`role` 可选自由字符串；source 相对项目根。
每个 source 必须是 HTML 文件，页面暴露 `window.__ready` + `window.render(t)`。

## Audio（可选）

`scenes.json` 写成 `{scenes:[...], audio:{...}}` 时，audio 段只影响 `motion_audio_mix`，不参与画面渲染；数组写法表示没有音频。

```json
"audio": {
  "bpm": 120,
  "quantize": "beat",
  "offset": 0,
  "bgm": { "src": "bgm/bed.mp3", "gainDb": -20, "loop": true, "duck": true, "seek": 12.0, "delay": 0, "duration": 15.0, "fadeIn": 0.6, "fadeOut": 1.2 },
  "cues": [
    { "at": "hook:0", "src": "sfx/riser.wav", "align": "end", "gainDb": -6 },
    { "at": "hook:2.0", "src": "sfx/impact.wav", "gainDb": -3 },
    { "at": "data:0.6", "src": "sfx/tick.wav", "gainDb": -14, "repeat": { "every": 0.08, "count": 12 } }
  ]
}
```

| 字段 | 说明 |
|---|---|
| `bpm` | 拍/分钟。`quantize` 需要它；120 BPM = 每拍 0.5s |
| `quantize` | `beat`(1 拍) / `half-beat`(0.5) / `quarter`(0.25) / `bar`(4) / `off` / 直接给拍数；`offset` 是网格原点（秒） |
| `bgm.src` | 相对项目根的音乐文件；短了循环铺满 |
| `bgm.seek` | **曲内入点**（秒）；从音乐第 N 秒开始取。旧字段 `start` 同义，**不是时间线延后**。 |
| `bgm.delay` | **时间线延后**（秒）；默认 0；音乐从第 N 秒才入场。 |
| `bgm.duration` | 从 `seek` 起最多取这么长（秒）；短了按 `loop` 决定循环/补静音。 |
| `bgm.gainDb` | 叠加增益（dB）。给了就是绝对增益；不给则自动对齐旁白电平（-18 dB，无旁白时保持原电平） |
| `bgm.duck` | 旁白出现时是否压中高频（默认 true） |
| `cues[].at` | 数字秒 / `"scene:1.5"` / `"scene:end"` / `"start"` / `"end"` |
| `cues[].align` | `start`（默认）或 `end`：`end` 让素材尾部落在 `at` 上，riser 用这个 |
| `cues[].gainDb` | 单条增益，默认 0 |
| `cues[].fadeIn/fadeOut` | 秒，默认 8ms / 12ms（防爆音）；不会超过素材长度 |
| `cues[].trim` / `duration` | 裁掉头部 / 只取这么长（秒） |
| `cues[].snap` | 覆盖全局 `quantize`；`"off"` 关闭 |
| `cues[].repeat` | `{ every, count }` 或 `{ every, until }`（`until` 用同样锚点语法），最多展开 200 条 |

卡点规则：量化只作用在**命中点**上。`align:"end"` 的 riser 先吸附命中点到拍，再按素材时长反推起点；起点早于 0s 会裁头，整条在 0s 之前则跳过并告警。

产物：`audio/sfx/stem.wav`（整片长度）+ `audio/sfx/cues.json`（落位结果）；混音写 `audio/master.wav`（-14 LUFS / -1 dBTP / 48k 24-bit），mux 默认 `out/final-narrated.mp4`。

## 自动配乐（bgm=auto）

`motion_audio_mix` 始终读取 `audio.bgm`；`--cues` 只控制是否额外渲染 `audio.cues` 音效层。
`motion_audio_mix` 在 `audio.bgm` 缺失时按顺序解析：

```text
audio/bgm/selection.json（有效快照） → 用户级 library → Openverse 检索（CC0 / Freesound）
  → 下载 + sha256 → 写 selection.json → 失败则 audio/bgm/bed.wav（合成垫，`--preset calm|cute`）
```

`selection.json` 记录 `id / title / creator / license / licenseUrl / sourceUrl / landingUrl / duration / file / sha256 / score / query`。
插件不内置曲目；用户级缓存位于 `~/.dsh/cache/dsh-motion/music/library.json`，不可写时自动跳过。

## Tool results

```json
{
  "ok": true,
  "project": "sky-blue",
  "frames": ["out/frames/title/frame-000001.png"],
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "issues": []
}
```

## Errors

`brief.invalid` / `plan.invalid` / `scene.missing` / `scene.contract` / `render.failed` / `review.failed`。
