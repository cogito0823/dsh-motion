# Lead · Integration Checklist

## 契约

- [x] `docs/p0-contracts.md` 冻结
- [x] `design.json` / `tokens.json` / `tokens.css` 在 scaffold 后存在
- [x] `templates/html/index.html` 链接 `./tokens.css`、`./composition.css`、`./engine.js`
- [x] `?t=` / `?audit=1` / `window.__setTime` 可用
- [x] route `editorial-swiss` 的 LOOK/BANNED/Signature 完整

## 代码

- [x] `lib/design.js` 单测
- [x] `scripts/scaffold.mjs --route` 生成可跑项目
- [x] `scripts/compose.mjs frames/render`
- [x] `scripts/check.mjs` 0 error
- [x] `scripts/snapshot.mjs` 两张 sheet
- [x] `scripts/lookbook.mjs` HTML
- [x] `python/motionkit` 单测
- [x] `package.json` scripts/files 更新
- [x] `lib/ops.js` 旧测试不回归

## 产物

- [x] `showcase/editorial-euler/out/final.mp4` 15s / 1920x1080 / 30fps
- [x] 3 帧无压字/出画
- [x] `REVIEW.md` P0/P1/P2
- [x] `docs/team/*/PROGRESS.md` + `DECISIONS.md`

## 最终命令

```bash
npm run check
npm test
npm run smoke
npm run test:p0
node scripts/check.mjs showcase/editorial-euler --json
node scripts/snapshot.mjs showcase/editorial-euler --review
```

## 结果

- `showcase/editorial-euler/final/editorial-euler.mp4` 1920×1080 / 30fps / 450 帧 / 15.000s / CFR，`motion_probe` blankCount 0。
- `check` 0 error / 0 warn；`test` 全绿（26 项 test-p0 + 18 项 motionkit）；`smoke` 通过。

## 已知风险

- Chrome headless 需要 `--no-sandbox --disable-gpu-sandbox`（本机已验证）。
- 450 帧渲染实测约 73 s（CDP 常驻 Chrome）；用后台 job。
- HF CLI 不可用；`composition: html` 是 HF-compatible fallback。
- 平台/合成并行时，tokens.css 可能先由 fallback 占位，最终以 resolver 为准。
