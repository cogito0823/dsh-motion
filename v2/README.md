# dsh-motion v2 · 可选 Lemo 风格参考库

**不是当前主渲染器。** 当前插件主路径是 v4：Agent 写 HTML/Canvas scene，`motion_html_render` 用 JPEG→ffmpeg 直出。
v2 只保留 Lemo 99 风格索引和可选参考命令，用于给 v4 的 `motion_library` 提供风格参考。

```bash
node v2/bin/video.mjs list --json
node v2/bin/video.mjs search "blueprint"
node v2/bin/video.mjs fetch blueprint
node v2/bin/video.mjs render blueprint --duration 8
node v2/test/run-all.mjs
```

## 成片

| 文件 | 风格 | 规格 |
|---|---|---|
| [lemo-blueprint-8s.mp4](showcase/lemo-blueprint-8s.mp4) | `lemo/blueprint` | 8s / 1920×1080 / 240 帧 |
| [lemo-ascii-crt-6s.mp4](showcase/lemo-ascii-crt-6s.mp4) | `lemo/ascii-crt` | 6s / 1920×1080 / 180 帧 |
| [lemo-art-deco-6s.mp4](showcase/lemo-art-deco-6s.mp4) | `lemo/art-deco` | 6s / 1920×1080 / 180 帧 |

三条来自 Lemo demo 的**可选参考渲染**（demo 在用户缓存，不在仓库）；v2 不是当前插件主路径。

## 库

`v2/library/lemo/index.json`：99 个 Lemo 风格（名称/中文/分类/demo/source/license）。
**demo 不存仓库**；首次 `fetch <slug>` 拉取到 `~/.cache/dsh-motion/lemo/<slug>/`（可用 `DSH_MOTION_LEMO_CACHE` 覆盖），之后直接 `render`。
3 条 showcase 是已渲染产物，不依赖仓库里的 demo。

## 设计

- [v2 说明](../docs/v2/README.md)
- 主插件：[README](../README.md) · [ARCHITECTURE](../ARCHITECTURE.md)
