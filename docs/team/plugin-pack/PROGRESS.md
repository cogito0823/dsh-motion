# plugin-pack · PROGRESS

## 2026-12-05 · 开工（task-18 / P4）

- 读 `docs/plugin/PLAN.md`、`docs/plugin/SCHEMA.md`，确认 P4 范围：package.json、README、ARCHITECTURE、NOTICE、scripts/smoke.mjs、docs/team/plugin-pack/**。
- 写域确认：只改上述文件；不动 lib、skills、examples、test、v2、v3、scripts 其他文件。
- 现状盘点（开工时）：
  - `v2/library/lemo/index.json` 已存在；`v2/` 的 Lemo index/adapter 保留（任务要求）。
  - `routes/`、`templates/`、`python/`、`library/`、`blocks/` 已从工作区删除（旧脚手架清理完成）。
  - `lib/html/`、`skills/`、`examples/`、`test/` 尚未落地（plugin-core / plugin-skills / plugin-qa 并行进行）。
- 计划：
  1. 写 PROGRESS/DECISIONS；
  2. 重写 package.json（v4 契约 + scripts + files）；
  3. 重写 README / ARCHITECTURE / NOTICE；
  4. 重写 scripts/smoke.mjs（结构与不变式检查）；
  5. 等 core/skills/qa 文件落地后真实跑 `npm run check`、`npm run smoke`，必要时修打包/文档。

## 2026-12-05 · 交付

### package.json

- `type: module`、`main: lib/index.js`、`exports` 保持单入口。
- `files` = lib、skills、v2、docs、examples、test、cordis.patch.yml、README.md、LICENSE、NOTICE.md、ARCHITECTURE.md；
  删除 templates/python/library/routes/blocks/scripts 旧条目；保留 `cordis.patch.yml`（`dsh.bundle.patch` 需要，见 DECISIONS D-001）。
- 删除旧 scripts：`test:v2`、`plan`、`narrate`、`mix`、`approvals`、`setup`、`timeline`、`report`、`projects`、`clean`、`design`、`compose`、`check:design`、`snapshot`、`lookbook`、`test:p0` 以及旧 manimgx check 清单。
- 新 scripts：
  - `test` / `test:plugin` → `node test/run-all.mjs`
  - `check` → `node --check lib/index.js` + 逐个 `lib/html/*.js` + `node --check test/run-all.mjs`（见 D-003）
  - `smoke` → `node scripts/smoke.mjs`
  - `v2` → `node v2/bin/video.mjs`（Lemo 参考库可选命令，不进默认路径）
  - `prepack` → `check && test && smoke`（发布门禁）
- `description`/`keywords` 去掉 manimgx，改成 agent-authored HTML/Canvas；版本号未动（D-002，交 Lead 发布时决定）。
- `dsh.bundle.patch`、repository/homepage/bugs、engines ≥22 保留。

### README.md

- 重写为 v4 定位：给 DSH agent 的任意动画工具（agent 写 scene，插件负责契约/渲染/审计），
  明确“不是纯 CLI 自动生成、不播固定 demo”。
- 六工具表（doctor/library/html_frames/html_render/review/probe）；`formula_check` 注明 PLAN 可选、v4 默认不注册。
- 3 步工作流：规划 → `motion_html_frames` 看帧 → `motion_html_render` + probe/review。
- 项目契约：项目树、brief 示例、scene 必须满足项（画幅 16:9/9:16/1:1 对应像素、`window.__ready`、
  `window.render(t)`、确定性、首帧非空、本地资源、可选 `__audit`）、plan/scenes 规则、SCHEMA 链接。
- 环境（Node/Chrome/FFmpeg，均不打包）、目录说明（含 `v2/` 只作风格索引/参考 adapter）、开发命令、许可。
- 全篇无 manimgx/scaffold/route 宣传，无 Lemo demo 播放宣传。

### ARCHITECTURE.md

- 重写为 v4 runtime：agent→scene 代码→frames→render→probe/review 数据流。
- `lib/html` 模块职责与边界表（index/doctor/library/project/render/audit/review/errors）。
- scene 契约（纯函数、CFR、首帧、安全区、本地资源、可选 `__audit`）、项目契约、渲染管线（Chrome CDP → ffmpeg → concat → probe）。
- 工具边界“是/不是”表；目录与依赖图；旧 templates/routes/python/library/blocks 不在依赖图中。

### NOTICE.md

- 重写：Lemo 只作风格参考，不下载/缓存/打包 demo，仓库不存 demo；Chrome/FFmpeg/字体均为外部依赖、不打包；保留 CC BY-NC/MIT 与商用提示。

### scripts/smoke.mjs

结构契约冒烟（纯 Node、无网络、无 Chrome），检查 5 组：

1. package.json 契约：type/main/dsh.bundle.patch；files 必含项与旧目录禁入；scripts 命令；旧命令已移除。
2. 核心文件：`lib/html/{doctor,library,project,render,audit,review}.js`；`lib/index.js` 注册 6 个 v4 工具、
   无旧工具注册、无旧路径引用；`formula_check` 可选（缺失只打印 note）。
3. `skills/motion-director|motion-review/SKILL.md`、`test/run-all.mjs`、文档、`examples/sky-blue`（brief/plan/scenes，
   scene source 存在且含 `window.__ready`/`window.render`）。
4. `v2/library/lemo/index.json` 有 99 条、无 demo 目录入库；v2 渲染 adapter 文件存在。
5. 旧脚手架目录不存在：routes / templates / templates/html / python / python/motionkit / library / blocks。

## 2026-12-05 · 验收（真实跑）

| 命令 | 结果 |
|---|---|
| `npm run check` | 通过（exit 0）：lib/index.js + 7 个 lib/html 模块 + `test/*.mjs`（run-all + plugin-html） |
| `npm run smoke` | 通过（exit 0）：plugin v4 结构契约通过；6 模块 / 6 工具 / 旧脚手架 absent / Lemo 99 索引无 demo |
| `npm test` = `npm run test:plugin` | 通过：node:test 9/9 pass（含 Chrome 真实渲染：renderFrames 6 帧、renderProject 12 帧 + probe CFR + review.json），约 16–19s |
| `node -e "import('./lib/index.js')"` | 通过：插件入口无 DSH 运行时也能 import（无 Python 依赖） |
| `npm run prepack` | 通过：check + test + smoke 串行全绿 |
| `npm pack --dry-run --ignore-scripts --cache /tmp/dsh-pack-cache` | 通过：**82 files / 215.1 kB**（含 cordis.patch.yml / lib / skills / examples 源码 / test / docs / v2/src+library+bin / README / NOTICE / ARCHITECTURE；不含 examples 的 out/REVIEW/review/contact.png/showcase 生成物） |
| 打包产物内容抽查 | 通过：含 examples/*/{brief,plan,scenes,storyboard,scenes/<id>/index.html}；不含 `examples/*/out/**`、`examples/showcase/**`、v2/showcase、v2/out |

- 修复过的外部问题（非写域，已消息协调）：
  - plugin-qa 的 test/plugin-html.test.mjs 曾因 `sky-blue/title` 要求 `/瑞利散射/` 过严失败 1 项，已由 qa 放宽为 `/天空|蓝/`。
  - plugin-skills 的 SKILL.md 曾把 `formula_check` 写成 v4 可调用工具，而 core 未注册；已由 skills 改成“未注册/可选，不要调用”。

## 已知问题 / 交 Lead

1. **已解决 · 包体积**：初版 `files: ["v2"]` 会把 `v2/showcase/*.mp4`（约 9.7MB）和 gitignored 的
   `v2/out/**` 打进包（95 files / 13.3MB）。Lead 已把 files 拆成 `v2/src`、`v2/library`、`v2/bin`、
   `v2/README.md`；实测 `npm pack --dry-run` 降到 **85 files / 854.3 kB**。
2. **已解决 · 版本号**：Lead 已把 `version` 从 0.10.3 bump 到 **0.11.0**（v4 破坏性重写）。
3. **平台环境问题（非包内容）**：本机默认 npm cache（`~/.npm`）报 EPERM（root-owned cache）；
   用 `--cache /tmp/...` 可正常 dry-run。
4. **发布前修掉 · examples 生成物会进 tarball（QA 报告，已由本 agent 用 `files` 负向模式修复）**：
   `files: ["examples"]` 会把 `examples/*/out/**`、`examples/*/REVIEW.md`、`examples/*/review.json`、
   `examples/*/contact.png`、`examples/showcase/**` 一并打进包（.gitignore/.npmignore 都不过滤 files 白名单）。
   已实测：打标记文件时它们确实进包；在 `files` 末尾加
   `!examples/*/out`、`!examples/*/out/**`、`!examples/*/REVIEW.md`、`!examples/*/review.json`、
   `!examples/*/contact.png`、`!examples/showcase`、`!examples/showcase/**` 后全部排除，包从 854.3kB → **215.1kB**。
   （npm 11.19.1 实测负向模式有效；publish 使用同一 npm 版本。）
5. **工作区有未跟踪的大文件（不是打包问题，交 Lead 决定 commit/clean）**：
   - `examples/showcase/`：qa 全片验收产物 `sky-blue-15s.mp4`(4.1MB)、`matrix-10s.mp4`(3.7MB) +
     两张 contact PNG（共约 10MB），未被 .gitignore 覆盖；已从 tarball 排除，但 `git add -A` 会入库。
   - `examples/*/contact.png`（632KB）：同上，已从 tarball 排除。
   - 建议发布前二选一：保留为 demo 展示（需确认“demo 不存仓库”边界并加 .gitignore 规则），或清理。
6. **测试偶发 race（已复绿）**：plugin-qa 做全片验收时会生成 `examples/*/out/**`（450/300 帧）；
   与之并发的 `npm test` 在递归复制 examples 时偶发 ENOENT。qa 清理 out 后复跑 9/9 全绿；
   长期建议 qa 的测试复制 examples 时排除 `out/`（test/ 是 qa 写域）。
