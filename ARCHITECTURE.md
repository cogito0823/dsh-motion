# Architecture

`dsh-motion` is a DeepSeek Harness plugin for making animated short videos. It is built on one
rule: **the agent writes the animation as code; the plugin owns the contract, the encoder, and the
evidence.**

This is the canonical English architecture document. The documentation set is English-first; the
Chinese pages in `docs/plugin/` are kept as legacy reference notes only. Field-level contracts are
in [docs/en/SCHEMA.md](docs/en/SCHEMA.md); the tool reference is in
[docs/en/TOOLS.md](docs/en/TOOLS.md); the third-party notice is in [NOTICE.md](NOTICE.md).

The current pipeline is **v4**: the agent writes a fresh HTML/Canvas scene for every request; the
plugin validates the project contract, renders preview frames, streams frames into FFmpeg for a
deterministic MP4, and audits the finished video. There is no fixed demo, no route directory, and no
scene template library. Lemo styles are read-only **style references**; Lemo demo films and assets
are never downloaded, played, or redistributed by the plugin. (The repository used to track a few
locally rendered Lemo-style reference clips in `v2/showcase/`; they were removed in 0.14.0 — see
[docs/v2/README.md](docs/v2/README.md).)

## Data flow

```text
user request
   │
   ▼
DSH agent (model) · skills/motion-director
   ├─ motion_library        reads v2/library/lemo/index.json (style metadata; no demos)
   ├─ motion_brief_questions / motion_brief_approve → APPROVALS.json (hard gate)
   ├─ writes brief.json, storyboard.json, plan.json, scenes.json
   └─ writes scenes/<id>/index.html for every scene
   ▼
motion_html_frames
   lib/html/project.js   parse + validate the project
   lib/html/audit.js     static contract audit + PNG samples
   lib/html/render.js    Chrome CDP → PNG (for frame inspection only)
   ▼
motion_html_render
   v2/src/render         runtime scene-network enforcement (exact server origin)
   lib/html/render.js    Chrome captureBuffer(JPEG)
                         → ffmpeg image2pipe
                         → H.264 / yuv420p / faststart
                         → one out/final.mp4
   ▼
motion_probe / motion_review
   lib/html/render.js    ffprobe + blank-frame scan
   lib/html/review.js    probe + plan/scene consistency → REVIEW.md + review.json
```

Sound is a separate, optional pass over the silent picture (see [Audio pipeline](#audio-pipeline)).

## `lib/html` modules

| Module | Responsibility | Boundary |
|---|---|---|
| `lib/index.js` | Registers the `motion_*` tools; parameter schemas; session workspace resolution | No rendering logic; no Python dependency |
| `lib/html/doctor.js` | Environment checks: Node, Chrome, FFmpeg/FFprobe, CJK fonts, Lemo index, v2 render layer, bundled skills | Reports only; installs nothing |
| `lib/html/library.js` | Reads the Lemo index; keyword search with top N results and match reasons; local STYLE.md lookup | Read-only metadata index; never downloads or plays demos |
| `lib/html/project.js` | Parses and validates `brief.json`, `plan.json`, `scenes.json`, scene sources, and the frame-exact timeline | Validates only; never edits a project |
| `lib/html/brief-gate.js` | Fixed requirement questions, `APPROVALS.json`, staged approvals, `requireApproval` hard gate | Never makes a choice for the user |
| `lib/html/render.js` | Preview PNGs; full-film JPEG→FFmpeg direct render; probe wrapper | Not concerned with visual taste |
| `lib/html/audit.js` | Static contract checks: `window.__ready` / `window.render(t)`, prohibited clocks, randomness and network APIs, missing local scripts/styles, CSS time-driven animation | A contract check, not a sandbox |
| `lib/html/review.js` | Probe, blank frames, first frame, plan/scene consistency → `REVIEW.md` + `review.json` | No 10-point aesthetic score |
| `lib/html/errors.js` | `MotionError` plus the stable error-code payload | Error modelling only |

`lib/index.js` imports only `lib/html/**` (pure Node plus the v2 render layer) and the optional
skills provider. It does not import Manim/manimgx/Python-era modules.

## Reused v2 layer

The `v2/` directory is not a second product. It is the frozen render layer that v4 reuses, plus the
optional Lemo reference index:

```text
v2/src/render/browser.mjs    Chrome discovery + a self-contained CDP client; captureBuffer(JPEG);
                             runtime scene-network enforcement for scene pages
v2/src/render/stream.mjs     JPEG Buffer → ffmpeg image2pipe (the direct-render core)
v2/src/render/html.mjs       loopback static HTTP server for scene pages
v2/src/render/probe.mjs      ffprobe facts + signalstats blank-frame scan
v2/library/lemo/index.json   99 Lemo style metadata entries (read-only; no demo assets)
```

See [docs/v2/README.md](docs/v2/README.md) for the optional v2 CLI.

## Bundled skills

`lib/skills.js` registers the package's own `skills/` directory as a skill provider, so the
workflow instructions ship with the plugin instead of requiring manual copies into the user's
skill directory:

- `skills/motion-director/` — the authoring workflow: requirement questions, storyboard, scene
  code, frames → render → review loop.
- `skills/motion-review/` — frame inspection and P0/P1/P2 fix lists.
- `skills/motion-style/` — translating a style reference into a new scene's visual grammar.

Skill registration failures are logged and skipped; they never block tool registration.

## Scene contract

Each scene is a standalone HTML page. The renderer drives it by time and captures a screenshot, so
the page must be a pure function of time:

```html
<!doctype html>
<meta charset="utf-8" />
<script>
  window.__ready = true
  window.render = (t) => { /* draw the frame for scene-local time t */ }
  // optional: window.__audit()
</script>
```

Hard requirements:

1. **Deterministic**: the same `t` produces the same frame. No `Date.now` / wall-clock dates /
   `Math.random` / network access; no clock-driven CSS transitions or keyframe animations.
2. **First frame is not blank**: at `t = 0` the scene already shows its core content.
3. **Text stays readable**: nothing clipped by the viewport and no overlapping text; readable
   content stays inside the safe area.
4. **Local assets**: fonts, images, and textures are local to the project or drawn on canvas. Use
   system font stacks — no web fonts.
5. **Ready signal**: set `window.__ready = true` only after the first frame is drawn.
6. Optional `window.__audit()` may return text-box information for layout inspection.

The renderer calls `window.render(t)` with scene-local seconds and waits for the returned value. If
`__ready` is a promise, it is awaited before rendering.

### Runtime network enforcement

Before the first scene page is loaded, `openBrowser` installs browser-level request interception
(CDP `Fetch.enable` + `Fetch.requestPaused`) in the headless Chrome session it controls. Callers pass
`allowedOrigins`: for the main pipeline and the v2 Lemo-demo path that is the exact origin of the
project's temporary static server (`http://127.0.0.1:<port>`). Requests from scene pages are allowed
only when they match one of those origins for HTTP(S), or use a local scheme (`data:`, `blob:`, `about:`); every other request
(including `file:`) is failed at the browser level with `BlockedByClient`. Other
loopback ports/hosts are not allowed, and omitting `allowedOrigins` fails closed.

`Fetch` only sees HTTP(S). Two further layers close the rest: before any page script runs,
`Page.addScriptToEvaluateOnNewDocument` installs a lockdown that replaces `WebSocket`, `EventSource`,
`Worker`/`SharedWorker`, `navigator.serviceWorker.register`, `RTCPeerConnection`, `WebTransport`, and
`navigator.sendBeacon` with throwing stubs (workers would not inherit the page-level `Fetch`
interception, and Service Worker requests go through their own network path); and Chrome is launched
with `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`, so external host
names do not resolve. This applies to frame previews, full renders, and the optional v2 Lemo-demo
reference path, because all of them go through `openBrowser`; it is an enforcement layer, not a
warning, and there is no opt-out environment variable.

This layer exists because determinism and privacy both require the picture pipeline to be local.
It does **not** make arbitrary scene code safe to run: a scene page is still HTML/JavaScript
executing in a browser process on your machine, and headless Chrome is launched with
`--no-sandbox` for portability (CI/containers), which disables Chrome's own OS-level sandbox. Do
not render scene code you do not trust, or render it in a disposable environment. See
[SECURITY.md](SECURITY.md).

### Static contract audit

`lib/html/audit.js` reads each scene source (with comments stripped, so guidance inside a comment
does not trigger a false positive) and reports the contract violations it can see without running
the page:

- **Errors** (`scene.contract`) — missing `window.render` / `window.__ready`, `Date.now()`,
  `Math.random()`, `fetch()` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`, remote `import()`, or
  an external `<script src="http(s)://…">`. A local `<script src="…">` whose file does not exist is
  reported as `scene.script.missing` (error). Error-level issues are attached to
  `motion_html_frames` output and **block** `motion_html_render`.
- **Warnings** — `performance.now()`, external CSS/font/image URLs, a local stylesheet that does not
  exist (`scene.stylesheet.missing`), CSS `transition:` / `animation:` declarations
  (`scene.css-animation`; wall-clock animation breaks the `render(t)` determinism contract, so drive
  motion from `t` instead), Lemo demo globals (`window.DUR` / `window.READY`), a missing
  `<meta charset>`, or a missing viewport meta tag.

The audit is a **contract check, not a sandbox**: it cannot prove a scene makes no network access,
which is why the renderer also enforces network blocking at the browser level. The audit never
changes a scene; fixes belong in the scene code.

## Direct-render pipeline

`motion_html_render` never writes per-frame images or intermediate clips. It runs one continuous
pipe:

```text
scene page served on http://127.0.0.1:<port>
  → headless Chrome CDP (scene network restricted to loopback/local)
  → for every frame: window.render(t)
  → Page.captureScreenshot(format: jpeg, quality: 94)
  → JPEG Buffer in memory
  → ffmpeg stdin: -f image2pipe -vcodec mjpeg -framerate <fps>
  → libx264, CRF 18, yuv420p, +faststart
  → <project>/out/final.mp4
```

- Frames are counted per scene from the validated plan: `frameStart = round(start × fps)`,
  `frames = round((start + duration) × fps) − frameStart`.
- Each scene page is loaded once; the renderer then calls `window.render(t)` per frame and waits
  two animation frames before capturing. A JPEG quality of 94 is the default (`quality` override:
  70–100).
- The encoder is H.264 (`yuv420p`), SDR, no alpha, with `+faststart`; the target is always a single
  MP4 (`out/final.mp4` by default). There are no per-scene MP4s and no concat list.
- The static audit runs before encoding. Any error-level scene issue rejects the render; warnings
  are returned in the report.
- A failed render deletes the partial MP4.
- `motion_html_frames` is the only tool that writes PNGs, and only for inspection; it does not
  delete them.

Defaults and overrides: `fps` defaults to `plan.fps`, `crf` is 18 (0–51), `quality` is 94 (70–100),
and `width`/`height` are derived from the aspect ratio (custom sizes must be even). See
[docs/en/TOOLS.md](docs/en/TOOLS.md#motion_html_render) for the full parameter list.

**Performance characteristics.** The pipe is capture-bound, not encode-bound. On a reference Apple
M3 Max, frame capture (scene render + screenshot + JPEG) runs at roughly 10–14 fps for 1080p, while
libx264 encodes 1080p at 200+ fps and 4K at ~72 fps with the default settings, so encoding overlaps
capture with a large margin. Consequently `crf` and `quality` are a size/fidelity trade-off, not a
speed knob, and changing the x264 preset for speed measured under a 1% wall-clock difference. Drafts
can use `quality: 80–85` (roughly 8–14% faster) and `crf: 20–22` (roughly 25–43% smaller); a
delivered cut keeps `quality: 90–94` and `crf: 18`.

## Audio pipeline

The picture is always encoded **silent** (`-an` is intentional). Sound is added afterwards as an
independent layer, and only when the request asks for it:

```text
brief.json bgm=auto
  → scripts/music.mjs        Openverse CC0 search → audio/bgm/track.* + selection.json
  (on failure)
  → scripts/bed.mjs          audio/bgm/bed.wav (deterministic synth pad)

scenes.json audio{bpm,quantize,bgm,cues}
  → scripts/lib/cues.mjs     anchor resolution (scene:seconds / scene:end) + BPM quantization
                             + align=end placement
  → scripts/lib/sfx.mjs      ffmpeg: anullsrc + adelay per cue + amix
  → audio/sfx/stem.wav + audio/sfx/cues.json

narration.json
  → scripts/narrate.mjs      TTS → audio/<provider>/timing.json + captions.srt

audio/sfx + timing + bgm
  → scripts/mix.mjs          mix_audio.py: voice + bgm (RMS alignment + ducking) + sfx (no ducking)
  → audio/master.wav         two-pass loudnorm → -14 LUFS / -1 dBTP / 48 kHz / 24-bit
  → ffmpeg mux               → out/final-narrated.mp4
```

- Cue quantization applies only to the **hit point**. For `align: "end"` (a riser whose tail must
  land on the beat), the hit is snapped to the grid first, then the start is back-calculated from
  the asset duration; a start before 0s is trimmed, and a cue entirely before 0s is skipped with a
  warning.
- Without narration, `mix.mjs` uses `plan.duration` (or `duration`) as the fixed length and still
  produces BGM + sound effects.
- `motion_probe` reports the audio track (codec / sample rate / channels / drift against the
  picture).
- `bgm=file` requires `audio.bgm` in `scenes.json`, otherwise `motion_audio_mix` fails. `bgm=auto`
  searches and snapshots a track, falling back to the synth pad. The plugin bundles no music.
- Muxing uses AAC at 192 kbit/s with `+faststart`. If narration outlasts the picture, the last
  video frame is cloned to cover the extra audio.

The audio layer does not participate in picture rendering: `scenes.json` may be a plain array (no
audio) or an object `{ scenes: […], audio: {…} }`.

## Project contract

```text
<session working directory>/dsh-motion-projects/<slug>/
  brief.json                 # the request (creative specification)
  storyboard.json            # optional authoring notes; not validated
  plan.json                  # validated timeline
  scenes.json                # scene list and sources
  scenes/<id>/index.html     # one self-contained HTML page per scene
  narration.json             # optional narration lines
  APPROVALS.json             # staged requirement gate (required before frames/render)
  out/                       # frames and MP4s
  REVIEW.md / review.json    # written by motion_review
```

Invariants enforced by `lib/html/project.js`:

- `plan.scenes[].start` is contiguous: the first scene starts at 0, each next `start` equals the
  previous `start + duration` (tolerance 0.5 frame).
- `sum(scene.duration) = plan.duration ± 1 frame`; `plan.fps` and `plan.aspect` must agree with
  `brief.json`.
- `scenes[].source` is relative to the project root, stays inside the project, ends in `.html` /
  `.htm`, and exists.
- `role` is an optional free-form string. There is no fixed `title | point | proof | statement |
  close` enum, and no fixed scene order or count.
- Every scene id in `plan.scenes` must have a matching entry in `scenes.json`; extra entries in
  `scenes.json` are an error.

Full field tables, limits, and error codes are in [docs/en/SCHEMA.md](docs/en/SCHEMA.md).

## Tool boundaries

| The plugin is | The plugin is not |
|---|---|
| Validates agent-authored projects and enforces the requirement gate | Generating content or copy; choosing answers for the user |
| Deterministic frame capture, direct render, and audit | Playing a preset demo as the deliverable |
| Providing style metadata from the Lemo index as reference | Downloading, playing, or redistributing Lemo demo material |
| Reporting blank frames, frame rate, first frame, consistency | Scoring aesthetics on a 10-point scale |
| Returning explicit error codes on failure | Falling back to a fixed template or route |

## License boundary of the Lemo reference

The plugin ships only the Lemo style **metadata index** (`v2/library/lemo/index.json`: names,
categories, demo titles, source links, license fields). It does not ship Lemo documents, demo
pages, films, posters, or stills. Lemo-Opuscar uses a custom per-file license (GitHub shows it as
`NOASSERTION`): its Markdown documents, including each style's `STYLE.md`, are CC BY-NC 4.0; its
demo films, posters, and stills are CC BY 4.0; its code is MIT. Any fetched or cached reference
material keeps those terms, and commercial use of the documents beyond Lemo's additional
permission requires a license from Lemo. See [NOTICE.md](NOTICE.md) for the exact terms and the
required attribution.

## Legacy paths

The pre-0.11 Python/Manim/manimgx pipeline (`scene.py`, `timeline.py`, `assemble.py`,
`motion.project.json`, route/template machinery, the bundled style library) is not part of the
runtime and has been removed from the package. It is not silently supported: the plugin will
reject a project that does not have the current contract. See
[docs/en/MIGRATION.md](docs/en/MIGRATION.md) for how to port such a project.

`v2/` remains only as the optional Lemo reference index and the frozen Chrome/FFmpeg render layer.
The old `routes/`, `templates/`, `python/motionkit/`, `library/`, and `blocks/` directories are not
on the runtime path.

## See also

- [docs/en/SCHEMA.md](docs/en/SCHEMA.md) — project field reference.
- [docs/en/TOOLS.md](docs/en/TOOLS.md) — complete tool reference.
- [docs/en/MIGRATION.md](docs/en/MIGRATION.md) — migrating legacy projects.
- [docs/en/DECISIONS.md](docs/en/DECISIONS.md) — decisions cited by source comments.
- [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) — tested runtimes and platforms.
- [docs/RELEASE.md](docs/RELEASE.md) and [VERSIONING.md](VERSIONING.md) — release process and version policy.
- [SECURITY.md](SECURITY.md) and [NOTICE.md](NOTICE.md) — security scope and third-party terms.
