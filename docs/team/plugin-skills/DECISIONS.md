# plugin-skills · DECISIONS

## D-001 三个 skill 的边界：director / review / style

- 问题：v4 要覆盖“任意 brief 出片”，全部塞进一个 SKILL.md 会太长且职责混杂。
- 选择：
  - `motion-director` = 主流程（brief → 风格参考 → storyboard → scene → frames/render/review 闭环）；
  - `motion-review` = 只看成片/帧做验收与修复分级，不写片；
  - `motion-style` = 只有“选参考并抽取风格语法”的方法，可被 director 链接，也可单独触发。
- 理由：review 的判断标准（P0/P1/P2、压字/空白/节奏）和 style 的“禁用抄内容”规则都是独立知识，拆开后 director 保持“读一遍就能开工”的密度。
- 影响：旧 `animation-router` / `design-spec` / `qa-rubric` 不迁移、不改名、不留兼容层；skills/ 下只有这 3 个新 skill。

## D-002 storyboard.json 是工作文档，不是工具校验的 schema

- 问题：PLAN 的项目树有 `storyboard.json`，但 SCHEMA.md 只冻结了 brief/plan/scenes 的字段；core 的 project 校验只读 plan/scenes。
- 选择：在 director skill 里定义 `storyboard.json` 的**工作格式**（`schema:1, design{tokens}, scenes[]`），并规定它是 `plan.json`/`scenes.json` 的上游、必须三者一致（id/role/start/duration）；不发明会被工具校验的字段，也不要求 core 支持。
- 理由：agent 需要先写分镜再写代码；把 design tokens 收敛到 storyboard 的 `design` 块，可避免各 scene 各写一套色/字导致风格漂移。工具侧保持 SCHEMA 冻结不变。

## D-003 scene 示例选 Canvas，单文件内联

- 问题：示例要“最小可运行”，同时不能暗示存在模板库。
- 选择：给一个 1920×1080、单文件内联 CSS/JS、Canvas 2D 的 title scene；`window.render(t)` 纯函数，加载时 `render(0)` 后置 `window.__ready=true`。
- 理由：Canvas 无外部依赖、可确定复现，能同时演示“首帧非空 + 时间驱动 + 安全区”三件事；DOM 版只需替换绘制层，契约不变。示例内容用占位命题，不复制任何 Lemo demo。

## D-004 风格参考的读取路径与 license 处理

- 问题：v2 只把 Lemo **索引**放仓库（`index.json`，99 项），STYLE.md/tokens/demo 在远端或本地缓存；v4 明确“不下载 demo、不播 demo”。
- 选择：
  - 选型先 `motion_library`（搜索索引）或直读 `v2/library/lemo/index.json`；
  - 只有本地已存在 `v2/library/lemo/<slug>/` 或 `~/.cache/dsh-motion/lemo/<slug>/` 时才读 `STYLE.md` / `tokens.json` / `preview`；
  - 读不到就只用索引元数据（name/nameZh/category/demoTitle）转译，**不 fetch demo**；
  - Lemo 风格/文档 CC-BY-NC-4.0（非商业），scene 里只借鉴语法；成品/REVIEW 记录 attribution，内容必须全新。
- 理由：既满足“读 STYLE.md/tokens”的要求，又不把“取 demo 当成品”重新引回工作流。

## D-005 review 只给 PASS/FAIL + P0/P1/P2，不评 10 分制

- 问题：旧 `qa-rubric` 是检查清单；v4 review 需要可执行的验收分级，不能变成主观打分。
- 选择：P0=阻断交付（契约/空白/压字/规格不符），P1=交付前应修（节奏/层级/可读性/风格漂移），P2=可排期（打磨）。结论只有 PASS / FAIL + 问题计数；禁止分数、总评星级、审美主观排名。
- 理由：评分不可复核，问题清单可复核；P0 对应工具能真实报错/可复现的缺陷。

## D-006 SKILL.md 用中文，frontmatter 必须单行可解析

- 问题：`lib/skills.js` 的 frontmatter 解析器是行式正则（`name:` / `description:` 各取一行），多行 YAML 描述会被截断；且目录名要与 name 一致才会被 skill provider 正常列出。
- 选择：正文中文（与仓库文档一致），工具名/字段名保留英文；frontmatter 只写 `name` + 单行 `description`，description 用引号包裹；目录名 = name。
- 影响：`listSkillCandidates()` 可列出 3 个 skill；不依赖外部 YAML 库。

## D-007 工具入参以冻结契约为准，参数名以 core schema 为准

- 问题：本 agent 不开工 core，`lib/html/**` 在本任务写作时可能尚未落盘；PLAN 只冻结了工具名与职责，未冻结全部参数名。
- 选择：SKILL.md 的调用示例用 `project`（项目名或路径，task-15 已冻结）作为统一入参，帧时间用 `times`；正文注明“参数名以工具 schema 为准”。待 plugin-core 实现后如参数名不同，只改 skill 文案，不改 core。
- 影响：skill 不锁死未冻结细节；验收以“能产出项目结构 + 工具调用语义正确”为准。

## D-008 与 plugin-core 的最终工具契约对齐（替代 D-007 的“参数名待定”）

- 问题：写作初期 `lib/html/**` 未落盘，PLAN 只冻结工具名与职责，未冻结全部参数名。
- 选择：等 plugin-core 给出实现契约后，把 skill 的调用示例改成**确定接口**：
  - `motion_library { query?, limit? }`，返回 `reference.styleUrl`（STYLE.md URL，可 web_fetch 读文本）、`reference.localStylePath`、`reference.cached`；空 query → `needsInput` + `categories`，不默认选片。
  - `motion_html_frames { project, times?, out? }`，`times` 支持绝对秒 / `scene:local` / `end` / `scene:end`；返回绝对 `frames[]` + `captures` + `issues`。
  - `motion_html_render { project, out?, frames?, width?, height?, fps? }` → `mp4` + `probe`。
  - `motion_review { project, video? }` → `REVIEW.md` / `review.json` + `verdict`。
  - `motion_probe { video }`。
  - 统一 `project` 解析（裸名 = 会话 cwd 下 `dsh-motion-projects/<name>`）与错误形状 `{ok:false,error:{code,message,issues?,hint?}}`。
- 理由：skill 是“给 agent 照抄的接口文档”，参数名不确定会让 agent 试错；core 的 15 分钟回复成本远低于返工成本。
- 影响：D-007 中“参数名以工具 schema 为准”的模糊表述已删除；若 core 改名只需改 skill 文案。

## D-009 motion_review 的三档 verdict 与 P0/P1/P2 的映射

- 问题：PLAN 只说“不评审美分”，但 core 的 `motion_review` 返回 `PASS | WARN | FAIL` 三档；review skill 若只写 PASS/FAIL 会与工具不一致。
- 选择：`PASS` = P0=0 且 P1=0；`WARN` = P0=0 但有 P1（须逐条修掉或书面接受，不能称为 PASS）；`FAIL` = P0≥1（不许交付）。评分、星级、百分比好坏一律禁止。
- 理由：保留 core 的三档语义，同时让“能不能交”有明确二分（FAIL 必拦，WARN 可带条件）；问题仍按 P0/P1/P2 归类，可复核。

## D-010 示例 scene 的注释里不能出现被禁 API 字样

- 问题：core 的静态审计会扫描 scene HTML 里的 `Date.now` / `Math.random` / 网络等字样；示例注释里写“不是 Date.now”“不用 CSS transition”也会被误判为违规。
- 选择：示例代码与注释内不出现这些字面量（改成“不读系统时钟 / 不靠样式过渡”）；契约表格放在示例代码块之外说明。
- 理由：示例是给 agent 复制进 `scenes/<id>/index.html` 的，必须一次通过静态审计；这也是“示例真跑过”的一部分。

## D-011 移除对未注册工具 formula_check 的调用（交叉检查修正）

- 问题：PLAN §2 把 `formula_check` 标为 optional，本 skill 初稿把它列进了 v4 工具清单和表格；但 plugin-core D-010 决定本轮不注册（依赖 Python sympy，违反“无 Python 也能启动”），实际 `lib/index.js` 只注册 6 个工具。plugin-pack 交叉检查发现该不一致。
- 选择：director 工具清单只列**实际注册的 6 个**；`formula_check` 降级为“可选能力、v4 默认不注册、不要调用”的显式警告；§7 公式步骤改成人工代数验证；review skill 的 P0 内容错判定同步改；校验脚本增加“skill 声明的工具 vs `lib/index.js` 实际注册”交叉断言。
- 理由：skill 是 agent 的接口文档，列一个不存在的工具会直接导致调用失败；文档必须与注册事实一致，不能照抄 PLAN 的 optional 项。


## D-012 补充落地实现的增量参数与失败形状（allowPartial / keepFrames / sampleFps）

- 问题：初稿按 PLAN/契约描述工具，但落地实现新增了三个可选参数，并对失败形状有具体要求（plugin-core 落地后反馈）。
- 选择：
  - `motion_html_render { ..., keepFrames? }`、`motion_review { ..., allowPartial? }`、`motion_probe { video, sampleFps? }` 写进工具表；
  - 明确 `allowPartial` 仅用于短样本迭代，交付 review 必须全片（短样本 PASS 不能当交付结论）；
  - 明确 `motion_html_frames` 契约失败返回 `{ok:false, error:{code,message,issues}}`，处理原则是修 scene 代码，不改插件/不绕过审计；
  - 校验脚本增加对应 7 项断言，防止文档回退。
- 理由：这些参数决定“迭代 review”和“交付 review”的边界，不写清楚 agent 会用短样本 PASS 冒充交付；失败形状不写清楚 agent 会去改插件。

