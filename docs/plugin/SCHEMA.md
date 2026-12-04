# motion plugin v4 · schema

## Brief

必填：`schema,id,subject,contentType,audience,language,duration,fps,aspect`。
可选：`tone,mustInclude,styleRefs,notes`。
`aspect`：16:9 / 9:16 / 1:1。`duration`：4–600 秒（超过 120 秒建议按 chapter 分段渲染）。

## Plan

`schema:1, duration, fps, aspect, scenes[]`。
每个 scene：`id,role,start,duration`；role ∈ title|point|proof|statement|close。
`start` 连续，`sum(duration)=duration ±1 帧。

## Scenes

数组：`id,role,source,start,duration`；source 相对项目根。
每个 source 必须是 HTML 文件，页面暴露 `window.__ready` + `window.render(t)`。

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
