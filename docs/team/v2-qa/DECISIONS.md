# V2-D · DECISIONS（fixtures / acceptance / run-all）

> 格式：问题 / 选项 / 选择 / 理由 / 影响。只记录验收侧口径；不改 A/B/C 写域，不改 `docs/v2/02-schema.md`。
> 写域：`v2/fixtures/**`、`v2/test/acceptance.test.mjs`、`v2/test/run-all.mjs`、`docs/team/v2-qa/**`。

## Q1 · fixture 的 `contentType` / `audience` / `language` 取值

- 问题：`docs/v2/02-schema.md` 把 `contentType,audience,language` 列为必填，但没有给枚举值；A 的 schema 实现可能加 enum。
- 选项：① 自造业务枚举；② 用文档示例值；③ 等 A 实现后再定。
- 选择：②。三个 fixture 统一用文档 §Brief 示例里的值（`contentType:"formula-proof"`、`audience:"high-school"`、`language:"zh"`），只改 `subject` 等自由字段。
- 理由：不发明契约外枚举；文档示例是唯一可引用的合法样本。已用 A 的 `validateBrief` 实测 3 个 fixture 全部 `ok:true`。
- 影响：fixture 只覆盖一种 contentType/audience/language；多枚举覆盖不是 task-14 的验收要求（要求是 mode / 时长 / 画幅多样性）。

## Q2 · fixture 的多样性口径

- 问题：任务要求“template 模式、generated 模式、不同时长/画幅至少 2 种”。
- 选择：3 个 Brief 覆盖 3 种 mode、2 种画幅（16:9 / 9:16）、3 种时长（10 / 15 / 12s）、2 种 fps（30 / 24）：
  - `brief-template-kinetic.json`：mode=template，10s/16:9/30fps —— 与 `template/kinetic-card` 的固定时长/画幅/fps 精确匹配（模板是固定 composition，不能拉伸）；
  - `brief-generated-swiss.json`：generated，15s/16:9/30fps —— 走 4 个场景模块，是 12 帧渲染样本的输入；
  - `brief-auto-portrait.json`：auto，12s/9:16/24fps —— 库中无兼容模板，验收 auto → generated 回退。
- 理由：template fixture 必须真能命中模板（否则测不到 template 路径）；另两条故意在时长/画幅/fps 上与模板不兼容，同时验证 `retrieve` 的硬过滤与 `planBrief` 的 auto 回退。
- 影响：`v2/fixtures/README.md` 写明每个 fixture 的期望 plan 结构；acceptance 对 auto 回退的断言先检查“库中无兼容模板”这一前提，再断言 `plan.mode === 'generated'`，避免把实现巧合写成契约。

## Q3 · `retrieve()` 返回的 templates 是引用而非完整卡片

- 问题：01-modules 冻结 `retrieve -> {styles:[{id,score,reasons}], templates:[{id,score,reasons}], ...}`；acceptance 想核对 hard filter（aspect/duration）。
- 发现：首跑 acceptance 直接读 `hit.aspect` 报 `undefined`（A 按契约只返回 `id/score/reasons`）。
- 选择：把 hit 当引用，用 `loadLibrary()` 的完整卡片按 id 关联后核对 aspect/duration；同时断言 hit.id 必须存在于库里。
- 理由：符合冻结接口，不要求 A 多返回字段；hard filter 仍然是真断言（不是只看数组非空）。
- 影响：验收里没有任何“猜字段”的断言；A/B/C 接口以 01-modules 为准。

## Q4 · 12 帧短样本的 review 必须如实 FAIL 两项

- 问题：任务要求 render 只渲染 12 帧样本、review 写 `review.json`；但短样本 0.4s 与 plan.duration=15s 天然不一致。
- 选项：① 用完整 15s 渲染再 review（450 帧，跑一次约 1–2 分钟，验收变慢）；② 给短样本伪造一份 0.4s 的 plan（造假）；③ 短样本 review 允许两项 FAIL，但断言 FAIL 集合被严格限定。
- 选择：③。acceptance 断言 `review.json` 存在且结构完整；12 项检查（mp4.exists / codec / cfr / fps / size / blank / firstFrame / plan.scenes / plan.duration.sum / plan.scene.start / project.scenes.count / project.scenes.files）必须 **pass**；允许 FAIL 的集合只有 `{video.duration, video.frames}`；若出现其它 FAIL 立即测试失败，并断言 review 的退出码 = `ok ? 0 : 1`（不洗结果）。
- 理由：review 的职责是“测到不一致就报 FAIL”；短样本与整片 plan 不一致是正确行为。伪造短 plan 或忽略 FAIL 才是假绿。完整成片的 review（15s / 450 帧 / CFR / 无空镜 / 首帧非空）由 C 的 `render.test.mjs` 覆盖，run-all 会一起跑。
- 影响：`node v2/test/run-all.mjs` 全绿的含义是“短样本链路中除预期两项外零 FAIL”；完整成片证据在 C 的单测 + Lead 的最终集成。

## Q5 · run-all 的失败判定与并发

- 问题：并行交付时若 A/B/C 单测文件没落盘，`node --test` 扫不到文件会“0 个测试 → 0 失败 → 假绿”。
- 选择：
  1. run-all 内置 A/B/C 承诺的 7 个单测文件名清单（schema/library/retrieve/plan/compile/render/cli），**缺一个即 FAIL**；
  2. 另发现的多余 `*.test.mjs`（非 acceptance）也一并跑，前向兼容；
  3. 单测与 acceptance 分两次 `node --test` 进程跑，`--test-concurrency=1`，避免 Chrome/CDP 端口与临时目录互相干扰，输出可读；
  4. 任一套非 0 退出 → 进程 exit 1；末尾打印 PASS/FAIL 汇总。
- 理由：验收入口本身不能假绿；串行稳定优先于速度（整套 ~25s）。
- 影响：`v2/test/run-all.mjs` 即 D 的验收命令；未改 `package.json`（不在 D 写域，npm script 由 Lead 决定）。

## Q6 · Chrome 不可用时的 skip 口径

- 问题：CI/其它机器可能没有可用的 Chrome；任务要求“明确 skip，不能伪造”。
- 选择：渲染/ probe / review 相关断言前用 C 导出的 `isChromeAvailable()`（内部 `findChrome()`）探测；不可用时 3 个测试 `t.skip()` 并写明原因“Chrome 不可用（findChrome() 返回 null）；跳过 12 帧渲染样本与 review 断言，不伪造通过”。build / compile / plan / schema / grep 等纯 Node 断言不受影响，照常执行。
- 理由：skip 有明确探测依据，不是 catch 掉异常；环境可用时真实跑 Chrome CDP。
- 影响：本机（Playwright headless shell + Google Chrome 都命中）实测 0 skip，render 12 帧约 3.4–4.3s。测试输出 skip 项可直接被 Lead/CI 识别。

## Q7 · 验收入口不加 npm script、产物不落仓库

- 问题：`package.json` 不在 D 写域；验收会 build/render 出工程与 mp4。
- 选择：acceptance 的所有产物写到 `os.tmpdir()/dsh-motion-v2-accept-*`，`after()` 清理；不写 `v2/projects/`、`v2/out/`，不污染仓库。入口命令保持 `node v2/test/run-all.mjs`（Lead 若要 npm script 自行加，属其写域）。
- 理由：D 写域最小化；并行开发时不与 A/B/C 的临时工程目录冲突。
- 影响：`build` / `render` 测试每次重建临时工程（多花约 3–5s），但可重复、无状态残留。

## Q8 · “旧架构未引用” grep 的范围

- 问题：任务要求“v2/src、v2/bin 源码 grep 不到 routes/、--route、templates/html”。
- 选择：递归扫描 `v2/src/**`、`v2/bin/**` 全部文件（不只看 `.mjs`），对三个字符串做精确包含匹配；另断言 `v2/routes/`、`v2/templates/html/` 目录不存在。
- 观察：`v2/src/render/browser.mjs` 头部注释提到旧 `scripts/lib/browser.mjs`（说明“不依赖旧实现”），不在三个禁用模式内、也不是代码依赖，按契约**不算违规**，未要求 C 改。
- 影响：后续任何 v2 代码引入 route 概念会立刻被 acceptance 抓到。

## Q9 · 契约文字冲突（已对齐，非违规）

- `01-modules.md` 写 compile “输出统一 `project/index.html` + `scenes.json`”；B 的 DECISIONS D6 与 C 的 renderer 约定：generated 路径写 `scenes/<id>/index.html` + `scenes.json` + `plan.json`，`project/index.html` 只属于 template。acceptance 按此断言（generated 有三件套；template 有 index.html + scenes.json + plan.json），与 C 的 `readProjectFiles` / `planRenderJobs` 行为一致，也与 task-14 的显式验收清单一致。未发现 Schema 级冲突，未改动契约。
- `02-schema.md` 的 `RenderPlan.createdAt` 是可选示例字段，B 不产出（保证 plan 纯函数可复现）；acceptance 用 `deepEqual` 验证 planBrief 确定性，不要求 createdAt。
