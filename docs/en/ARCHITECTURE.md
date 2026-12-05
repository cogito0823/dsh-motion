# Architecture · v4 agent-scene + JPEG direct render

`dsh-motion` is a DeepSeek Harness plugin for making animated short videos. It is built on one
rule: **the agent writes the animation as code; the plugin owns the contract, the encoder, and the
evidence.**

The current pipeline is **v4**: the agent writes a fresh HTML/Canvas scene for every request; the
plugin validates the project contract, renders preview frames, streams frames into FFmpeg for a
deterministic MP4, and audits the finished video. There is no fixed demo, no route directory, and no
scene template library. Lemo styles are read-only **style references**; their demos are never
played, copied, or packaged.

This document adapts the Chinese original [ARCHITECTURE.md](../../ARCHITECTURE.md) and describes
the implementation in `lib/` and `v2/`. Field-level contracts are in
[SCHEMA.md](SCHEMA.md); the tool reference is in [TOOLS.md](TOOLS.md).

## Data flow

```text
user request
   │
   ▼
DSH agent (model) · skills/motion-director
   ├─ motion_library        reads v2/library/lemo/index.json (style index; no demos)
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
   lib/html/render.js    Chrome captureBuffer(JPEG)
                         → ffmpeg image2pipe
                         → H.264 / yuv420p / faststart
                         → one out/final.mp4
   ▼
motion_probe / motion_review
   lib/html/render.js    ffprobe + blank-frame scan
   lib/html/review.js    probe + plan/scene consistency → REVIEW.md + review.json
```

Sound is a separate, optional pass over the silent picture (see
[Audio pipeline](#audio-pipeline)).

## `lib/html` modules

| Module | Responsibility | Boundary |
|---|---|---|
| `lib/index.js` | Registers the `motion_*` tools; parameter schemas; session workspace resolution | No rendering logic; no Python dependency |
| `lib/html/doctor.js` | Environment checks: Node, Chrome, FFmpeg/FFprobe, CJK fonts, Lemo index, v2 render layer, bundled skills | Reports only; installs nothing |
| `lib/html/library.js` | Reads the Lemo index; keyword search with top N results and match reasons; local STYLE.md lookup | Read-only index; never downloads or plays demos |
| `lib/html/project.js` | Parses and validates `brief.json`, `plan.json`, `scenes.json`, scene sources, and the frame-exact timeline | Validates only; never edits a project |
| `lib/html/brief-gate.js` | Fixed requirement questions, `APPROVALS.json`, staged approvals, `requireApproval` hard gate | Never makes a choice for the user |
| `lib/html/render.js` | Preview PNGs; full-film JPEG→FFmpeg direct render; probe wrapper | Not concerned with visual taste |
| `lib/html/audit.js` | Static checks for `window.__ready` / `window.render(t)` / prohibited clocks, randomness, and network APIs | No aesthetic scoring |
| `lib/html/review.js` | Probe, blank frames, first frame, plan/scene consistency → `REVIEW.md` + `review.json` | No 10-point aesthetic score |
| `lib/html/errors.js` | `MotionError` plus the stable error-code payload | Error modelling only |

`lib/index.js` imports only `lib/html/**` (pure Node plus the v2 render layer) and the optional
skills provider. It does not import Manim/manimgx/Python-era modules.

## Reused v2 layer

The v2 directory is not a second product. It is the frozen render layer that v4 reuses, plus the
optional Lemo reference index:

```text
v2/src/render/browser.mjs    Chrome discovery + a self-contained CDP client; captureBuffer(JPEG)
v2/src/render/stream.mjs     JPEG Buffer → ffmpeg image2pipe (the direct-render core)
v2/src/render/html.mjs       loopback static HTTP server for scene pages
v2/src/render/probe.mjs      ffprobe facts + signalstats blank-frame scan
v2/library/lemo/index.json   99 Lemo style references (read-only)
```

See [docs/v2/README.md](../v2/README.md) for the optional v2 CLI.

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

### Static audit

`lib/html/audit.js` reads each scene source (with comments stripped, so guidance inside a comment
does not trigger a false positive) and reports:

- **Errors** — missing `window.render` / `window.__ready`, `Date.now()`, `Math.random()`,
  `fetch()` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`, remote `import()`, or an external
  `<script src="http(s)://…">`. Error-level issues are attached to `motion_html_frames` output and
  **block** `motion_html_render` with `scene.contract`.
- **Warnings** — `performance.now()`, external CSS/font/image URLs, Lemo demo globals
  (`window.DUR` / `window.READY`), a missing `<meta charset>`, or a missing viewport meta tag.

The audit never changes a scene; fixes belong in the scene code.

## Direct-render pipeline

`motion_html_render` never writes per-frame images or intermediate clips. It runs one continuous
pipe:

```text
scene page served on http://127.0.0.1:<port>
  → headless Chrome CDP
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
[TOOLS.md](TOOLS.md#motion_html_render) for the full parameter list.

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

Full field tables, limits, and error codes are in [SCHEMA.md](SCHEMA.md).

## Tool boundaries

| The plugin is | The plugin is not |
|---|---|
| Validates agent-authored projects and enforces the requirement gate | Generating content or copy; choosing answers for the user |
| Deterministic frame capture, direct render, and audit | Playing a preset demo as the deliverable |
| Providing style references from the Lemo index | Downloading or packaging Lemo demos |
| Reporting blank frames, frame rate, first frame, consistency | Scoring aesthetics on a 10-point scale |
| Returning explicit error codes on failure | Falling back to a fixed template or route |

## Legacy paths

The pre-0.11 Python/Manim/manimgx pipeline (`scene.py`, `timeline.py`, `assemble.py`,
`motion.project.json`, route/template machinery, the bundled style library) is not part of the
runtime and has been removed from the package. It is not silently supported: the plugin will
reject a project that does not have the current contract. See [MIGRATION.md](MIGRATION.md) for how
to port such a project.

`v2/` remains only as the optional Lemo reference index and the frozen Chrome/FFmpeg render layer.
The old `routes/`, `templates/`, `python/motionkit/`, `library/`, and `blocks/` directories are not
on the runtime path.
