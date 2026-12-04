# plugin-core · DECISIONS

## D-001 project 参数解析：slug / 相对路径 / 绝对路径

- 问题：工具输入统一用 `project`，但要同时服务“会话项目集里的 slug”和“QA/CLI 的临时目录绝对路径”。
- 选择：`resolveProjectPath(project, {workspace})`
  1. 绝对路径 → 直接用；
  2. 含路径分隔符的（相对）路径 → 以 workspace 为基准；
  3. 其余按 slug → `<workspace>/dsh-motion-projects/<slug>`。
  `workspace` 缺省时从会话 cwd 推导（`lib/index.js` 用 workingDirectory/session header；
  直接 import lib/html 的测试传绝对路径即可，不需要 workspace）。
- 理由：契约要求项目集路径；绝对路径让测试/示例不依赖会话状态。
- 影响：`motion_html_*` / `motion_review` 的 `project` 都走同一解析器。

## D-002 错误码在 SCHEMA 之外的扩展

- 问题：SCHEMA §Errors 只列了 `brief.invalid / plan.invalid / scene.missing / scene.contract /
  render.failed / review.failed`，但“项目目录不存在 / JSON 读不了 / scenes.json 结构坏”也需要码。
- 选择：新增 `project.missing`、`scenes.invalid`、`project.io`、`doctor.failed`、`library.missing`；
  其余严格用 SCHEMA 的码。所有错误统一 `MotionError{code,message,issues?,hint?}`，
  工具输出同时给 `ok:false` + `error:{code,message,...}`（抛出时 Harness 显示 message）。
- 理由：不给模型含糊的 “ENOENT”；错误码稳定可测。
- 影响：SCHEMA 文件不改（只读契约）；本目录记录扩展。

## D-003 校验失败是“返回结构化错误”还是“抛异常”

- 选择：`readProject` 在目录/文件缺失、JSON 坏时抛 `MotionError`；
  `validateProject` 在 schema/连续性问题时抛 `MotionError`（`issues[]` 全量）；
  工具层 catch 后输出 `{ok:false,error}` 并 rethrow 给 Harness。
- 理由：QA 测试 import 时能直接断言 throw 的 `.code`；工具输出又保留结构化信息。

## D-004 scene 时间轴：frame-exact 分配

- 契约：`start` 连续、`sum(duration)=plan.duration ±1 帧`。
- 选择：场景帧数用 `round((cursor+dur)*fps) - round(cursor*fps)`（与 v2 planRenderJobs 一致），
  误差按帧判定（`tolerance = 1/fps + 1e-6`），避免浮点假阳性。
- 16:9→1920x1080 / 9:16→1080x1920 / 1:1→1080x1080（与 v2 冻结值一致）。

## D-005 scenes.json 是 source 的唯一权威，plan 与之交叉校验

- 选择：`scenes.json` 提供 `source`；校验时要求 id 集合与 plan.scenes 一致（顺序可不同→warn，
  缺失/多余→error plan.invalid），role/start/duration 以 scenes.json 为准并与 plan 比对（容差 1 帧）。
- 理由：两个文件都在契约里；只读一个会漏掉不一致。

## D-006 静态审计范围与误报控制

- 检查：`window.render` 与 `window.__ready` 存在；禁止 `Date.now(` / `Math.random(` /
  `fetch(` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`；`<script|link|img src>` 指向 http(s) 外链。
- 先剥掉注释（`/* */`、`//`、`<!-- -->`）再匹配，避免注释里写“不要用 Date.now”被误判。
- 严重级：缺 render/__ready / 确定性禁止 API = `error`（阻塞渲染）；外链资源、缺 charset/viewport = `warning`。
  `auditProject` 返回 `ok`（无 error）。
- `scene.contract` 是统一 code；`message` 写明 scene/文件:行。

## D-007 渲染层直接复用 v2，不复制

- `lib/html/render.js` 只薄封装：
  - 抽帧：`startStaticServer` + `openBrowser`（逐 time：goto scene → setTime → capture）；
  - 成片：`renderHtmlProject`（逐 scene 逐帧 → encodeFrames → concatClips → probeMp4）。
- 理由：v2 已冻结编码参数（libx264 CRF18 / yuv420p / faststart）和 CDP 客户端；
  复制会分叉。v2 代码只读，不改。
- 影响：`render.html` 的 `maxFrames` 复用为工具 `frames`（短样本）。

## D-008 frames 时间参数格式

- 支持：`"<sceneId>:<t>"`（scene 局部秒）、`"<t>"`（全局秒，落到对应 scene）、
  `"<sceneId>:end"` / `"end"`（scene/全片末尾一帧）；number 等价字符串。
- 省略 `times`：每个 scene 取中点一帧（storyboard 最小集）。
- 输出：`<project>/out/frames/<sceneId>/frame-%06d.png`，返回绝对路径；
  同时返回静态 audit，渲染不因 audit error 中止（agent 需要看到帧才能修），
  但 `renderProject` 会因 error 级审计问题拒绝渲染（避免污染成片）。

## D-009 review 判定：只做客观检查，不评审美

- 检查：mp4 存在、CFR、帧数≈plan、duration±1 帧、分辨率=aspect、blankCount=0、首帧非空、
  audit error=0、plan/scenes 校验。
- verdict：`PASS`（全过）/ `WARN`（仅有 warning）/ `FAIL`（有 error）；
  `ok = verdict !== 'FAIL'`；写 `project/review.json` + `project/REVIEW.md`。
- 没有 mp4 → 抛 `review.failed`（提示先 motion_html_render），不写假报告。

## D-010 旧工具与 formula_check

- `motion_frames` / `motion_render` / `motion_setup` 注销；`formula_check` 依赖 Python sympy，
  不满足“无 Python 也能启动”，本轮不注册（PLAN §2 标 optional）。
- 旧 `lib/ops.js`、`lib/design.js`、`lib/approvals.js`、`lib/env.js`、`lib/project.js` 等不再被
  `lib/index.js` import；插件启动不触碰 manimgx/Python。
- `lib/skills.js`（纯 Node，只读 `skills/*/SKILL.md` 注册 provider）保留并被 apply 通过
  **动态 import + try/catch** 调用：skills 失效不影响工具启动，也不引入 Python。
  （P2 agent 正在写新 skills；provider 路径不变。）

## D-011 无 workspace 时会话定位

- 复用旧 index 的 `sessionCwd` 兜底链：`ctx.workingDirectory.ensure(agent)` →
  `agent.session.header.cwd` → `ctx.workingDirectory.defaultDirectory`。
- 取不到不抛错：只有 slug 解析需要 workspace，绝对路径项目照常工作；最终错误提示
  “请在会话内调用或传绝对路径”。工具 config.workspace 显式优先。

## D-012 字体检查不依赖 Python/fc-list

- macOS/Linux/Windows 扫描常见字体目录 + 文件名模式（PingFang/Hiragino/Songti/Noto CJK/
  SourceHan/msyh/simhei…）；Linux 有 `fc-list` 时额外用 `fc-list :lang=zh`。
- 无 CJK 字体 = `warning`（不阻塞工具启动，但提示视频中文可能豆腐块）；
  node/ffmpeg/ffprobe/Chrome/lemo 索引缺失会进 `ok:false`。

## D-013 `out` 相对路径以项目根为基准

- 抽帧默认 `<project>/out/frames/<scene>/frame-%06d.png`；渲染默认 `<project>/out/final.mp4`。
- 工具/库传相对 `out` 时相对项目根解析（不是进程 cwd），绝对路径原样使用；
  `out` 以 `.mp4` 结尾 = 精确文件，否则当输出目录（内部仍写 final.mp4）。
- 理由：项目可移植；模型不需要知道插件进程 cwd。

## D-014 坏 scene 的两级处理

- `motion_html_frames`：照常尝试出帧；缺 `window.render` 等导致 Chrome 侧失败时，
  `MotionError.issues` 附上静态审计全量问题（工具输出 `{ok:false,error:{issues}}`），
  不让 agent 只看到一句 “页面缺少 window.render”。
- `motion_html_render`：渲染前 `assertAuditClean`，error 级问题直接 `scene.contract`
  拒绝（避免把不可复现的帧编码进成片）；warning 不阻塞。

## D-015 review 的短样本放行

- `reviewProject(project, {allowPartial:true})` 与 `motion_review` 的 `allowPartial` 参数：
  帧数 < 计划（12 帧调试样本）时把 frames/duration 检查降为 warning，verdict 最多 WARN。
- 默认不放行：全片 review 是交付门，短样本必须显式声明，避免“样本 PASS 冒充成片 PASS”。

## D-016 Lemo 检索分词

- 单字母拉丁词/停用词丢弃；拉丁词 <4 字母只认整词，>=4 才允许子串；CJK 词允许子串。
- 理由：v2 的 includes 匹配会让 "not" 命中 "keynote"、"a" 命中几乎所有条目，needsInput 失真；
  现在 "蓝"/"art deco"/"blueprint" 行为稳定，无命中返回 needsInput:true + categories。

## D-017 渲染结果字段

- `renderProject` 返回 `frames`（数字，本次编码帧数，短样本=12）、`plannedFrames`（v2 计划）、
  `totalFrames`（项目全片帧数）、`framesDir`、`probe`、`clips`（项目相对路径）。
- `renderFrames` 返回 `frames: string[]`（绝对 PNG 路径）+ `captures[{scene,t,globalTime}]`
  + `audit`。
- 理由：QA 测试要 existsSync(绝对路径)；agent 要按 scene/时间对照帧。

## D-018 skills provider 注册方式

- `lib/skills.js` 保留（纯 Node，只读 `skills/<name>/SKILL.md`），apply 里：
  `ctx.inject(['skills'], cb)` 优先（等服务就绪），无 inject 时直接尝试；整体动态 import +
  try/catch，注册失败不影响工具。
- 已验证：motion-director / motion-review / motion-style 三个新 skill 能被 provider 列出并 get。

## D-019 过滤 v2 的 `plan.json 缺失 mode` 预期 warning

- 问题：v2 `planRenderJobs` 要求 `plan.mode`，缺失时 warning “plan.json 缺失 mode，按文件布局推断为 generated”；
  但 v4 SCHEMA 的 Plan 没有 `mode` 字段，于是**每个符合契约的项目**都会带这条噪声 warning。
- 选择：不往 agent 项目里写 `mode`（不改用户文件、不破 schema），在 `renderProject` 汇总 warnings 时
  用 `filterV2Warnings()` 过滤这一条预期提示；同时把 v2 推断结果作为 `mode` 字段返回（默认 'generated'）。
- 影响：`renderProject.warnings` 只留真正的项目/渲染问题；其余 v2 warning（时长不一致等）照常上报。
  过滤/输出逻辑可单独测（`_filterV2Warnings`）。
