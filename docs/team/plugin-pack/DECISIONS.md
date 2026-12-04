# plugin-pack · DECISIONS

## D-001 `files` 保留 `cordis.patch.yml`

- 问题：任务给的 files 清单没有 `cordis.patch.yml`，但 `dsh.bundle.patch` 指向它；缺该文件时插件作为 DSH bundle 安装后无法注册。
- 选择：`files` 在任务清单基础上保留 `cordis.patch.yml`；其余严格按清单（lib、skills、v2、docs、examples、test、README、LICENSE、NOTICE.md、ARCHITECTURE.md），不加入 templates/python/library/routes/blocks/scripts。
- 影响：`npm pack` 产物可被 DSH 直接加载；`scripts/` 只留在仓库里做开发校验，不进包。

## D-002 不自行改 version

- 问题：v4 是破坏性重写，按语义化版本应升 minor/major；但版本与发布节奏由 Lead 掌握（历史 v2/v3 阶段也未 bump）。
- 选择：本任务不动 `version`（保持 0.10.3），在 PROGRESS 里标出待 Lead 发布时决定。
- 影响：打包/dry-run 不受影响；避免与发布流程抢写领域。

## D-003 `check` 用 `for` 循环逐个 `node --check`

- 问题：`node --check a.js b.js` 只校验第一个文件（其余成为 argv），任务原文的 `node --check lib/html/*.js` 会漏检。
- 选择：`check` = `node --check lib/index.js && for f in lib/html/*.js; do node --check "$f" || exit 1; done && node --check test/run-all.mjs`。
- 影响：lib/html 任一文件语法错误都会失败；lib/html 不存在时通配符不展开，同样失败（符合“core 落地后才有意义”）。

## D-004 保留 `v2` 目录与 `v2` 可选命令，但不进默认路径

- 问题：任务要求“不改 v2 Lemo index/adapter”，同时 README 不宣传 Lemo demo 播放。
- 选择：`files` 保留 `v2`；scripts 保留 `"v2": "node v2/bin/video.mjs"` 作为开发者参考命令；README 只把它写成“风格参考索引 + 可选参考命令”，默认工作流不经过 v2。
- 影响：老资产不丢，用户第一眼看到的是 v4 的 agent-scene 工作流。

## D-005 smoke 检查契约而非只查文件存在

- 检查项：package.json 契约（type/main/files/scripts）、必需文件（lib/index.js、lib/html/*.js、skills/motion-director、examples/sky-blue、v2/library/lemo/index.json、文档）、旧目录不存在（routes/templates/python/library/blocks）、Lemo index 结构（99 条 + 无 demo 入库）、lib/index.js 注册的工具名、examples 场景契约（scenes.json → source 存在且含 `window.render`）。
- 理由：打包验收要能挡住“文件被误删/工具名回退/旧脚手架复活/ demo 被提交”这类回归，而不只是 `existsSync` 名单。

## D-006 README/ARCHITECTURE 用中文，字段与工具名保持英文

- 与仓库现有文档语言一致；工具名、契约字段（`window.__ready`、`window.render(t)`）保留英文，方便直接复制到代码。
- README 明确“纯 CLI 不能生成任意动画，生成靠 agent 写 scene 代码”，不做过承诺。

## D-007 `prepack` = check + test + smoke

- 问题：旧的 `prepack` 会跑 check + test + smoke + clean-pycache（clean-pycache 已无对应 Python 产物）。
- 选择：`prepack` 收敛为 `npm run check && npm test && npm run smoke`；`npm pack` 时测试/冒烟不绿就不出包。
- 影响：发布门禁保留；Chrome 不可用时 qa 测试内部 skip 渲染断言（明确原因），静态契约仍必须通过。

## D-008 已知包体积问题（不在本任务写域内修）

- 现象：`files: ["v2"]` 让 `npm pack` 带上 `v2/showcase/*.mp4`（约 9.7MB）和 gitignored 的 `v2/out/**` 本地帧，包 13.3MB / 95 files。
- 原因：`files` 白名单优先于 `.npmignore`；`.npmignore` 不在本任务写域。
- 处理：记入 PROGRESS「已知问题」交 Lead；本任务不动 v2/.npmignore。后续可把 files 的 `v2` 拆细或加负向规则。

## D-009 发布前由 Lead 收口的打包参数（本 agent 复核）

- `version` 0.10.3 → **0.11.0**（破坏性重写，Lead 决定）；`files` 的 `v2` 拆成 `v2/src`、`v2/library`、`v2/bin`、`v2/README.md`，
  `v2/showcase` 与 `v2/out` 不再进包 → 13.3MB/95 files 降到 854.3kB/85 files。
- `files` 仍保留 `cordis.patch.yml`（D-001 的结论被最终包验证）；smoke 的 files 必含项同步为 `lib/skills/docs/examples/test/README/LICENSE/NOTICE/ARCHITECTURE`。
- `check` 按 plugin-qa 建议扩展为 `for f in lib/html/*.js test/*.mjs`，同时覆盖 `run-all.mjs` 与 `plugin-html.test.mjs`。
- 复核命令：`npm run prepack`（check+test+smoke 全绿）、`npm pack --dry-run --ignore-scripts --cache /tmp/dsh-pack-cache`（854.3kB）。

## D-010 用 `files` 负向模式挡住 examples 生成物（QA 报告后修复）

- 问题：`files: ["examples"]` 会连 `examples/*/out/**`、`REVIEW.md`、`review.json`、`contact.png`、
  `examples/showcase/**` 一起打进 tarball；`.gitignore`/`.npmignore` 不适用于 `files` 白名单。
  QA 用临时 marker 证实（本身不在我的写域：examples/.gitignore）。
- 选择：在 `package.json.files` 末尾加负向条目（`!examples/*/out`、`!examples/*/out/**`、
  `!examples/*/REVIEW.md`、`!examples/*/review.json`、`!examples/*/contact.png`、
  `!examples/showcase`、`!examples/showcase/**`）。npm 11.19.1 `npm pack --dry-run` 实测有效：
  marker 从进包变为不进包，包 854.3kB/85 files → **215.1kB/82 files**，examples 源码仍完整。
- 影响：即使有 agent 在 examples 里全片渲染，发布包也不会变成 GB 级；不需要改 .npmignore
  （该文件仍不在本任务写域）。工作区里的 examples/showcase 大文件见 PROGRESS 第 5 条，交 Lead 决定。
