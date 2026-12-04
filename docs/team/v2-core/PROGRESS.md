# v2-core · PROGRESS（A：schema + library + retrieve）

- 任务：task-11 / V2-A Schema + Library + Retrieve
- 写域：`v2/src/schema.mjs`、`v2/src/library.mjs`、`v2/src/retrieve.mjs`、`v2/library/styles/**`、
  `v2/test/schema.test.mjs`、`v2/test/library.test.mjs`、`v2/test/retrieve.test.mjs`、`docs/team/v2-core/**`
- 契约（只读）：`docs/v2/00-overall.md`、`docs/v2/01-modules.md`、`docs/v2/02-schema.md`、Lead 接口补充消息（2026-12-05）

## 状态

- [x] 读三份 v2 契约 + Lead 接口补充 + D 的 v2 fixtures（`v2/fixtures/README.md` 的契约断言）
- [x] schema 确认/歧义清单写入本文件（见下），已通知 Lead
- [x] `v2/src/schema.mjs`
- [x] `v2/src/library.mjs`
- [x] `v2/src/retrieve.mjs`
- [x] `v2/library/styles/editorial-swiss.json`、`v2/library/styles/kinetic-type.json`
- [x] 三份 node:test 单测
- [x] 验收命令全绿

## schema 确认（02-schema.md）

| 项 | 结论 |
|---|---|
| 所有 JSON | 必须有 `"schema": 1`，否则 `schema.missing` / `schema.version` |
| Brief 必填 | `schema,id,subject,contentType,audience,language,duration,fps,aspect,mode` |
| Brief 枚举/范围 | `mode auto\|template\|generated`；`aspect 16:9\|9:16\|1:1`；`duration 6–60` |
| StyleCard 必填 | `schema,id,kind,name,source,license,tokens,tags,uses,aspect,duration,banned`；`kind="style"`；tokens 必须含 `bg,fg,accent,fontDisplay,fontBody` |
| TemplateCard 必填 | `schema,id,kind,name,engine,entry,duration,fps,aspect,inputs,tags`；v2.0 `engine="html"` |
| RenderPlan 必填 | `schema,id,mode,duration,fps,aspect,scenes`；`mode template\|generated` |
| Plan 规则 | scenes≥1；`role title\|formula\|statement\|close`；start 连续；`sum(duration)=duration±1 帧`；template 需 `templateId`，generated 需 `styleId` |
| 错误码 | 只使用文档表内 9 个 code；错误形状 `{code,path,message}` |

## 歧义与处置（不改 schema 字段，只定实现口径；Lead 已通知）

| # | 歧义 | 处置 |
|---|---|---|
| A1 | `id.invalid` 未给 id 正则；示例带 `style/`、`template/` 前缀 | Brief/Plan/Scene：`^[a-z0-9][a-z0-9-]*$`；Style：`^style/[a-z0-9][a-z0-9-]*$`；Template：`^template/[a-z0-9][a-z0-9-]*$` |
| A2 | `path.missing` 与「schema 纯函数无 IO」冲突 | 默认只做形状校验（相对路径、非空、无 `..`/绝对路径）；存在性通过第二参数注入谓词 `{exists(relPath)=>boolean}`，注入时才报 `path.missing`。`schema.mjs` 仍无 IO |
| A3 | RenderPlan 每个 scene 的必填字段未逐条列出 | 必填 `id,role,start,duration,content`（D 的 fixtures README 契约断言也要求含 `content`）；scene id 唯一（冲突报 `id.invalid`）；首 scene `start===0` |
| A4 | 「±1 帧」怎么算 | `abs(sum(duration)-duration) <= 1/fps + 1e-9`；start 连续性容差 `1e-6` |
| A5 | RenderPlan 的 duration 范围未写 | Brief 强制 6–60；Plan 只强制有限正数（避免给 B 的短样本加未冻结约束） |
| A6 | template plan 里 `styleId` 是否存在 | template：必须 `templateId`，且 `styleId` 只能缺省/`null`（非空即 `mode.fields`）；generated 反之（D 的 fixtures README 同样断言） |
| A7 | TemplateCard 的固定 duration 如何硬过滤 | `abs(template.duration - brief.duration) <= 1/fps`（可用 `retrieve(...,{durationTolerance})` 覆盖）。10s 模板不会匹配 12s/15s Brief → auto 回退 generated，与 D 的 fixture 预期一致 |
| A8 | StyleCard 的 aspect/duration 是能力范围 | 两个种子风格都声明支持 `16:9/9:16/1:1`、`[6,60]`，保证 9:16 的 auto-portrait fixture 仍能检索到风格（生成路径需要 style） |
| A9 | RenderPlan 的 `audio`/`createdAt` | 非必填；出现时 `audio` 必须是对象（`mode` 字段若有须为 string），`createdAt` 若有须为 string |
| A10 | StyleCard 的 `source/license/references/complexity` 子字段 | 只要求字段本身存在且形状合法；子字段出现时做类型校验（宽松，不发明必填） |
| A11 | TemplateCard input 项的字段 | `name` 必填；`type/required/slot/default` 出现时做类型校验，不发明 type 枚举 |
| A12 | 未知字段 | 一律放行（前向兼容）；只校验文档列出的字段 |
| A13 | searchLibrary 是否做硬过滤 | 不做（探索式搜索）；硬过滤只在 `retrieve` |
| A14 | confidence / needsInput 口径 | score=词法分+兼容分；confidence=round(min(1,(topScore)/(queryMass*2.5+1.5)),2)；needsInput 按 Brief mode：template→无 template、generated→无 style、auto→两者皆无 |

## 接口（实现后的最终形状）

```js
// schema.mjs（纯函数，无 IO）
validateBrief(obj, {exists}={}) -> {ok, errors}
validateStyleCard(obj, {exists}={}) -> {ok, errors}
validateTemplateCard(obj, {exists}={}) -> {ok, errors}
validateRenderPlan(obj, {exists}={}) -> {ok, errors}
// 常量导出：SCHEMA_VERSION, ASPECTS, BRIEF_MODES, PLAN_MODES, SCENE_ROLES, TEMPLATE_ENGINES, ID_PATTERNS

// library.mjs
loadLibrary({root='v2'} = {}) -> {root(绝对), styles, templates, warnings}
//  style 卡：原始字段 + path（相对 root 的 JSON 路径）
//  template 卡：原始字段 + dir（模板目录绝对路径）+ path（template.json 相对 root 路径）
buildIndex({root='v2'} = {}) -> {schema:1, root, styles, templates, counts, warnings}
searchLibrary(query, {root='v2', limit=5, library}={}) -> {styles, templates, confidence, needsInput, warnings}

// retrieve.mjs
retrieve(brief, {library, root='v2', limit=3, durationTolerance, engine='html'}={})
  -> {styles:[{id,score,reasons}], templates:[...], confidence, needsInput, warnings}
```

- `loadLibrary` 同时兼容旧写法 `loadLibrary('v2')` / `buildIndex('v2')`（字符串 root）。
- warnings 形状与错误一致：`{code,path,message}`，library 专属 code：`library.missing` / `library.invalid` / `library.duplicate`。

## 测试

```bash
node --test v2/test/schema.test.mjs v2/test/library.test.mjs v2/test/retrieve.test.mjs
```

纯 Node（node:test），不依赖 Chrome / 网络 / 真实 v2 模板目录（模板用 os.tmpdir 临时库构造；真实库只断言 styles≥2）。

## 结果（2026-12-05 收工）

```bash
node --test v2/test/schema.test.mjs v2/test/library.test.mjs v2/test/retrieve.test.mjs
# tests 63 / pass 63 / fail 0（schema 37 + library 14 + retrieve 12）
```

- 真实 v2 库：`loadLibrary({root:'v2'})` → styles 2（style/editorial-swiss、style/kinetic-type）、
  templates 1（B 的 template/kinetic-card，带绝对 dir 与相对 path）、warnings []。
- 3 个 D fixtures Retrieve 实测（`library` 预加载）：

| fixture | mode | styles | templates | confidence | needsInput |
|---|---|---|---|---|---|
| brief-template-kinetic | template | editorial-swiss, kinetic-type | kinetic-card | 0.49 | false |
| brief-generated-swiss | generated | editorial-swiss, kinetic-type | —（10s 模板被硬过滤） | 0.73 | false |
| brief-auto-portrait | auto | editorial-swiss, kinetic-type | —（9:16/12s 无模板） | 0.43 | false |

- 20s template-mode Brief → templates []、needsInput true（无命中不默认）。
- 与 B/C/D 联调：C 的 `bin/video.mjs` 用字符串 root 调 `loadLibrary(rootDir)`、`await retrieve(brief,{library,root,limit})`、
  `await searchLibrary(query,{library,root,limit})` 均兼容（A 模块为同步函数，await 无副作用）；D 的
  `acceptance.test.mjs` D2/D3 断言（warnings 空、卡片合法、硬过滤、needsInput）实测满足。
- C CLI 实测（只读调用 A 模块）：
  `node v2/bin/video.mjs library search "kinetic title bold" --json` → style/kinetic-type（15.4）/ template/kinetic-card（11），confidence 0.93；
  `node v2/bin/video.mjs plan v2/fixtures/brief-*.json` 三条 fixture 均产出符合 02-schema 的 RenderPlan
  （generated 15s→editorial-swiss 4 scenes；template 10s→kinetic-card；auto 12s/9:16→generated）。
- 未改 schema 字段；未触碰写域外文件。
