# Changelog

All notable changes to `dsh-motion` are generated from git history by
[`scripts/changelog.mjs`](scripts/changelog.mjs) using
[Conventional Commits](https://www.conventionalcommits.org/).

The file is generated; do not edit it by hand. To regenerate it:

```bash
node scripts/changelog.mjs --output CHANGELOG.md
```

Each entry ends with the short commit hash. Merge commits and release
bookkeeping commits (`chore(release): …`, `chore(changelog): …`) are omitted.
Versioning policy: [VERSIONING.md](VERSIONING.md). Release process:
[docs/RELEASE.md](docs/RELEASE.md).

## 0.14.7 - 2026-12-05

### Bug Fixes

- **dsh:** drop the detail document so the Plugin Manager page shows the README (`ddc5469`)

## 0.14.6 - 2026-12-05

### Bug Fixes

- **brand:** restore the README lockup and add a DSH detail feature image (`f98a170`)

## 0.14.5 - 2026-12-05

### Features

- **dsh:** export the bundle icon and use a markdown README banner (`85b550a`)

## 0.14.4 - 2026-12-05

### Features

- **brand:** finalize the bracket-play mark (v7) and height-balanced lockups (`c939d52`)
- **brand:** use the app icon in the marketplace listing payload (`df13e9e`)
- **brand:** add the dsh-motion logo suite and README lockup (`bf5fe96`)

## 0.14.3 - 2026-12-05

### Bug Fixes

- **render:** drop file: from the scene allowlist, assert WebRTC stubs, add platform render smoke (`02e8f25`)

## 0.14.2 - 2026-12-05

### Bug Fixes

- **render:** close the remaining scene-network isolation gaps (`81bf10f`)

### Chores

- **deps:** upgrade ESLint to v10 and fix the new lint findings (`fa8b07a`)

### Other Changes

- docs+ci: close the P2 review follow-ups (`c994344`)

## 0.14.1 - 2026-12-05

### Refactoring

- single source of truth for repository file contracts (`4ac94b6`)

### Documentation

- **render:** add draft vs delivery encoding guidance, rule out x264 preset for speed (`260daeb`)
- **versioning:** record the npm deprecation of 0.0.0-stage (`82bf7fd`)
- describe the actual main merge gate (`63bea70`)

### Chores

- **ci:** keep Dependabot on minor/patch for the dev toolchain (`f28f800`)

## 0.14.0 - 2026-12-05

### Features

- **ci:** gate quality and coverage, harden release automation (`dd0d7db`)

### Bug Fixes

- **render:** enforce scene isolation and honor binary overrides (`462d138`)

### Documentation

- make English canonical and fix compliance/documentation drift (`f844540`)

### Chores

- **assets:** drop Lemo-derived showcase clips and shrink the preview image (`1565332`)

## 0.13.6 - 2026-12-05

### Bug Fixes

- **locale:** restore dsh-motion display name (`6304993`)
- **render:** allow slower headless Chrome startup (`54d9031`)
- import MotionError in the approvals tool (`dd48906`)

### Documentation

- route usage questions to GitHub Discussions (`597eed6`)
- add funding metadata and sponsor links (`e17d59e`)

### Tests

- validate runnable examples in CI (`f8cd59c`)

### Chores

- complete project governance, docs, release, and CI infrastructure (`a38e814`)

## 0.13.5 - 2026-12-05

### Bug Fixes

- **package:** keep npm description under the length limit (`1a3fd23`)

## 0.13.4 - 2026-12-05

### Documentation

- rewrite descriptions and add localized README (`ceead47`)

## 0.13.3 - 2026-12-05

### Bug Fixes

- **review:** fail planned audio missing; clean stale docs (`43a2546`)

## 0.13.2 - 2026-12-05

### Bug Fixes

- **audio:** always read audio.bgm; --cues only controls SFX (`1a6db64`)

## 0.13.1 - 2026-12-05

### Bug Fixes

- **audio:** bgm.seek is source in-point; add delay/duration (`3548151`)

## 0.13.0 - 2026-12-05

### Breaking Changes

- background-music gate, cue-based SFX, auto music picker (`5bb561c`)

## 0.12.0 - 2026-12-05

### Breaking Changes

- freeform motion plugin 0.12.0 (`17d19a6`)

## 0.11.8 - 2026-12-05

### Bug Fixes

- close frames gate bypass (`492954f`)

> **Not published to npm.** The tag is kept for history, but the release run was cancelled: this version was never published to npm, and 0.12.0 superseded it.

## 0.11.7 - 2026-12-05

### Features

- restore narration TTS + audio mix/mux (`307d637`)

## 0.11.6 - 2026-12-05

### Features

- conditional narration then captions gate (`ad4d8fd`)

## 0.11.5 - 2026-12-05

### Bug Fixes

- verify gate/scaffold end-to-end; fix aspect scene and captions (`2374074`)

## 0.11.4 - 2026-12-05

### Features

- restore project scaffold and real style candidates (`9d785d4`)

## 0.11.3 - 2026-12-05

### Bug Fixes

- restore full v0.10.x brief gate semantics (`2beb6b1`)

## 0.11.2 - 2026-12-05

### Features

- restore fixed seven-question brief gate (`a725704`)

## 0.11.1 - 2026-12-05

### Features

- allow 10-minute briefs; raise duration cap to 600s (`1df854c`)

## 0.11.0 - 2026-12-05

### Features

- **v4:** agent-authored HTML/Canvas scenes with JPEG->ffmpeg direct render (`1960144`)

### Continuous Integration

- install ffmpeg for render tests and release (`bfe9dca`)

## 0.10.3 - 2026-10-29

### Performance

- **probe:** 帧数读容器头 + 空镜扫描 480p 下采样，600s 片 112s → 12s (`4c2152b`)

### Documentation

- **release:** 0.10.3 版本摘要（probe 提速） (`ab512c1`)

## 0.10.2 - 2026-10-26

### Bug Fixes

- 会话工作目录改走 workingDirectory 服务，取不到就报错 (`a15f32c`)

## 0.10.1 - 2026-10-26

### Bug Fixes

- 项目集按会话 cwd 定位，不再误用插件进程 cwd (`2f25c74`)

## 0.10.0 - 2026-10-26

### Breaking Changes

- 需求卡点固定七题；项目集收敛到会话工作区 (`177b879`)

## 0.9.1 - 2026-10-26

### Documentation

- **release:** add version summary and Releases table to README (`9bcc70b`)
- **market:** declare storefront screenshots (`598f40e`)

### Continuous Integration

- **release:** create GitHub Release for pushed tags (`4cfd1af`)

## 0.9.0 - 2026-10-26

### Features

- **release:** 0.9.0 project roots, approvals, timeline, TTS/VFR (`d4a0f68`)

### Chores

- ignore local projects directory (`d8393c6`)

## 0.6.0 - 2026-10-26

### Features

- **narration:** add free edge-tts pipeline with word timings and mix (`5f1fd74`)

## 0.5.0 - 2026-10-25

### Features

- **approvals:** make the requirements gate real (structured brief + frames blocked) (`73cc7cc`)

### Documentation

- record the 0.4.3 preflight baseline (3 calls, ~12s to first frame) (`e897103`)

## 0.4.3 - 2026-10-25

### Features

- fold env preflight into one motion_doctor call, cached by fingerprint (`b040add`)

### Bug Fixes

- **cache:** expire at the TTL boundary so ttl=0 never hits (`f1a46e7`)

## 0.4.2 - 2026-10-25

### Bug Fixes

- honor render format and enforce CFR by frame count (`8f38517`)

## 0.4.1 - 2026-10-25

### Bug Fixes

- refuse motion_render without an approved checkpoint (`0089e99`)

## 0.4.0 - 2026-10-25

### Features

- tier the confirmation gate and add an approvals ledger (`35bcbe8`)
- block execution until script, storyboard and delivery are confirmed (`a46d2cd`)
- add audience and narration to pre-flight checkpoint (`f1b9cb2`)
- add pre-flight requirement checkpoint (`4d3c049`)

### Bug Fixes

- stabilize inspect fps, post CFR and storyboard caption (`f8b9a70`)

### Documentation

- treat CJK glyph morph as an explicit non-goal (`0802581`)
- add P0 iteration budget from the 882s diagnostic (`01af269`)

## 0.3.0 - 2026-10-25

### Features

- add explicit style routing registry and CLI (`bafaaaa`)
- add 3b1b and whiteboard styles with demos (`e9bfe4e`)

### Refactoring

- align style metadata with Lemo schema (`9d0f02f`)

### Chores

- keep local test renders in ignored out/ (`0664bd8`)

## 0.2.0 - 2026-10-25

### Features

- adopt Lemo styles, frames-first dev loop, showcase demos (`11a1f6f`)
- **doctor:** report plugin source; add ops unit tests (`0a2fd63`)
- **style:** add dark-editorial system and Euler reference (`721801f`)

### Bug Fixes

- **probe:** honor frame count, detect limited-range blanks, report post output (`f828358`)

### Documentation

- add maintainer guide for switching plugin versions (`07ce95d`)
- document trusted publishing, npm >= 11.5.1, processing delay (`eaaaf1c`)

### Chores

- **episodes:** drop films from git, keep sources and compressed posters (`4835fcf`)
- ignore render intermediates and generated audio (`b5b90c9`)
- **style:** compress preview, drop duplicated reference sources (`4ed5d5a`)

## 0.1.1 - 2026-10-25

### Documentation

- release with trusted publishing (`0e2dcd3`)
- add npm badge (`e69ed82`)
- mark as unofficial community plugin (`ec4f486`)

### Continuous Integration

- upgrade npm for OIDC trusted publishing (`187c0ac`)
- trusted publishing on tag (`f6c68c3`)

## 0.1.0 - 2026-10-25

### Chores

- add repository/homepage/bugs (`74ddcc7`)

### Other Changes

- dsh-motion 0.1.0: code-generated math/science animation tools for DSH (`d8b54db`)
