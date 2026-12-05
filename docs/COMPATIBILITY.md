# Compatibility

This page records which host, runtime, and platform versions `dsh-motion` has
actually been run against, which ones are expected to work but have not been
exercised, and how to diagnose the common mismatches. It is deliberately
conservative: **"tested" means someone ran it and observed the result**;
everything else is marked as expected or unknown.

- Current package version: **0.14.6**.
- Runtime requirements and versions: last verified **2026-12-05** (0.14.0); 0.14.1 was
  documentation/tooling only, 0.14.2 hardened scene-network isolation, 0.14.3 removed
  `file:` from the scene allowlist (both covered by the CI isolation tests), and 0.14.4–0.14.6
  change only the brand/README, the Plugin Manager icon and its detail image — none
  re-verified the platform matrix.
- Versioning and support window: [`../VERSIONING.md`](../VERSIONING.md).
- Release process (this page is reviewed during each release):
  [`RELEASE.md`](RELEASE.md).

## How to read this page

| Status | Meaning |
| --- | --- |
| **Tested** | Ran successfully on this exact component version at least once for 0.14.0 (0.14.1/0.14.4/0.14.5/0.14.6 are docs/brand only; 0.14.2/0.14.3 change only the scene-network sandbox, exercised by CI). |
| **Expected** | Works by design / has been used, but was not verified on that exact version for this release. Report a problem if it does not. |
| **Not supported** | Known not to work or explicitly out of scope. |

Versions move quickly (especially Chrome and FFmpeg). A "tested" row is a data
point, not an upper bound: newer versions are expected to work unless the
component changes a feature this plugin depends on. The reverse is not true —
untested combinations are not covered by a compatibility promise.

CI does not install DeepSeek Harness and does not exercise the plugin inside a
DSH session. DSH-host compatibility is verified manually; the Node/render code
paths are covered by CI (see the matrix below). CI also runs `check` + `smoke`
on macOS and Windows, but not the render suites or a DSH session there.

The 0.14.0 line adds **development-only** tooling: `npm ci` installs eslint and
TypeScript for `npm run lint` / `npm run typecheck`, and the `coverage (node 22)`
CI job enforces a line-coverage threshold. None of that is a runtime
dependency: the published package still has no runtime dependencies and no
install scripts, and users do not need Node's dev tooling installed.

## Hard requirements

These are the components the package needs. `motion_doctor` checks them before
a project starts and returns `ready: false` (or a warning) when something is
missing.

| Component | Requirement | Checked by | Notes |
| --- | --- | --- | --- |
| Node.js | **>= 22** (`engines.node`) | `npm`, `motion_doctor` | Node 22 is the first LTS with a usable global `WebSocket`, which the CDP client uses. Node 20 and older fail at render time. `engines` is advisory for npm (it warns, it does not block); `motion_doctor` reports the real check. |
| DeepSeek Harness | A release that registers the Cordis plugin contract and `tools` service; `skills` and `workingDirectory` services are used when present | manual | The package declares **no** `engines.dsh` / `peerDependencies` DSH pin, so npm cannot enforce a host version. See the DSH section below. |
| Chrome / Chromium | An executable with headless mode and CDP `Page.captureScreenshot` (JPEG) | `motion_doctor` | Google Chrome, Chromium, Edge, Brave, and Playwright `chrome-headless-shell` caches are discovered. Override with `MOTION_CHROME`. No GPU is required for the default render path (`--disable-gpu` is passed for determinism); author scenes with Canvas 2D/DOM/CSS and do not rely on WebGL — see [`en/PLATFORM.md`](en/PLATFORM.md). |
| FFmpeg | `ffmpeg` and `ffprobe` on `PATH`, or `MOTION_FFMPEG` / `MOTION_FFPROBE` | `motion_doctor` | Needs the `libx264` encoder, an AAC encoder (audio muxing), the `image2pipe`/MJPEG path, and the `signalstats` filter (blank-frame detection). Stripped-down builds without `libx264` are not supported. |
| CJK font | A CJK-capable font for Chinese text in scenes | `motion_doctor` (warning only) | macOS ships PingFang; Linux needs a Noto CJK / WenQuanYi package; Windows needs Microsoft YaHei. A missing font is a warning for the picture pipeline, not a hard failure. |
| Python 3 + numpy | Audio mixing only (`motion_audio_mix`, `scripts/mix.mjs`) | runtime error / audio tests | Optional for picture work. Without numpy, picture rendering and review still work, but a project that requests audio cannot be delivered (review fails because planned audio is missing). Override the interpreter with `MOTION_TTS_PYTHON`. |
| edge-tts | `edge` narration only | `motion_narrate` | Optional. Requires Python, the `edge-tts` package, and network access. macOS can use `say` instead (offline). |
| macOS `say` | `say` narration only | `motion_narrate` | Optional offline fallback. macOS only; it does not exist on Linux or Windows. |
| Network | edge-tts narration and `bgm: auto` music search | runtime | The picture pipeline is fully local. Offline, use `say` narration, a user-supplied music file, or `none`; an offline auto-music fallback generates a deterministic synth pad. |

Disk and CPU: rendering is a single-process Chrome + FFmpeg pipe. 4K and long
clips (up to 600 s) take proportionally longer and need a few GB of temporary
space; there is no GPU acceleration dependency.

## Tested environment matrix

Observed for `dsh-motion` 0.14.0 (2026-12-05); 0.14.1/0.14.4/0.14.5/0.14.6 are docs/brand only and
0.14.2/0.14.3 change only the scene-network sandbox. The 0.14.0
verification re-ran on the
same maintainer workstation and the same CI matrix as 0.13.5; no new platform
row was promoted. "—" means not part of that environment.

| Environment | OS | DSH | Node | Chrome | FFmpeg / FFprobe | Python + numpy | Narration | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Maintainer workstation | macOS 27.3 (arm64, Apple M3 Max) | DeepSeek Harness 0.2.2-rc.5 (desktop app bundle) | 26.8.2 | Google Chrome 158.0.8127.108 | 9.0.2 / 9.0.2 | Python 3.12.2 + numpy 2.0.1 | macOS `say` with Tingting (zh_CN) available | **Tested** for doctor, frame preview, render, review, audio mix |
| GitHub Actions CI (`ubuntu-latest`, full test matrix) | Ubuntu (current runner image) | — (not exercised) | 22 and 24 | Runner-image Chrome (render assertions run only when a browser is discovered; otherwise they skip with an explicit reason) | `apt-get install ffmpeg` (unpinned runner package) | CI venv with `numpy>=1.26` | — | **Tested** (Node suites, frame/render integration when Chrome is present) |
| GitHub Actions CI (`macos-latest` / `windows-latest`) | macOS / Windows runner images | — (not exercised) | 22 | Runner-image Chrome (two-frame preview smoke: launch + isolation flags) | — | — | — | **Tested** for `npm run check` + `npm run smoke` + a two-frame PNG preview smoke (Windows under Git Bash); no MP4 render or DSH session |
| Linux desktop/server outside CI | Any modern distro | Expected | 22+ | Chrome/Chromium installed locally | Distro package with libx264 | Python 3 + numpy | `edge` only | **Expected** (not verified for 0.14.0) |
| Windows | Windows 10/11 | Expected | 22+ | Chrome/Edge installed; `MOTION_CHROME` if discovery misses | FFmpeg on `PATH` or `MOTION_FFMPEG` | Python 3 + numpy via `MOTION_TTS_PYTHON` | `edge` only (`say` unavailable) | **Best effort** — CI runs check+smoke + the two-frame preview smoke on `windows-latest` (Node 22), but no Windows MP4 render or DSH session was exercised for 0.14.0 |
| WSL / containers | — | Expected | 22+ | Chromium in the container or `MOTION_CHROME` | FFmpeg + fonts in the image | Python 3 + numpy | `edge` only | **Best effort** (not tested) |

### Component details

**Node.js.** CI runs the full suite on Node 22 and 24 on Ubuntu, a `quality`
job (lint + type check + syntax checks), a required `coverage (node 22)` job, a
required `CodeQL` check (JavaScript/TypeScript and Python), and `check` + `smoke` on Node 22 on macOS and Windows
(`.github/workflows/ci.yml`). The maintainer workstation runs Node 26.8.2.
Only Node >= 22 is supported; there is no claim for older versions even where
the JavaScript might parse.

**DeepSeek Harness.** The plugin is developed and manually verified against
**DeepSeek Harness 0.2.2-rc.5** (the desktop app bundle used for the 0.13.5
release and re-run for 0.14.0). The package does not declare a DSH version range. It uses:

- `inject: ['tools']` and `ctx.tools.register(...)` for the `motion_*` tools;
- the optional `skills` service (injected when available; failure is
  non-fatal);
- the `workingDirectory` service when present, with fallbacks to the session
  header cwd, then `workingDirectory.defaultDirectory`;
- the Cordis bundle patch declared as `dsh.bundle.patch` in `package.json`.

A DSH release that changes those services can break the plugin even though the
npm semver did not change. Install DSH and dsh-motion together, run
`motion_doctor`, and report the DSH version if something fails. Newer DSH
releases are expected to work but are not claimed until they are tested.

**Chrome/Chromium.** Tested with Google Chrome 158 on macOS. The renderer also
supports Playwright's `chrome-headless-shell` (it skips `--headless=new` for
those binaries). Edge and Brave are discovered but were not used for the 0.13.5 or 0.14.0
verification. Very old Chromium builds without `--headless=new` and CDP
screenshot support are not supported.

**FFmpeg.** Tested with FFmpeg/FFprobe 9.0.2 on macOS and the current Ubuntu
runner `apt` package in CI. The version numbers of the CI package are not
pinned by this repository, so treat the CI FFmpeg row as "current distro build
with libx264 and AAC". FFmpeg and FFprobe must come from a compatible build; if
you override one, override both (`MOTION_FFMPEG` and `MOTION_FFPROBE`).

**Python, numpy, and TTS.** Audio mixing was tested with Python 3.12.2 and
numpy 2.0.1 on macOS; CI installs numpy into a venv (declared as `numpy>=1.26`).
`edge-tts` narration was **not** exercised on the verification machine (the
package was not installed there) and CI does not install `edge-tts`, so `edge`
narration is *expected*, not tested, for this release. macOS `say` narration is
tested. Both TTS paths are optional: the picture pipeline does not use Python.
CI and the release workflow both set
`MOTION_REQUIRE_INTEGRATION=1`, so an audio integration test that would
normally skip (no Python/numpy on the runner) fails the run instead of passing
silently; locally, without numpy, the tests still skip with an explicit reason.

**OS coverage.** macOS is the tested desktop platform (manual full run plus CI
`check` + `smoke`). Ubuntu CI covers the Node/render code without a DSH host.
Windows is best effort: CI runs `check` + `smoke` under Git Bash, and the
renderer/doctor contain Windows path discovery (`PROGRAMFILES`, `LOCALAPPDATA`,
`WINDIR\Fonts`), but Windows-specific preview/render integration was not
exercised for 0.14.0. WSL inherits the Linux caveats plus the Windows-vs-Linux
path split; none of it is CI coverage.

**Scene network controls.** The renderer enforces scene isolation in the browser
that renders the frames, so Chrome must expose the CDP `Fetch` domain; any
current Chrome/Chromium build does. Scene pages can reach only that project's
exact render-server origin (`http://127.0.0.1:<port>`) and local
`data:`/`blob:`/`about:` resources (`file:` is not allowed). Non-HTTP paths are disabled before
page scripts run (WebSocket, EventSource, `Worker`/`SharedWorker`,
`navigator.serviceWorker.register`, WebRTC, WebTransport, `sendBeacon`) and
Chrome fails external DNS resolution. There is no documented toggle, and a scene
that depended on remote (or other-loopback) resources will now fail to load
them; the static audit reports the contract issues and the browser blocks the
request. Headless Chrome is launched with `--no-sandbox` for portability; see
[SECURITY.md](../SECURITY.md).

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `motion_doctor` reports Node not ready | Node older than 22 | Install Node 22 LTS (the repo includes `.nvmrc` with `22`) and restart DSH so it picks up the new runtime. |
| `motion_doctor` cannot find Chrome; frames/render fail with a candidate list | No Chrome/Chromium installed, or it is in a non-standard location | Install Google Chrome, or point `MOTION_CHROME` at the executable. On a headless Linux box, a Playwright `chrome-headless-shell` cache works too. |
| Chrome is found but render fails immediately | A very old Chromium without `--headless=new`, or the binary is not executable | Use a current Chrome/Chromium; set `MOTION_CHROME` explicitly and run it with `--version` to confirm. |
| `ffmpeg` / `ffprobe` not found, or `motion_doctor` shows them red | Not on `PATH`, or only one of them is overridden | Install FFmpeg; set `MOTION_FFMPEG` and `MOTION_FFPROBE` together. |
| Render fails with "Unknown encoder 'libx264'" or a missing filter | Minimal/custom FFmpeg build | Install a full FFmpeg build with libx264, AAC, and `signalstats`. |
| `motion_audio_mix` fails with a Python/numpy error | Python missing, numpy missing, or the wrong interpreter | Install numpy and set `MOTION_TTS_PYTHON` to that interpreter. Without numpy, request no audio for the project. |
| Project requested audio but review returns FAIL | Audio was never mixed (numpy/ffmpeg/TTS missing) | Fix the audio environment or change the approved requirements (`motion_brief_approve`) before re-rendering. Do not deliver a silent video that was approved with sound. |
| `edge` narration fails: Python `edge_tts` missing / network error | `edge-tts` not installed, no network, or a proxy is required | Install `edge-tts` into the interpreter, or on macOS use `--provider say` (offline). For proxied networks, configure the proxy in `narration.json` (`edge.proxy`) / the `narrate.mjs --proxy` CLI. |
| `say` narration fails on Linux/Windows | `say` is macOS-only | Use `--provider edge`, or drop narration. |
| Chinese text renders as boxes or `motion_doctor` warns about CJK fonts | No CJK font installed (typical on minimal Linux/containers) | Install a CJK font such as `fonts-noto-cjk` (Debian/Ubuntu) or mount a macOS/Windows font; then re-render. |
| Works on macOS but not on Linux/Windows | Platform-specific tool/path/font differences | Run `motion_doctor` on the target machine, set `MOTION_CHROME` / `MOTION_FFMPEG` / `MOTION_TTS_PYTHON`, install fonts. Report the doctor output if it still fails. |
| "Is this version 4?" / can't tell which version is installed | The "v4" pipeline codename is not a package version | Use `npm view dsh-motion version`, the installed `package.json`, the Plugin Manager entry, or `motion_doctor`. See [`../VERSIONING.md`](../VERSIONING.md#v4-is-a-pipeline-generation-not-package-version-4). |

## Reporting a compatibility problem

Open a GitHub issue (see [`../SUPPORT.md`](../SUPPORT.md) and the issue
templates) with:

1. package version (`npm view dsh-motion version`, or `package.json`);
2. host: DSH version (desktop app version or bundle), OS and architecture;
3. the full `motion_doctor` JSON output — it includes Node, FFmpeg/FFprobe,
   Chrome path/version, CJK font status, and render-module readiness;
4. the command/tool call that failed and the error text;
5. whether the picture pipeline alone works (`motion_html_frames` on the
   bundled `test/fixtures/acceptance/sky-blue` fixture or a small project).

Please report missing platform coverage as a compatibility issue rather than
assuming it works: this page only claims what is listed as tested.

## Maintaining this page

Update the "last verified" date and the tested matrix when the environment used
for a release changes, or when a new platform/version is actually exercised.
The release checklist in [`RELEASE.md`](RELEASE.md) includes this step. Keep
tested and expected rows distinct — do not promote a row to "tested" without a
run recorded for that release line.
