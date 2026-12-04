# Third-party notices

本包自身代码以 MIT 发布（见 `LICENSE`）。以下第三方内容**不作为本包的一部分分发**：

## Lemo-Opuscar（仅风格参考）

- 来源：https://github.com/lemomo-ai/lemo-opuscar
- 本项目只读取其风格索引/风格文档（STYLE.md、tokens、preview 链接）作为 **agent 写场景时的风格参考**；
  不下载、不缓存、不打包任何 Lemo demo 页面或成片，仓库内也不存放 demo。
- Lemo 风格文档为 CC BY-NC 4.0、代码为 MIT；本项目为非商业开源项目。
  如下游商用，需自行取得 Lemo 授权，并遵守 CC BY-NC 条款。
- `motion_library` 返回的参考条目会保留来源与许可字段；生成成片如需署名，按参考条目的来源标注。

## Chrome / Chromium（不打包）

- 渲染由本机已安装的 Google Chrome / Chromium（或 Playwright headless shell）完成；
- 浏览器二进制及其许可不随本包分发，需用户自行安装并遵守其许可。

## FFmpeg（不打包）

- 编码与检测调用本机 `ffmpeg` / `ffprobe`；FFmpeg 按其构建的 LGPL/GPL 条件分发；
- 本包不包含 FFmpeg 二进制，需用户自行安装。

## 字体（不打包）

- 渲染使用本机系统字体（如 PingFang / Noto Sans CJK）；本包不附带字体文件。
- 成片输出如使用系统字体，需遵守对应字体的嵌入/分发许可。
