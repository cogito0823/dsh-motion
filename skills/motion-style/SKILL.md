---
name: motion-style
model-invocable: false
description: "把参考（Lemo / 品牌 / 作品 / 用户自由描述）转译成自己的色板、字体、材质与运动语法：只借语法、不复制具体内容。只有用户明确要求风格转译或统一系列视觉时才读；不默认加载。"
---

# motion-style · 从参考到自己的画面语言

> 参考是**语法书**，不是素材库。
> 目标：从参考或用户描述里提炼一套**能落到每帧代码里**的 tokens（色/字/材质/构图/运动/签名）；没有 Lemo 参考时，以用户描述为第一依据。

---

## 0. 能借 / 不能借（先划线）

| 可以借（语法） | 不能借（内容/表达） |
|---|---|
| 配色关系（底色、墨色、唯一强调色） | demo 的具体文案、标题、logo |
| 字体性格（几何 / 人文 / 等宽 / 衬线）与字号层级 | demo 的图片、纹理贴图、字体文件 |
| 材质做法（颗粒、纸纹、网点、扫描线、光晕） | demo 的分镜顺序、标志性画面、签名运镜 |
| 构图密度（留白比例、对齐方式、母题位置） | 像素级复刻某一帧的布局 |
| 运动词汇（画线 / 揭示 / 砸字 / 硬切 / 推近） | 把 demo 当成品播放、截帧当 preview 交付 |

一条判定：**内容必须 100% 来自本案 brief**；画面只保留参考的“语法基因”，不保留它的“具体表达”。

---

## 1. 参考从哪来

1. `motion_library({ query, limit })` 搜题材（英文 + 中文各一次），或直读 `v2/library/lemo/index.json`。
   返回的 `reference` 里有：`styleUrl`（风格包 STYLE.md 的原始 URL）、`cached`、`localStylePath`、`demoEntry`。
2. 读资料优先级：
   - `localStylePath` 下有 `STYLE.md` / `tokens.json` / `preview` → 直接读；
   - 否则 `web_fetch(reference.styleUrl)` 读 STYLE.md 文本（只读风格说明）；
   - 都没有 → 用 `nameZh` / `category` / `demoTitle` 做语义转译。
3. **绝不 `web_fetch` `demoEntry`，绝不下 demo 资源、绝不把 demo 截图当参考板**。需要“看效果”时，把语法写进自己的 scene 再看帧。
4. 记 license：Lemo 风格/文档 CC-BY-NC-4.0（非商业），代码 MIT。`storyboard.json.attribution` 里写清来源；商用项目只学语法，不搬受版权保护的具体表达。

---

## 2. 六层提取表（读到什么 → 落成什么 token）

| 层 | 从参考资料里找什么 | 落成 design token | 约束 |
|---|---|---|---|
| 色 | 底色/墨色/次墨/唯一强调色；冷暖、明度关系 | `palette: { bg, ink, muted, accent }` | 3–5 个值；全片**只有一个** accent |
| 字 | 字体性格、字号层级、字重对比、字距、是否等宽 | `type: { title, body, label }` 三个 CSS font 字符串 | 只用系统字体栈；不引 webfont |
| 材质 | 颗粒 / 纸纹 / 网点 / 扫描线 / 光晕 / 细网格 | `texture: { grain, vignette, ... }` 参数 | 最多 2 层；同片强度一致 |
| 构图 | 版心、留白密度、对齐、母题位置、出血习惯 | `space: { safePx, titleBaseline, grid }` | 可读内容进安全区；对齐到 8px |
| 运动 | 动词（draw-on / mask-reveal / type-slam / cut / pan / scale-zoom）、拍长、缓动 | `motion: { verbs, ease, beat }` | 2–3 个动词，全片复用；单拍 0.15–0.8s |
| 签名 | 一个跨幕连续、可被记住的元素 | `signature: { element, rule }` | **自己设计**，不复刻 demo 的 signature shot |

参考数量由项目决定：可以 1 个主参考，也可以没有 Lemo、完全按用户描述；不要为了凑 token 强行套 Lemo。

---

## 3. 从“文字描述”到“可执行数字”

写完 tokens 后必须回答“代码里写什么值”，不然 scene 里会各自发明：

- **色**：全部给 hex。标题对底对比 ≥ 4.5:1，正文 ≥ 4.5:1，装饰元素可放宽但别低于 3:1。
- **字**：标题 96–160px、正文 40–56px、label/caption ≥26px；中文正文行高 1.5–1.7；标题字距可收紧 1–2%。
- **动**：起手 0.15–0.35s；主运动 0.5–1.2s；落定后留 0.2s 静帧；每幕 1–2 个动作拍，不要全片匀速淡入。
- **构图**：安全区 5%（1920×1080 → 96px，1080 宽 → 54px）；版心宽度 60–80%；标题基线一条水平线统一。
- **材质**：grain 0.04–0.10；vignette 0.03–0.06；细线 2–4px；网格透明度 ≤ 12%。

不属于“数字”的（情绪、叙事意图）不要写进 token；写进 `storyboard.scenes[].intent`。

---

## 4. 风格卡模板（写进 `storyboard.json.design`）

```json
{
  "styleRefs": ["lemo/blueprint"],
  "attribution": "Style references: Lemo-Opuscar / blueprint (CC-BY-NC-4.0, non-commercial)",
  "design": {
    "palette": { "bg": "#0E2A47", "ink": "#DFEAF5", "muted": "#8FA9C0", "accent": "#F2B134" },
    "type": {
      "title": "700 140px \"PingFang SC\", \"Noto Sans SC\", sans-serif",
      "body": "400 44px \"PingFang SC\", \"Noto Sans SC\", sans-serif",
      "label": "500 26px ui-monospace, \"SF Mono\", Menlo, monospace"
    },
    "space": { "safePx": 96, "titleBaseline": 520, "grid": 8 },
    "motion": { "verbs": ["draw-on", "cut"], "ease": "easeOutCubic", "beat": 0.35 },
    "texture": { "grain": 0.06, "vignette": 0.04, "gridAlpha": 0.10 },
    "signature": { "element": "一条贯穿全片的尺寸标注线", "rule": "每幕从不同边进入，最后收成结论下划线" }
  }
}
```

规则：design 是**唯一 token 源**；每幕只取子集抄进 scene 常量，不要各幕另写一套。

---

## 5. 三个转译样例（借语法，不抄内容）

样例只描述**语法**，不是任何 demo 的画面。落地时换成自己 brief 的构图。

### 5.1 `lemo/blueprint`（工程蓝图）→ 技术解释型

- 语法：深蓝图底 + 浅色细线 + 等宽标签 + 网格与尺寸标注；直线、直角、剖面。
- tokens：bg `#0E2A47`、ink `#DFEAF5`、accent `#F2B134`（唯一暖色标注）；label 等宽 26px。
- 运动：`draw-on`（线按 t 逐段画出）、`cut`（换图别硬切）。
- 签名：一条尺寸标注线贯穿三幕。
- 适合：原理图、几何证明、机械结构、矩阵乘法。

### 5.2 `lemo/risograph`（孔版印刷）→ 叙事/科普

- 语法：2–3 个专色、色版叠印错位（2–6px 偏移）、纸纹、粗网点。
- tokens：只留 2 个专色 + 纸色；所有色块用 `mix-blend-mode: multiply`（canvas 用 `globalCompositeOperation='multiply'`）。
- 运动：`mask-reveal`（色版先后“印”上来）、轻微位移模拟套印。
- 材质：grain + 网点；全片强度一致。
- 注意：错位是刻意的但必须稳定（固定偏移量，不随 t 抖动）。

### 5.3 `lemo/swiss-motion`（瑞士动态排版）→ 观点/宣言

- 语法：大留白、严格网格、无衬线大字、单一红点/红线、信息层级克制。
- tokens：纸白/墨黑 + 一个红 accent；标题 120–160px；页脚 label 等宽。
- 运动：`hard cut` 换屏 + `mask-reveal` 出字；不做花哨缓动。
- 签名：红点从标题旁出发，跨幕走到结论处。
- 注意：留白就是内容，别为了“丰富”加东西。

---

## 6. 反抄三问（写进 REVIEW 前自检）

1. **换标题测试**：把画面里的文字全部换成别的句子，画面还像“我的片”吗？像 demo 截帧 → 改构图/母题，不要只换文案。
2. **并排测试**：把成片关键帧和 demo 关键帧并排，如果布局/运镜/母题重合到一眼同源 → 重做这一帧。
3. **来源测试**：文案、图、分镜里有没有任何一项来自 demo？有 → 换成 brief 自己的。

再加两条硬检查：

- 素材：没有 demo 字体/图片/贴图/视频帧；所有素材要么 canvas 现画，要么 brief 自带。
- 标注：`brief.styleRefs`、`storyboard.attribution` 与 REVIEW 里的风格来源一致，license 写对。

---

## 7. 常见问题

| 问题 | 症状 | 修法 |
|---|---|---|
| 多风格拼接 | 每幕像不同片 | 只留 1 主 + 辅助元素的 1 个特征 |
| tokens 没收敛 | 每幕自己写色/字 | 回 §4 统一 design，再逐幕抄子集 |
| 只借形状不借运动 | 静帧像、动起来不像 | 把 §2 的运动动词真的写成 `render(t)` 逻辑 |
| 风格盖过内容 | 画面花，看不清观点 | brief 优先；删装饰到只剩签名元素 |
| 像 demo | 布局/运镜同源 | 走 §6 三问，重做构图与签名 |
| license 风险 | 商用项目用了 CC-BY-NC 的具体表达 | 只留语法，换成原创母题，记录出处 |

---

## 8. 收尾检查表

- [ ] 有风格依据（Lemo / 自定义描述 / 品牌规范），并在 storyboard 记录 `styleRefs` 或 `styleText`；
- [ ] design 六层齐全：palette / type / space / motion / texture / signature，且都是可执行数字；
- [ ] 每幕只从 design 取子集，全片无漂移；
- [ ] 反抄三问通过：换标题测试、并排测试、来源测试；
- [ ] 没有 fetch demo、没有 demo 素材进了项目；
- [ ] 转译结果是“自己的画面语言”，不是 demo 截帧的复刻。
