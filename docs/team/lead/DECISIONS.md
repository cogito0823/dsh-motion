# Lead · DECISIONS

## D-001 没有 HyperFrames CLI，P0 用 Chrome headless

- 问题：`npx --no-install hyperframes` 因 npm cache EPERM 失败；本机没有可用 HF CLI。
- 选项：A 等 HF 安装；B 只做 manimgx；C 自包含 HTML/CSS + Chrome 渲染，保持 HF-compatible 契约。
- 选择：C。
- 理由：前端审美的核心是 HTML/CSS；Chrome 已可用；契约按 `data-clip/data-start/data-duration` 写，未来可替换成 HF timeline。
- 影响：`design.json` 的 `composition` 用 `html`；`hf` 作为未来别名；文档明确这是 fallback，不假装用了 HF。

## D-002 P0 只做一条 route

- 问题：v2 规划 10 条 route，全部实现会拖延且无法验证。
- 选择：只做 `editorial-swiss` + 3 blocks + 一个 15s showcase。
- 理由：先证明“HTML 合成 + route + tokens + check/snapshot”能打掉 PPT 感；P1 再铺量。

## D-003 采用共享任务板 + 写域隔离

- 问题：4 个 agent 同时改会冲突。
- 选择：每个 agent 一个目录写域；共享文件（package.json、lib/index.js、lib/ops.js 的 schema）由 Lead 或指定 owner 改；进度/决策各写两个 md。
- 理由：写域重叠是 agent team 的最大返工源。

## D-004 用 blocks/ 复制进项目根，index.html 用 ./blocks

- 问题：showcase 里 `../../blocks` 对项目集不成立。
- 选择：scaffold 复制 blocks/ 到项目根；模板链接 `./blocks/...`；showcase 自包含 blocks 副本。
- 影响：项目可移植；block 仍可独立预览；复制时填占位符。

## D-005 caption 28 + 仅 data-audit 统计字号

- 问题：2.6% 文字地板 vs caption 22 的 token 冲突。
- 选择：caption step 0 → 28px；`minFontPx` 只统计 `[data-audit]`；kicker/label 可 18–22 但不标 data-audit。
- 影响：check 不误报装饰标签，caption 可读。

## D-006 muted #5F5F5F + 页脚安全区

- 问题：#6B6B6B on #EAE9E5 = 4.39，正文 4.5 不达标；pager 因 inline-block 锚点越界 25.6px。
- 选择：muted → #5F5F5F（5.26:1）；pager 锚到 .page-footer，footer 上移；audit 叶子文本化。
- 影响：check 0 error/0 warn；视觉不变（仍只有一个 accent）。

## D-007 design.json 的 route 别名用 slug

- 问题：契约 §10.4 原写 route=styleId，但旧 lib/design.js 只接受 slug。
- 选择：`styleId` 用完整 id（local/editorial-swiss），`route` 用 slug（editorial-swiss）；验收同时要求旧 resolver 可消费。
- 影响：旧 scaffold/design-tokens/ops 不回归；新库检索仍用完整 id。

## D-008 分层替换而非整条重写

- 选择：保留 engine/compose/check/snapshot/manimgx；新增 library/retrieve/plan/build；旧 routes 作为种子/回归。
- 影响：compose/check 不动；新选择层独立测试；`--route` legacy 仍可用。

## D-009 HyperFrames 混合类型用单 catalog

- 问题：HF registry 同时含 `hyperframes:block`（210）/ `component`（238）/ `example`（8），而 §5.1 `kind` 是单值枚举。
- 选择：单文件 `library/catalogs/hyperframes.json`，`kind:"blocks"`；每项保留 `type`，顶层保留 `countsByType`。不拆成 3 个假 catalog。
- 理由：保持单值枚举；不丢类型信息；检索/计数都可按 `type` 过滤；避免 1,456 项被拆成多份难对齐。
- 影响：`library.mjs` 的 catalog 摘要只存 `kind + count`；需要细分时读 `countsByType`。
