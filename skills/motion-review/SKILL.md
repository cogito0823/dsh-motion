---
name: motion-review
description: "动画成片与帧的验收/问题分级：用 motion_html_frames 抽帧目检，按 P0/P1/P2 判空白、压字、出画、节奏、风格和规格问题，输出 PASS/WARN/FAIL 修复清单。审片、改片、交付前自检时读这个；不评 10 分制。"
---

# motion-review · 抽帧审查与 P0/P1/P2

> 审查的对象是**真实帧**，不是代码，也不是感觉。
> 结论只有 **PASS / WARN / FAIL + 问题计数**；不打分、不排审美名次。

---

## 0. 五条铁律

> **默认只做 P0 技术/交付检查。P1/P2 里的审美、节奏、风格判断，只有在用户明确要求“评审风格/节奏/观感”时才启用；否则不要用它们当交付门槛。**
>
> 如果门禁要求旁白/BGM，必须先 `motion_narrate` / `motion_audio_mix` 出带音轨成片再终审；静音底片会因缺音轨判 FAIL。

1. **不看图不写结论**：每条问题都要能给出“scene + 时间 + 帧图路径 + 现象”。
2. **不评 10 分制**：禁止 `8.5/10`、星级、“整体 85 分”、“比上一版好 10%”这类输出。只有 PASS / WARN / FAIL 和 P0/P1/P2 清单。
3. **P0 不清零 = FAIL**：P1 未修只能 WARN（必须在 REVIEW 写接受理由），绝不能悄悄 PASS；P0 一条都不行。
4. **审查者不改结论**：不许为了交付把 FAIL 改成 PASS、删 issue、改数字。只能修 scene 后重审。
5. **交付 review 是全片 review**：`motion_review` 默认是全片交付门；只有配合短样本渲染（`motion_html_render({ frames: N })`）迭代时才加 `allowPartial: true`。短样本 review（哪怕 PASS）不能当交付结论。

---

## 1. 审查输入

| 输入 | 从哪来 | 看什么 |
|---|---|---|
| 项目定义 | `brief.json` / `plan.json` / `scenes.json` / `storyboard.json` | 时长、fps、画幅、幕序、每幕意图与 mustInclude |
| 帧 | `motion_html_frames({ project, times })` → `frames[]`（绝对 PNG 路径）+ `captures` + `audit.issues` | 首帧、入场中、中段、尾帧、切点、快速段 |
| 成片 | `motion_html_render({ project })` → `mp4` + `probe` | 规格（分辨率/fps/CFR）、整体节奏 |
| 工具报告 | `motion_review({ project, video?, allowPartial? })` → 写 `REVIEW.md` / `review.json`，返回 `verdict`（`PASS` / `WARN` / `FAIL`） | 客观项基线，不能代替目检 |
| 审计 | `motion_html_frames.issues[]`（code/severity/message/scene）、`motion_probe({ video })` 的 `blank` | 契约、禁止 API、空白帧；可选 `window.__audit()` 查文本盒/字号/对比度 |

`project` 传项目名（`dsh-motion-projects/<slug>`）或项目路径；`times` 是字符串数组。工具出错返回 `{ ok: false, error: { code, message, issues?, hint? } }`，按 code 修项目。

**短样本 vs 交付**：

- `render` 只渲了短样本（`frames: 12` 之类）时，review 必须 `allowPartial: true`，否则会因帧数/时长不足判 FAIL——这是工具的**正确行为**，不是缺陷；
- `allowPartial` 只表示“这一段是我抽来迭代的”，**不改变** PASS/WARN/FAIL 的判定口径；
- 交付前必须全片 `render` + 全片 `review`（不带 `allowPartial`），用短样本 review 交差视为伪造验收。

---

## 2. 抽帧计划（要覆盖边界，不是均匀扫）

均匀间隔抽帧会漏掉首帧空、尾帧黑、切点闪。按下面的点抽（`times` 示例都取自 `hook 0–4 / point 4–10 / close 10–15` 这支 15s 片）：

| 抽帧点 | `times` 写法 | 查什么 |
|---|---|---|
| 每幕首帧（局部 0） | `["hook:0", "point:0", "close:0"]`（等价绝对 `["0","4","10"]`） | 首帧非空；本幕核心内容已可见 |
| 每幕入场中 | `["hook:0.3", "point:0.3", "close:0.3"]` | 入场是否成立；有没有闪一下/跳变 |
| 每幕中段 | `["hook:2", "point:3", "close:2.5"]` | 构图、可读性、是否死帧 |
| 每幕尾帧 | `["hook:end", "point:end", "close:end"]` | 收束画面；该幕信息是否讲完 |
| 切点两侧 | `["3.95", "4.05", "9.95", "10.05"]`（绝对秒） | 硬切/连续是否成立；切点闪白/闪黑 |
| 快速段 | 绝对秒每 0.5–1s 一帧 | 关键动作有没有被跳过；节奏是否过赶 |
| 片头/片尾 | `["0", "end"]` | 开场 1s 是否有信息；最后一帧是否有效 |

- 写法约定：`"4.0"` = 全片绝对秒；`"point:0.5"` = point 幕内局部 0.5s；`"end"` / `"point:end"` = 片尾 / 该幕尾帧；省略 `times` 时每幕抽一张中段帧。`captures` 会回显每张图对应的 scene 与时间，**以 captures 为准**核对。
- 一支 15s/3 幕的片，通常 **12–20 帧**才能覆盖；只抽 3–4 帧不算审查。
- 9:16 / 1:1 项目按各自画幅抽帧；必须确认不是把 16:9 版式直接塞进竖屏（左右出画 / 上下大黑边）。
- 每抽完一轮，用 `read_image` 真的逐张看；必要时把相邻帧并排对比。

---

## 3. P0 · 阻断（任何一条 → FAIL，修完重渲染再交）

| 类别 | 判定 | 快速确认 |
|---|---|---|
| 契约 | scene 缺 `window.render(t)` 或 `window.__ready`；命中 `Date.now` / `Math.random` / 网络 / CSS transition | `motion_html_frames.issues[]` 静态审计；`window.__audit` 可选 |
| 规格 | 分辨率 / fps / 画幅与 brief 不符；`plan` 与 `scenes.json` 不一致；`sum(duration)` 超 ±1 帧 | 工具报告 + 手算帧数 |
| 空白 | 任一 scene **首帧空白**（纯底/骨架）；成片 `blankCount > 0`；尾帧黑屏 | 抽首帧图 + probe 报告 |
| 死帧 | 连续 >1.5s 画面完全静止且无信息推进 | 相邻帧 diff ≈ 0 |
| 出画 | 文字/关键图形被画面边缘裁切，或超出安全区 | 看帧四边；安全区 1920×1080 → 96px，1080 宽 → 54px |
| 压字 | 两块可读文字重叠，或文字压在图案/纹理上不可读 | 看帧；`__audit()` 的 box 相交 |
| 不可读 | 正文对比度 < 3:1；正文/说明字号 < 26px；细字重中文发虚 | 取色算对比度；对照字号 |
| 内容错 | 幕序错、主题跑、mustInclude 漏讲；错别字；公式恒等不成立 | 对照 storyboard；公式自己代数验证（v4 默认不注册 `formula_check`，别调用不存在的工具） |
| 运行 | 渲染报错/超时/丢帧；scene 404；浏览器控制台异常 | 工具 errors / 重跑一次确认可复现 |

> 判定要落到“哪一帧”：例如“P0 · blank · `point` scene t=4.0（out/frames/point/frame-000001.png）首帧只有底色”。

---

## 4. P1 · 交付前应修（用户要求审美评审时才启用；未修 → WARN）

| 类别 | 判定 | 修法 |
|---|---|---|
| 开场 | 前 1s 没有信息（观众不知道该看哪） | 首帧就给标题/主图；动作从 0s 开始但不空 |
| 节奏 | 死帧 0.8–1.5s；全片匀速没有缓急；动作 <0.15s 一闪而过；收尾拖 1s 以上 | 调 `plan.duration` 与 scene 的拍点；每幕 1–2 个动作拍 |
| 转场 | 硬切没有动机；切到相似构图看不出换幕；连续镜头元素跳位 | 切点换构图/换色块；或让签名元素跨幕延续 |
| 层级 | 一帧 >2 个视觉焦点；标题与正文大小差 <2 倍；留白不均 | 删元素；拉开字号层级；对齐网格 |
| 可读性 | 行长 >40 中文字；行距 <1.4；正文压图案；页脚贴边 | 拆句/缩版心；加底衬；回安全区 |
| 风格 | 出现第二个强调色；字体层级漂移；材质忽有忽无；运动词汇不统一；只有淡入、没有运动设计（仅当用户要求评估节奏时提） | 回到 `storyboard.design` 收敛 tokens |
| 内容 | 画面与 storyboard 意图不符；一屏信息过载 | 改分镜或拆幕，不改工具 |

---

## 5. P2 · 打磨（用户要求审美评审时才启用；可排期，不阻断）

- 字距、标点、避头尾、孤字；
- 8px 网格对齐、细线粗细统一；
- 缓动曲线（entry/exit 不同曲线）、动作余韵；
- 颗粒/暗角强度（grain 0.04–0.10，vignette 0.03–0.06）；
- 首尾帧的余韵（最后 0.2s 不突然断）；
- 留档：帧图命名、attribution、README/REVIEW 的可读性。

---

## 6. 判定与计数

工具的 `motion_review` 只返回三档 `verdict`；映射到 P0/P1/P2 的口径如下：

| verdict | 条件 | 能否交付 |
|---|---|---|
| `PASS` | P0 = 0 且 P1 = 0 | 可以交付 |
| `WARN` | P0 = 0，但 P1 > 0（或存在 P2 记录） | 修完 P1 再交；确实不修的 P1 必须逐条写接受理由，仍不评 PASS |
| `FAIL` | P0 ≥ 1 | 不许交付；修完重渲染重审 |

```text
P0: 0 · P1: 0 · P2: 5 → PASS
P0: 0 · P1: 2 · P2: 5 → WARN（逐条写接受理由或修掉）
P0: 1 · P1: 3 · P2: 2 → FAIL（逐条列修复清单）
```

- 说 PASS 就必须给证据（帧图路径、帧数、规格数字）；不存在“差不多通过”“视觉上还行”。
- 任何分数（10 分制、星级、百分比好坏）都不进 REVIEW。
- 短样本 review 的结论只对“样本”有效；交付结论必须来自全片 review。

---

## 7. `REVIEW.md` 结构（`motion_review` 生成，人可补注）

工具会写 `REVIEW.md` + `review.json`（含 `checks` / `issues` / `probe` / `blank`，没有审美分）。人工补注可参考下面结构；**不要改工具写的结论数字**：

```markdown
# REVIEW · <project>

## 结论
FAIL / WARN / PASS（P0: n · P1: n · P2: n）

## 规格
- 分辨率 1920×1080 / fps 30 / CFR / 时长 15.000s / 帧数 450
- 抽帧覆盖：hook 0–4（4 帧）、point 4–10（7 帧）、close 10–15（4 帧）

## P0
- [ ] point t=4.0（out/frames/point/frame-000001.png）首帧只有底色 → scene 缺 render(0) 初始化

## P1
- [ ] close 动作拍不足，10.0–13.0 静止 3s → 在 11s/12s 加两拍

## P2
- [ ] 标题字距略紧

## 人工复检
（可选，写与工具结论不同的独立观察）
```

规则：`motion_review` 生成的部分不要手改结论；人工补充另起一节并注明来源（例如“人工复检”）。

---

## 8. 修复回路（审查者也是修的人）

1. **定位**：issue → 对应 `scene` + `t`；打开该帧看，不靠猜。
2. **归因**：是 scene 代码问题、`plan` 时间轴问题、还是 `storyboard.design` 的 token 问题？
3. **改一处 → 重抽同一组 `times`**：前后帧对比，确认只修了目标问题、没引入新问题。
4. **重渲染 → 重 review**；最多 3 轮。
5. 3 轮仍 FAIL：把 P0 的复现步骤、帧图、已试修法写清楚，交回 director/人，不要强推交付。
6. **抽帧/审计失败是修 scene 的信号**：`motion_html_frames` 返回 `ok:false` 且 `error.issues` 列出契约违规（缺 `window.render` / `__ready` / 禁止 API）时，改 scene 代码；不要改插件、不要放宽/绕过审计。

---

## 9. 常见误判（AI 审查最容易犯的 6 个错）

1. **“看起来不错”**：没有帧图路径的结论都无效。
2. **代码里有淡入 ≠ 画面有淡入**：CSS/JS 写了不代表真的作用在帧上，必须看帧。
3. **静态审计 `issues=[]` 就等于画面合格**：审计只查契约与几何，查不了节奏、风格、观感。
4. **只看一帧就 PASS**：一帧漂亮可能前后全塌；必须覆盖切点与尾帧。
5. **只抽均匀间隔**：会恰好错过首帧空、尾帧黑、切点闪。
6. **拿 16:9 的帧审 9:16 的片**：画幅错了，所有安全区判断都失效。

---

## 10. 收尾检查表

- [ ] 每幕首/中/尾 + 切点都抽了帧，并逐张看过；
- [ ] P0 清单为空（或已全部修复并复验）；
- [ ] P1 清单为空，或有书面接受理由；
- [ ] 结论是 PASS/WARN/FAIL + 计数，没有任何分数；
- [ ] `REVIEW.md` 的结论没有被手改；`review.json` 与之一致；
- [ ] 规格数字（分辨率/fps/帧数/时长/CFR）来自工具，不是估的；
- [ ] 修复后重新抽帧/渲染的证据在 `out/` 里可查；
- [ ] 交付 review 是全片（无 `allowPartial`）；若用过短样本 review，明确标注它不是交付结论。
