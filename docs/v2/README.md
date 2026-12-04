# v2 · Lemo 风格参考库（可选）

v2 不是当前插件主渲染器。当前主路径是 **v4**：

```text
lib/index.js + lib/html/*
Agent 写 HTML/Canvas scene
Chrome JPEG → ffmpeg image2pipe 直出
```

v2 只保留：

- `v2/library/lemo/index.json`：99 个 Lemo 风格索引（名称/中文/分类/来源）；
- `v2/bin/video.mjs`：可选的 Lemo 风格参考命令（list/search/fetch/render）；
- `v2/src/render/*`：v4 复用的 Chrome/ffmpeg 底层。

demo 不存仓库，`fetch` 到 `~/.cache/dsh-motion/lemo`。
v2 的旧计划/模块文档已归档，不再代表当前产品。
