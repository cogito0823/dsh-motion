# dsh-motion

**English** | [简体中文](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.zh.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/cogito0823/dsh-motion/main/assets/brand/logo-lockup-dark.svg">
    <img alt="dsh-motion" src="https://raw.githubusercontent.com/cogito0823/dsh-motion/main/assets/brand/logo-lockup-light.svg" width="520">
  </picture>
</p>

[![npm](https://img.shields.io/npm/v/dsh-motion.svg)](https://www.npmjs.com/package/dsh-motion)
[![CI](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml/badge.svg)](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml)
[![coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cogito0823/dsh-motion/badges/coverage.json)](https://github.com/cogito0823/dsh-motion/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/cogito0823/dsh-motion/blob/main/LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](https://github.com/cogito0823/dsh-motion/blob/main/package.json)

**A DeepSeek Harness plugin for making animated short videos.** You describe the video you want; the agent writes the animation as code; `dsh-motion` generates preview frames, turns the code into an MP4, adds optional narration and music, and checks the final video.

![Nine frames from a 15-second explainer: a dark blue title card, a Rayleigh-scattering diagram, and closing title cards](https://raw.githubusercontent.com/cogito0823/dsh-motion/main/docs/assets/preview.webp)

*Frames from the `sky-blue` sample project: a 15-second explainer about why the sky is blue, rendered at 1920×1080 / 30 fps.*

No text-to-video model, no template gallery, no demo playback. The content is code written for your request; the plugin makes that code render to a video you can review and reproduce.

## Contents

- [Start here](#start-here) — what it is, install, quick start, limits, common issues.
- [Examples](#examples) — a complete project and a rendered demo.
- [Documentation](#documentation) — English/Chinese guides, compatibility, versioning, releases.
- [Technical reference](#technical-reference) — tools, requirement gate, scene contract, rendering, sound, configuration, CLI, development.
- [Project](#project) — contributing, security, governance, roadmap, releases.
- [License](#license)

## Start here

### What it is

`dsh-motion` is a DeepSeek Harness plugin for making animated short videos:

1. You describe the video you want.
2. The agent writes the animation as code.
3. The plugin generates preview frames, turns the code into an MP4, adds optional audio, and writes a delivery review.

The model writes the content. The plugin handles the parts that must stay consistent and verifiable: requirement checks, scene validation, rendering, audio, and delivery review.

- **Requirements before rendering.** The agent must put the relevant questions to you first (audience, style, narration, captions when relevant, music, duration, aspect ratio, frame rate). Previewing requires approved requirement answers; rendering requires the whole approval sequence for the project.
- **Reproducible frames.** Every frame is determined by time alone: scenes use no clocks, randomness, or network calls. On the same machine and browser, the same time produces the same frame, so a preview is a reliable sample of the final video. The renderer enforces the local-only scene model in two layers: a static contract audit rejects prohibited APIs before rendering, and the browser session permits only that project's own render-server origin and local schemes, disables WebSocket/EventSource/workers/Service Worker/WebRTC/WebTransport, and fails external DNS lookups.
- **Local rendering.** Chrome captures frames and pipes them into FFmpeg; the package has no npm runtime dependencies and does not send scene data to a hosted render service.
- **Optional audio, added afterward.** The picture is rendered silent. Narration, music, and sound effects are mixed into the final audio track only when the request asks for them.
- **Evidence-based review.** `motion_review` checks duration, frame count, resolution, blank frames, the scene contract, and audio presence, then returns `PASS` / `WARN` / `FAIL`. It does not assign an aesthetic score.

**What it is not:** a text-to-video model, a template library, a video editor, or a hosted rendering service. Lemo styles are read-only references for style grammar: the package ships only Lemo style metadata and never Lemo demo films or assets. See [NOTICE.md](https://github.com/cogito0823/dsh-motion/blob/main/NOTICE.md) for the Lemo per-file licence and attribution terms.

### Requirements

| Component | Needed for | Notes |
|---|---|---|
| Node.js ≥ 22 | Everything | Declared in `engines`. |
| DeepSeek Harness | Host | Install as a bundle; the plugin registers tools through `lib/index.js`. |
| Chrome / Chromium | Preview and render | Google Chrome, Chromium, Edge, Brave, and Playwright headless shells are discovered. Override with `MOTION_CHROME`. |
| FFmpeg + FFprobe | Encoding, probing, audio embedding | Must be on `PATH`, or set `MOTION_FFMPEG` / `MOTION_FFPROBE`. |
| Python 3 + numpy | Audio mixing only | Optional. Without numpy, picture rendering and review still work. |
| edge-tts | `edge` narration | Optional. Requires Python and the `edge-tts` package. On macOS, `say` is an offline alternative. |
| A CJK font | Chinese scenes | `motion_doctor` lists installed CJK fonts and warns when none are found. |

Run `motion_doctor` before the first project. It checks Node, FFmpeg, FFprobe, Chrome, CJK fonts, the Lemo index, and the render modules. A false `ready` entry means the environment needs attention; a missing font is a warning, not a blocker for the picture pipeline.

### Install

```bash
# Choose the DSH profile you use: web or desktop.
dsh plugin --profile web add dsh-motion
```

You can also install from **Plugins → Discover** (the community index) or from the Plugin Manager. Enable `dsh-motion` if it is not active, then start a session and run `motion_doctor`. If a session was already open before installation, open a new one so the tool list is refreshed.

The package is listed in the community index at [awesome-dsh-plugin.com](https://awesome-dsh-plugin.com/p/cogito0823/dsh-motion/).

### Quick start

1. Ask your agent in ordinary language:

   ```text
   Use dsh-motion to make a 30-second 16:9 explainer about why the sky is blue.
   Chinese narration, no captions, calm background music.
   ```

2. Answer the requirement questions. The agent must put every applicable question to you; it cannot fill in the answers by default.

3. The agent writes the project, previews frames, fixes problems, renders the picture, adds any requested audio, and finishes with a review.

4. Deliverables land in the project directory:

   ```text
   dsh-motion-projects/<slug>/out/final.mp4             # silent picture
   dsh-motion-projects/<slug>/out/final-narrated.mp4    # picture + audio, when audio was requested
   dsh-motion-projects/<slug>/REVIEW.md                 # review and verdict
   dsh-motion-projects/<slug>/review.json               # machine-readable report
   ```

Projects live under `<session working directory>/dsh-motion-projects/<slug>/`. Change the session workspace before starting if you want them elsewhere; tools that take a project also accept an absolute project path.

## Examples

[`examples/sky-blue/`](https://github.com/cogito0823/dsh-motion/tree/main/examples/sky-blue) is a complete 15-second project: three scenes, 1920×1080, 30 fps. It is a real project, not a template or scaffold.

![Demo GIF: frames from the sky-blue example, including the title, the Rayleigh-scattering diagram, and the closing title](https://raw.githubusercontent.com/cogito0823/dsh-motion/main/examples/sky-blue/demo.gif)

Start with [examples/README.md](https://github.com/cogito0823/dsh-motion/blob/main/examples/README.md). It shows how to validate, preview, and render the checked-in example directly, or copy it into a session workspace and run the normal agent flow.

## Documentation

The documentation index is [docs/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.md). Start there, or jump to:

- **English technical docs (canonical):** [architecture](https://github.com/cogito0823/dsh-motion/blob/main/ARCHITECTURE.md), [schema](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md), [all 11 tools](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/TOOLS.md), [migration](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/MIGRATION.md), [platform setup](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/PLATFORM.md), [decision log](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/DECISIONS.md).
- **Simplified Chinese:** [docs/README.zh.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.zh.md) is a translation of this English guide; the Chinese notes under [docs/plugin/](https://github.com/cogito0823/dsh-motion/tree/main/docs/plugin) are legacy references. English pages and the code are authoritative.
- **Project contracts:** [compatibility](https://github.com/cogito0823/dsh-motion/blob/main/docs/COMPATIBILITY.md), [versioning](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md), [release process](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md), [changelog](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md).

`v4` in the docs is the internal pipeline generation, not a package version; the current package is `0.14.x`. See [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md).

### How it works

```text
your request
  → requirement questions and approval
  → the agent writes scene code (HTML/Canvas)
  → frame previews and checks
  → Chrome + FFmpeg render
  → optional narration, music, and sound effects
  → delivery review (PASS / WARN / FAIL)
```

Authoring and verification are deliberately separate. The model writes the content and the scene code; the plugin owns the contract, the encoder, the audio master, and the evidence. If a preview fails, the fix belongs in the scene or the timeline, not in the plugin.

### Limits

- **Length:** 4–600 seconds.
- **Frame rate:** 1–120 fps; 24, 25, 30, 50, and 60 are the usual choices.
- **Picture:** H.264 / `yuv420p` / SDR MP4 with `faststart`; no alpha channel or HDR.
- **Audio:** AAC audio in the MP4; the internal master is a 48 kHz / 24-bit WAV.
- **Rendering:** single-process. 4K and long clips take proportionally longer; split very large jobs into separate projects.
- **Content:** no text-to-video generation, no stock-footage library, no template gallery, and no demo playback. Lemo styles are references, not assets to copy; no Lemo demo films or assets are bundled or redistributed.
- **Taste:** the plugin reports facts, not an aesthetic score. Visual judgement belongs to the review skill and to you.
- **Versioning:** the package follows the policy in [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md); `v4` names the pipeline generation, not a package version.

### Common issues

| Symptom | Likely cause | Fix |
|---|---|---|
| `motion_doctor` reports Chrome missing | No Chrome/Chromium in a standard location | Install Chrome or point `MOTION_CHROME` at the executable. |
| `motion_doctor` reports FFmpeg missing | `ffmpeg`/`ffprobe` not on `PATH` | Install FFmpeg or set `MOTION_FFMPEG` / `MOTION_FFPROBE`. |
| `approval.missing` / `approval.pending` | The requirement gate is incomplete | Answer the requirement questions, then approve the remaining stages. |
| `plan.invalid` | Timeline gaps, duration mismatch, or fps/aspect disagreement | Make scene starts contiguous, and keep duration and aspect ratio consistent with the request. |
| `scene.contract` | Missing `window.render`/`__ready`, or a prohibited API | Fix the scene listed in `issues` and preview again. |
| `scene.script.missing` | A local `<script src>` points at a file that does not exist | Fix the path (relative to the scene directory) or inline the script. |
| CSS animation warning | The scene declares `transition`/`animation` | Drive motion from `render(t)`; wall-clock animation is not reproducible frame by frame. |
| Review `FAIL` for missing audio | Narration or music was requested, but the MP4 is silent | Add the audio and review the narrated MP4. |
| `bgm=auto` cannot find music | Offline or no usable CC0 result | The built-in synth pad is the fallback; supply a file or retry online. |

## Technical reference

> This section is for developers, integrators, and anyone debugging a render. If you only want to make a video, you can stop here.

**Terminology.** A **scene** is one self-contained HTML page. The **request** is stored in `brief.json`; tool names and file names keep their English API identifiers.

### Tools

| Tool | What it does |
|---|---|
| `motion_doctor` | Checks Node, FFmpeg, FFprobe, Chrome, CJK fonts, the Lemo index, and render modules. Returns `ready`, `warnings`, and `hints`. |
| `motion_library` | Searches the read-only Lemo metadata index (99 styles) and returns matches with reasons and reference URLs. It never downloads, plays, or redistributes demos. |
| `motion_brief_questions` | Returns the conditional requirement questions. Captions appear only when narration is requested; background music is omitted for frames-only delivery. |
| `motion_brief_approve` | Records the user's answers as the `requirements` stage and writes `APPROVALS.json`. Requires a `confirmation` token from `ask_user_question`. |
| `motion_approvals` | Initialises, advances, or checks the staged approval ledger. `requirements` and `start` approval require a confirmation token. |
| `motion_html_frames` | Renders PNG previews for selected times and runs the static scene audit; the browser session also enforces the scene-network isolation described under [Scene isolation](#scene-isolation-two-enforcement-layers). `times` accepts global seconds, `scene:seconds`, or `end`. |
| `motion_html_render` | Renders the project to one MP4 through Chrome and FFmpeg. Supports a short `frames` sample, `crf`, `quality`, `fps`, and output overrides. |
| `motion_narrate` | Synthesises `narration.json` line by line and writes audio, `timing.json`, and `captions.srt`. |
| `motion_audio_mix` | Renders the cue layer, mixes narration, music, and sound effects, normalises the master, and optionally muxes it into the MP4. |
| `motion_review` | Probes the finished MP4, samples blank frames, checks the first frame, scene audit, and audio presence, then writes `REVIEW.md` and `review.json`. |
| `motion_probe` | Audits an existing MP4: duration, frame count, CFR/VFR, resolution, audio track, and blank-frame samples. |

### Requirement gate

The gate turns a request into a recorded, approved specification. The full question set is:

1. Audience
2. Style (Lemo candidates, a custom description, or the agent's choice)
3. Narration
4. Captions — only when narration is requested
5. Background music — omitted for frames-only delivery
6. Duration
7. Aspect ratio
8. Frame rate

`motion_brief_approve` writes the answers into `APPROVALS.json`. Frame previews require an approved and complete `requirements` stage; rendering requires every stage in the selected mode.

| Mode | Stages |
|---|---|
| `light` | requirements → script_storyboard → look → start |
| `standard` | requirements → script → storyboard → look → delivery → start |
| `full` | requirements → script → storyboard → animatic → look → delivery → start |

The mode is derived when requirements are approved: more than 60 seconds uses `full`; narrated delivery or more than 15 seconds uses `standard`; otherwise `light`. `motion_approvals` can initialise a mode explicitly.

- `requirements` and `start` need the `confirmation` id of an `ask_user_question` call.
- Re-approving requirements resets downstream stages to `pending`.
- The requirements record is hashed; a manual edit that breaks the hash is reported as `tampered`.
- Refusals and approvals are appended to `<project>/.dsh-motion/approvals.jsonl`.

### Project layout

```text
dsh-motion-projects/<slug>/
  brief.json                 # the request: subject, audience, duration, aspect, style
  plan.json                  # validated timeline
  scenes.json                # scene list and sources
  scenes/<id>/index.html     # one self-contained page per scene
  storyboard.json            # optional authoring notes; not validated
  narration.json             # optional narration lines
  APPROVALS.json             # written by the gate
  out/                       # frames and MP4s
  REVIEW.md / review.json    # written by motion_review
```

`brief.json` requires `schema`, `id`, `subject`, `contentType`, `audience`, `language`, `duration`, `fps`, and `aspect`. Optional fields include `tone`, `mustInclude`, `styleRefs`, `notes`, `style`, `styleText`, `delivery`, `captions`, `narration`, and `bgm`. Gate answers are stored in `APPROVALS.json`; `brief.json` remains the creative specification.

`plan.json` holds the timeline. Scene `start` values must be contiguous, the first scene starts at 0, and the sum of durations must equal `duration` within one frame. `scenes.json` provides each scene's `source`, relative to the project root; the file must exist and end in `.html`/`.htm`. Full fields are documented in [docs/en/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md); [docs/plugin/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/plugin/SCHEMA.md) is a legacy Chinese note.

### Scene contract

Each scene is a standalone HTML page. It must expose `window.render(t)`, where `t` is scene-local time in seconds, and set `window.__ready = true` after the first frame is drawn.

| Rule | Requirement |
|---|---|
| Viewport | 16:9 → 1920×1080, 9:16 → 1080×1920, 1:1 → 1080×1080. Custom sizes use even `width`/`height`. |
| Time | `render(t)` receives scene-local seconds. The first frame (`t = 0`) must already show the scene's core content. |
| Purity | No `Date.now`, wall-clock dates, `Math.random`, network requests, or remote modules. Use a seeded PRNG and precompute static arrays for variation. The renderer also blocks non-local network at the browser level. |
| CSS | No `transition`, `animation`, or `@keyframes`; all motion is computed from `t`. Static `transform`, `filter`, and `mask` are fine. The static audit reports CSS animation declarations as a determinism warning. |
| Assets | Images, textures, and fonts stay inside the project; use system font stacks. |
| Layout | Readable content stays inside the safe area (≥ 5% from the edge); no clipped or overlapping text. |
| Audit | Optional `window.__audit()` may return text boxes for layout checks. |

### Scene isolation: two enforcement layers

The local-only scene contract is enforced in two independent layers:

1. **Static contract audit** (`lib/html/audit.js`) runs before previews and rendering. It reads each scene source (comments stripped, so guidance inside a comment does not trigger a false positive) and reports:
   - errors: missing `window.render`/`window.__ready`, `Date.now`/`Math.random`, `fetch`/`XHR`/`WebSocket`/`EventSource`/`sendBeacon`, Service Worker registration, WebRTC/WebTransport, `Worker`/`SharedWorker`, remote modules and external scripts, missing charset/viewport metadata, and local `<script src>` files that do not exist;
   - warnings: `performance.now`, external asset URLs, missing local stylesheets, CSS `transition`/`animation` declarations (wall-clock animation breaks `render(t)` determinism), and Lemo demo globals.

   Error-level issues block rendering. The audit is a *contract check, not a sandbox*: it cannot prove a scene makes no network access.

2. **Runtime network enforcement** (`v2/src/render/browser.mjs`) happens in the headless Chrome session before the first scene page is loaded. Scene pages may reach only the project's own render-server origin — the exact `http://127.0.0.1:<port>` that serves that project — plus the local schemes (`data:`, `blob:`, `about:`; `file:` is not allowed). Other loopback hosts/ports and every external request are failed by CDP `Fetch` interception. Before page scripts run, the session also replaces WebSocket, EventSource, `Worker`/`SharedWorker`, `navigator.serviceWorker.register`, WebRTC, WebTransport and `sendBeacon` with throwing stubs, and Chrome is configured to fail external DNS resolution. The browser-level clause covers page HTTP(S); the API stubs and DNS rule close the non-HTTP and worker paths that `Fetch` does not see. It is on by default for previews and renders, with no opt-out.

Headless Chrome is launched with `--no-sandbox` for portability in CI and containers, which disables Chrome's own OS-level sandbox. Treat scene code as code running on your machine: do not render scenes you do not trust, and use a disposable environment when in doubt. See [SECURITY.md](https://github.com/cogito0823/dsh-motion/blob/main/SECURITY.md).

A minimal scene:

```html
<!doctype html>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0b1020; }
  canvas { display: block; }
</style>
<canvas id="stage" width="1920" height="1080"></canvas>
<script>
  const canvas = document.getElementById('stage')
  const ctx = canvas.getContext('2d')
  window.render = (t) => {
    ctx.fillStyle = '#0b1020'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // draw the frame as a function of t
  }
  window.render(0)
  window.__ready = true
</script>
```

### Rendering

`motion_html_render` uses one continuous pipe:

```text
Chrome CDP
  → Page.captureScreenshot(format: jpeg, quality: 94)
  → ffmpeg -f image2pipe -vcodec mjpeg -framerate <fps>
  → libx264, CRF 18, yuv420p, +faststart
  → out/final.mp4
```

- No per-frame PNGs, no per-scene clips, no concat list.
- Rendering aborts before encoding when the static audit has error-level issues.
- Scene network is restricted to the project's render-server origin and local schemes at the browser level; non-HTTP network APIs are disabled (see [Scene isolation](#scene-isolation-two-enforcement-layers)).
- A failed render deletes the partial MP4.
- `motion_html_frames` is the only tool that writes PNGs, and only for inspection.

Useful overrides: `frames` (render only the first N frames for a sample), `fps` (1–120, default from the plan), and `width`/`height` (even numbers).

**Draft vs delivery encoding.** The encoder is not the render bottleneck, so the quality knobs trade
size and fidelity, not speed:

- `quality` (70–100, default 94) is the JPEG quality of each captured frame. Use 90–94 for anything
  you deliver; 80–85 is a good draft/short-sample setting and saves roughly 8–14% wall-clock time per
  render. Lower JPEG quality adds compression noise that can make the H.264 stream slightly larger
  at the same CRF, so render the final cut again at 90+.
- `crf` (0–51, default 18) controls the H.264 size/quality trade-off, not speed. Keep 18 for
  delivery; 20–22 makes draft and upload copies roughly 25–43% smaller with no wall-clock change.
- Do not change the x264 preset for speed. Encoding runs concurrently with capture and has a large
  headroom (measured: capture runs at roughly 10–14 fps for 1080p while libx264 encodes 1080p at
  200+ fps on an Apple M3 Max, and 4K at ~72 fps), so preset/CRF changes measured under a 1%
  wall-clock difference; a faster preset also tends to grow the file at the same CRF. Benchmark
  before changing this on unusually slow CPUs or on resolutions far above 4K.

For reference, the 450-frame `sky-blue` sample (15 s, 1920×1080, 30 fps, CRF 18) rendered in **33.3 s** on an Apple M3 Max, including Chrome startup and a single Node process. The performance and encoding numbers in this section were measured with `node scripts/bench-render.mjs` (dev-only script) on 2026-12-05: macOS 27.3, Apple M3 Max, Node 26.8.2, Google Chrome 158.0.8127.108, FFmpeg/FFprobe 9.0.2. Re-run the script on your own hardware before drawing conclusions; treat the numbers as reference points, not guarantees.

### Sound

The picture is always encoded without an audio track. Sound is a second pass.

- **Narration:** `narration.json` → `motion_narrate` → audio, `audio/<provider>/timing.json`, and `captions.srt`. The default provider is edge-tts; macOS can use `say` offline (`--provider say`).
- **Music and effects:** an `audio` object in `scenes.json` defines the background track and scene-anchored cues. `motion_audio_mix` renders the cue layer, mixes narration, music, and effects, and writes a **-14 LUFS / -1 dBTP / 48 kHz / 24-bit** master WAV.
- **Muxing:** the master is muxed into the MP4 as AAC with `+faststart`.
- **Music sources:** `none`, a user-supplied file, or `auto`. Automatic selection reads `audio/bgm/selection.json`, then searches Openverse for CC0 tracks and records the license and SHA-256. Offline or on failure it generates a deterministic synth pad.
- **Dependencies:** mixing needs FFmpeg and Python with numpy; edge-tts needs Python and `edge-tts`.

The plugin bundles no music. `captions.srt` is a sidecar file; burned-in captions are drawn by the scenes.

**Privacy:** the picture pipeline is local, and scene pages cannot reach the network beyond the project's render-server origin and local schemes. The optional audio features are the network exceptions: edge-tts sends narration lines to the Edge TTS service, and automatic music sends mood keywords to Openverse. Use `say` for offline narration, and `none` or a user-supplied file for music when the machine must stay offline.

### Review

`motion_review` produces the delivery verdict from objective facts:

| Check | What it verifies |
|---|---|
| Container | Duration, frame count, CFR, resolution, codec, pixel format |
| Blank frames | Samples the whole clip (default 4 fps) for near-uniform frames and checks that the first frame is not blank |
| Contract | Plan/scene validation and the static scene audit |
| Audio | Whether an audio track exists when narration or music was requested |
| Verdict | `PASS`, `WARN`, or `FAIL`, with the issues that produced it |

It writes `REVIEW.md` and `review.json` into the project root and never edits a scene. It does not score aesthetics; the `motion-review` skill adds the P0/P1/P2 rubric when the user asks for a design review.

`allowPartial: true` is only for short-sample iteration. A delivery review must render and review the full clip.

### Configuration

| Variable | Used by | Effect |
|---|---|---|
| `MOTION_CHROME` | Doctor, previews, rendering | Path to a Chrome/Chromium executable. |
| `MOTION_FFMPEG` | Encoding, probing, muxing | Path to `ffmpeg`. |
| `MOTION_FFPROBE` | Probing, review | Path to `ffprobe`. |
| `MOTION_TTS_PYTHON` | edge-tts narration, audio mixing | Python interpreter with `edge-tts` and/or numpy installed. |
| `DSH_HOME` | Logging | Tool logs go to `$DSH_HOME/logs/motion.log` (default `~/.dsh/logs/motion.log`). |
| `DSH_MOTION_LEMO_CACHE` | Optional v2 tooling | Cache directory for Lemo reference material. |

Bare project names resolve under `<session working directory>/dsh-motion-projects/`; relative paths resolve from the session working directory; absolute paths win. If the session working directory cannot be resolved, pass an absolute project path.

### CLI

The `motion_*` tools are the supported interface. The Node scripts behind them are useful for debugging and automation:

```bash
node scripts/narrate.mjs dsh-motion-projects/<slug> --provider edge
node scripts/music.mjs discover dsh-motion-projects/<slug>
node scripts/music.mjs pick     dsh-motion-projects/<slug>
node scripts/bed.mjs  dsh-motion-projects/<slug> --preset calm
node scripts/sfx.mjs  dsh-motion-projects/<slug>
node scripts/mix.mjs  dsh-motion-projects/<slug> --cues
node scripts/brief-questions.mjs "request text" --json
node scripts/approvals.mjs check dsh-motion-projects/<slug>
```

`v2/` contains the frozen Chrome/FFmpeg render layer that the main pipeline reuses (its `v2/src/render` modules are imported directly by `lib/html/render.js`), plus the optional Lemo metadata index that `motion_library` reads and developer reference tooling. The Lemo index and the `v2/bin/video.mjs` CLI are optional; `npm run v2 -- list` shows the reference commands. The old tracked showcase videos were removed from git in 0.14.0 — see [docs/v2/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/v2/README.md) to regenerate reference clips locally.

### Development

The published package has **no runtime dependencies**. Development uses a small
set of dev-only dependencies (eslint and TypeScript) for linting and type
checking; they are not needed at runtime and are not shipped in the tarball.
The npm tarball also ships only the runtime plugin files: the repository's test
suite, fixtures, examples and dev-only scripts are not included, so run the
development commands from a git checkout rather than from `node_modules`.

```bash
npm ci                 # install dev-only tooling (lint, type check, coverage)
npm run check          # syntax-check every entry point
npm run lint           # eslint .
npm run typecheck      # tsc -p tsconfig.json (allowJs + checkJs, no emit)
npm test               # node:test suites, including acceptance fixtures
npm run test:coverage  # coverage report (CI enforces the line-coverage threshold via COVERAGE_MIN)
npm run smoke          # package and directory contract
npm run check:docs     # local Markdown links and heading anchors
npm run check:examples # validate every examples/<name>/ project
npm run check:package  # metadata, locale, and tarball contents
npm run changelog      # regenerate CHANGELOG.md from git history
npm pack --dry-run     # inspect the published file list
```

The test suite covers project validation, scene audit, frame rendering,
short-sample rendering, review, the requirement gate, audio cues, and music
selection, plus regression tests for the scene-network enforcement and the audit
hardening. Audio integration tests need Python with numpy; when it is
unavailable locally they skip with an explicit reason. CI (the Node 22/24 test
jobs and the coverage job) and the release workflow set
`MOTION_REQUIRE_INTEGRATION=1`, so a skipped audio integration test fails the
run there instead of passing silently.

CI runs the full suite on Ubuntu with Node 22 and 24 (FFmpeg and numpy
installed), a required `quality` job (`npm run check`, `npm run lint`,
`npm run typecheck`), a required `coverage (node 22)` job that enforces the
line-coverage threshold, a `docs` job (Markdown links + example validation), a
`package` job (metadata + tarball install smoke), informational `check+smoke`
runs on macOS and Windows (including a two-frame Chrome render smoke), CodeQL
(JavaScript/TypeScript and Python), and a weekly schedule. A separate `coverage badge` job runs only on pushes to `main`,
downloads the coverage artifact, and publishes `coverage.json` to the `badges`
branch with a write-scoped token; that file is what the README coverage badge
reads. Chrome-backed jobs retry once on failure before turning the check red.

Required checks for a pull request to `main`: `test (node 22)`,
`test (node 24)`, `quality`, `docs`, `package`, `coverage (node 22)`, and
`CodeQL`.
A repository ruleset requires a pull request and those checks before merge (no
direct pushes to `main`); the macOS and Windows `check+smoke` jobs are
informational. Release tags run the
environment-gated trusted-publishing workflow and generate release notes from
git history; see [docs/RELEASE.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md).

```text
lib/index.js            # tool registration and parameter schemas
lib/html/               # doctor, library, project, gate, audit, render, review
skills/                 # motion-director, motion-review, motion-style
scripts/                # narration, music, SFX, mix, gate, changelog, checks
v2/                     # optional Lemo metadata index, frozen render layer, reference tooling
test/                   # node:test suites and acceptance fixtures
examples/               # runnable example projects (repo-only, not packaged)
docs/                   # canonical English docs, schema, release, compatibility
locale/                 # Plugin Manager metadata
market/                 # awesome-dsh-plugin listing payload (one YAML file)
.github/                 # CI, release, CodeQL, Dependabot, issue/PR templates
```

`examples/` contains runnable examples, not templates or a scaffold. The projects under `test/fixtures/acceptance/` are regression fixtures; both are excluded from the npm package.

### More documentation

- [docs/README.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/README.md) — documentation index.
- [docs/en/TOOLS.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/TOOLS.md) — complete reference for the eleven tools.
- [docs/en/SCHEMA.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/SCHEMA.md) and [ARCHITECTURE.md](https://github.com/cogito0823/dsh-motion/blob/main/ARCHITECTURE.md) — project fields and module/pipeline boundaries.
- [docs/en/DECISIONS.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/en/DECISIONS.md) — the decision log referenced from code comments.
- [docs/COMPATIBILITY.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/COMPATIBILITY.md) — tested platforms and versions.
- [VERSIONING.md](https://github.com/cogito0823/dsh-motion/blob/main/VERSIONING.md) — version policy, history gaps, and rollback/deprecate rules.
- [docs/RELEASE.md](https://github.com/cogito0823/dsh-motion/blob/main/docs/RELEASE.md) and [CHANGELOG.md](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md) — release process and generated history.
- [NOTICE.md](https://github.com/cogito0823/dsh-motion/blob/main/NOTICE.md) — third-party licenses and attribution.

## Project

- [Contributing](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md) — development setup, tests, commit and PR rules.
- [Security policy](https://github.com/cogito0823/dsh-motion/blob/main/SECURITY.md) — private vulnerability reporting.
- [Support](https://github.com/cogito0823/dsh-motion/blob/main/SUPPORT.md) and [Discussions](https://github.com/cogito0823/dsh-motion/discussions) — where to ask for help.
- [Governance](https://github.com/cogito0823/dsh-motion/blob/main/GOVERNANCE.md) and [maintainers](https://github.com/cogito0823/dsh-motion/blob/main/MAINTAINERS.md).
- [Roadmap](https://github.com/cogito0823/dsh-motion/blob/main/ROADMAP.md) and [releases](https://github.com/cogito0823/dsh-motion/releases).
- [Sponsor](https://github.com/sponsors/cogito0823) — optional support for the project.
- [Changelog](https://github.com/cogito0823/dsh-motion/blob/main/CHANGELOG.md) — generated from commits, not edited by hand.

Issues and pull requests are welcome. Before opening a PR run `npm run check`,
`npm run lint`, `npm run typecheck`, `npm test`, `npm run test:coverage`,
`npm run smoke`, `npm run check:docs`, `npm run check:examples`, and
`npm run check:package`; see
[CONTRIBUTING.md](https://github.com/cogito0823/dsh-motion/blob/main/CONTRIBUTING.md).
All required checks must be green, and `main` only accepts changes through
a pull request (the ruleset requires the pull request and the checks, not the
maintainer's own approval, which GitHub does not allow a solo maintainer to
grant on their own PR).

## License

Released under the [MIT License](https://github.com/cogito0823/dsh-motion/blob/main/LICENSE).

Third-party components are not bundled and keep their own terms. Lemo-Opuscar uses a custom
per-file license (GitHub reports `NOASSERTION`): its documents, including each style's
`STYLE.md`, are CC BY-NC 4.0; its demo films and pictures are CC BY 4.0; its code is MIT. This
package ships only Lemo style metadata and keeps the required attribution (see
[NOTICE.md](https://github.com/cogito0823/dsh-motion/blob/main/NOTICE.md)); commercial use of the
Lemo documents beyond Lemo's additional permission needs Lemo's license. Chrome/Chromium, FFmpeg,
and system fonts are installed locally; automatic music searches query Openverse and download only
CC0 tracks with their license metadata.

`dsh-motion` is a community plugin for DeepSeek Harness.
