# Project schema · brief, plan, scenes, audio

This is the canonical English project-field reference. The Chinese notes in
[docs/plugin/SCHEMA.md](../plugin/SCHEMA.md) are a legacy reference only; English and the code are
authoritative. Tool names, file names, and field names keep their English API identifiers in all
languages.

The validators in `lib/html/project.js`, `lib/html/brief-gate.js`, and `scripts/lib/cues.mjs`
decide what is accepted; this page describes their current rules.

## Project files

```text
<session working directory>/dsh-motion-projects/<slug>/
  brief.json                 # the creative specification (required)
  plan.json                  # the validated timeline (required)
  scenes.json                # scene list + sources (required)
  scenes/<id>/index.html     # one HTML page per scene (required)
  storyboard.json            # optional authoring notes; not validated
  narration.json             # optional narration lines
  APPROVALS.json             # staged requirement gate; required before frames/render
  out/                       # frames and MP4s
  REVIEW.md / review.json    # written by motion_review
```

A bare project name passed to a tool resolves to
`<session working directory>/dsh-motion-projects/<name>`; relative paths resolve from the session
working directory; absolute paths win. A project directory must contain `brief.json`,
`plan.json`, and `scenes.json`.

## Brief

`brief.json` stores the request. Required fields:
`schema, id, subject, contentType, audience, language, duration, fps, aspect`.
Optional fields: `tone, mustInclude, styleRefs, notes, delivery, captions, narration, style,
styleText, bgm`.

| Field | Type | Rules |
|---|---|---|
| `schema` | number | Must be `1`. |
| `id` | string | Non-empty. Use the project slug (`sky-blue`). |
| `subject` | string | Non-empty; the topic of the video. |
| `contentType` | string | Non-empty; an English phrase such as `science-explainer`, `explainer`, `data-story`, `title-sequence`, `how-to`. |
| `audience` | string | Non-empty. The requirement gate records one of `high`, `university`, `general`, `kids`, but any non-empty string passes project validation. |
| `language` | string | Non-empty language code, e.g. `zh`, `en`. |
| `duration` | number | Seconds, `4`–`600`. For videos longer than 120 seconds, segmenting into chapters is recommended. |
| `fps` | integer | `1`–`120`. `24`, `25`, `30`, `50`, `60` are the usual choices. |
| `aspect` | string | `16:9`, `9:16`, `1:1`, or `custom`. |
| `width`, `height` | integer | Required when `aspect` is `custom`: positive even numbers (for example 2560×1080). |
| `tone` | string[] | Optional writing hint; recommended to be an array of strings. |
| `mustInclude` | string[] | Optional points the video must cover; recommended to be an array of strings. |
| `styleRefs` | string[] | Optional Lemo ids such as `lemo/blueprint`; recommended to be an array of strings. |
| `notes` | string | Optional constraints and prohibitions. |
| `delivery` | string | Requirement-gate result: `narrated` or `silent` (derived from the narration answer). |
| `captions` | string | Requirement-gate result: `burned-in` or `none`. Captions are burned into the scene picture, not a separate track. |
| `narration` | string | Requirement-gate answer: `none`, `zh-neutral`, `zh-warm`, or `en-neutral`. |
| `style` | string | Requirement-gate answer: a Lemo slug (for example `blueprint`), `custom`, or `auto`. |
| `styleText` | string | Free-form style description; required when `style` is `custom`. |
| `bgm` | string | Requirement-gate answer: `none`, `file`, or `auto`. `synth` is a legacy value that means "synth pad only". |

Type problems in `tone` / `mustInclude` / `styleRefs` / `notes` are reported as **warnings**, not
errors; the required fields, `duration`, `fps`, `aspect`, and custom dimensions are errors.

The gate answers are stored authoritatively in `APPROVALS.json` (`requirements.brief`).
`brief.json` remains the creative specification; `motion_review` reads the approved brief first
and falls back to `brief.json` for its audio expectation check.

Example:

```json
{
  "schema": 1,
  "id": "sky-blue",
  "subject": "Why is the sky blue",
  "contentType": "science-explainer",
  "audience": "general",
  "language": "en",
  "duration": 15,
  "fps": 30,
  "aspect": "16:9",
  "tone": ["curious", "precise"],
  "mustInclude": ["Rayleigh scattering"],
  "styleRefs": ["lemo/blueprint"],
  "notes": "Do not draw a cartoon sun; land the conclusion on scattering wavelength."
}
```

## Plan

`plan.json` is the timeline the tools validate. Fields: `schema, duration, fps, aspect, scenes[]`.

| Field | Type | Rules |
|---|---|---|
| `schema` | number | Must be `1`. |
| `duration` | number | Positive seconds; within one frame of `brief.duration`, and equal to the sum of scene durations within one frame. |
| `fps` | integer | `1`–`120`; must equal `brief.fps`. |
| `aspect` | string | `16:9` / `9:16` / `1:1` / `custom`; must equal `brief.aspect`. |
| `width`, `height` | integer | Required when `aspect` is `custom`; positive even numbers and consistent with the brief. |
| `scenes` | array | Non-empty array of `{ id, role?, start, duration }`. |

Per-scene rules:

- `id`: non-empty string, unique within the plan. Use short English ids (`open`, `develop`,
  `landing`); ids do not carry narrative roles.
- `role`: optional free-form string. There is no fixed enum (`title` / `point` / `proof` /
  `statement` / `close` are not required, and any order or number of scenes is allowed). A
  non-string `role` is a warning and the scene is treated as `role: "scene"`.
- `start`: non-negative seconds. The first scene must start at `0`; each next scene must start at
  the previous `start + duration`, with a tolerance of half a frame.
- `duration`: positive seconds. Scene durations are converted to whole frames
  (`round(start × fps)`, `round((start + duration) × fps)`), so define scene lengths from integer
  frame counts to avoid drift.

Example:

```json
{
  "schema": 1,
  "duration": 15,
  "fps": 30,
  "aspect": "16:9",
  "scenes": [
    { "id": "open",    "start": 0,  "duration": 4 },
    { "id": "develop", "start": 4,  "duration": 6 },
    { "id": "landing", "start": 10, "duration": 5 }
  ]
}
```

## Scenes

`scenes.json` maps each plan scene to an HTML source. It may be a plain array, or an object with a
`scenes` array (an `items` array is also accepted). The object form is required when the project
has audio, so that the optional `audio` section can sit next to the scene list:

```json
{
  "scenes": [
    { "id": "open",    "source": "scenes/open/index.html",    "start": 0,  "duration": 4 },
    { "id": "develop", "source": "scenes/develop/index.html", "start": 4,  "duration": 6 },
    { "id": "landing", "source": "scenes/landing/index.html", "start": 10, "duration": 5 }
  ],
  "audio": { }
}
```

| Field | Type | Rules |
|---|---|---|
| `id` | string | Must match a `plan.scenes[].id`. A plan scene without an entry here is `scene.missing`. |
| `source` | string | Relative to the project root, inside the project, ending in `.html` or `.htm`, and the file must exist. Absolute paths and paths escaping the project are rejected. |
| `start`, `duration` | number | Should match `plan.json` within one frame. Missing values fall back to the plan with a warning; differences beyond one frame are `plan.invalid`. |
| `role` | string | Optional free-form string, as in the plan. |

Extra entries in `scenes.json` with no matching plan scene are an error.

Each source is a standalone HTML page that exposes `window.__ready` and `window.render(t)`:
`t` is **scene-local** seconds (0 at the scene start). The full contract is in
[ARCHITECTURE.md](../../ARCHITECTURE.md#scene-contract).

## Audio (optional)

An `audio` object next to the scene list only affects `motion_audio_mix`. It never participates in
picture rendering, and the plain-array form of `scenes.json` means "no audio".

```json
"audio": {
  "bpm": 120,
  "quantize": "beat",
  "offset": 0,
  "bgm": {
    "src": "bgm/bed.mp3",
    "gainDb": -20,
    "loop": true,
    "duck": true,
    "seek": 12.0,
    "delay": 0,
    "duration": 15.0,
    "fadeIn": 0.6,
    "fadeOut": 1.2
  },
  "cues": [
    { "at": "hook:0", "src": "sfx/riser.wav", "align": "end", "gainDb": -6 },
    { "at": "hook:2.0", "src": "sfx/impact.wav", "gainDb": -3 },
    { "at": "data:0.6", "src": "sfx/tick.wav", "gainDb": -14, "repeat": { "every": 0.08, "count": 12 } }
  ]
}
```

### Grid fields

| Field | Meaning |
|---|---|
| `bpm` | Beats per minute, positive. Required when `quantize` is on; 120 BPM = one beat per 0.5s. |
| `quantize` | Grid step in beats: `beat` (1), `half-beat` (0.5), `quarter` (0.25), `bar` (4), `off` / `none`, or a positive number of beats. `offset` is the grid origin in seconds (default 0). |
| `offset` | Grid origin in seconds (default `0`). Must be a number. |

### BGM fields

| Field | Meaning |
|---|---|
| `bgm.src` | Music file relative to the project root. A short track is looped to fill the film when `loop` is true. |
| `bgm.seek` | **In-track start point** in seconds: begin taking audio from second N of the music. The legacy field `start` is a synonym; it is **not** a timeline delay. |
| `bgm.delay` | **Timeline delay** in seconds (default 0): the music enters at second N of the film. |
| `bgm.duration` | Take at most this many seconds from `seek`; shorter sources follow `loop` (loop or silence). |
| `bgm.gainDb` | Overlay gain in dB. If given, it is an absolute gain; if omitted, the music is aligned to the narration level (-18 dB) or kept at its original level when there is no narration. |
| `bgm.loop` | Loop to fill the film (default true). |
| `bgm.duck` | Duck the mid/high band while narration plays (default true). |
| `bgm.fadeIn` / `bgm.fadeOut` | Fade seconds; defaults 0.6 / 1.2. |

### Cue fields

| Field | Meaning |
|---|---|
| `cues[].at` | Hit point: a number of seconds, `"scene:1.5"` (scene start + 1.5s), `"scene:end"`, `"start"`, or `"end"`. |
| `cues[].src` | Sound-effect file relative to the project root; it must exist. |
| `cues[].align` | `start` (default) or `end`: with `end`, the **tail** of the asset lands on `at` — use this for risers. |
| `cues[].gainDb` | Per-cue gain, default 0. |
| `cues[].fadeIn` / `fadeOut` | Seconds; defaults 8 ms / 12 ms (anti-click), never longer than the asset. |
| `cues[].trim` / `duration` | Trim from the head / take only this many seconds. Both are non-negative. |
| `cues[].snap` | Overrides the global `quantize` for this cue; `"off"` disables snapping. |
| `cues[].repeat` | `{ every, count }` or `{ every, until }` (`until` uses the same anchor syntax). Expansion is capped at 200 cues total. |

Cue placement rules:

- Quantization applies only to the **hit point**. An `align: "end"` cue is snapped to the beat
  first, then its start is back-calculated from the asset duration by the renderer.
- A cue whose start falls before 0s is trimmed; a cue entirely before 0s is skipped with a warning.
  A cue whose tail passes the film end is truncated at the film duration, with a warning.
- Invalid audio fields fail the mix. The cue parser tags those errors `audio.invalid` and includes
  the field path in the message (for example `audio.quantize: ...`); through the
  `motion_audio_mix` tool they surface as `render.failed` with that message.

Products: `audio/sfx/stem.wav` (film-length sound-effect stem) and `audio/sfx/cues.json` (placed
cue table). The mix writes `audio/master.wav` (-14 LUFS / -1 dBTP / 48 kHz / 24-bit) and, when a
rendered MP4 is available, muxes it into `out/final-narrated.mp4` by default.

### Automatic music (`bgm=auto`)

The requirement gate answer `bgm=auto` promises that `motion_audio_mix` produces music. When
`audio.bgm` is absent, the mix resolves a source in this order:

```text
audio/bgm/selection.json (valid snapshot) → user-level library
  → Openverse search (CC0 / Freesound)
  → download + sha256 → write selection.json
  → on failure: audio/bgm/bed.wav (deterministic synth pad, calm preset)
```

`selection.json` records `id / title / creator / license / licenseUrl / sourceUrl / landingUrl /
duration / file / sha256 / score / query`. The plugin bundles no tracks; the optional user-level
cache lives at `~/.dsh/cache/dsh-motion/music/library.json` (or `$DSH_HOME/cache/dsh-motion/music/`)
and is skipped automatically when it cannot be written. `bgm=file` requires `audio.bgm` in
`scenes.json`; `bgm=auto` and the legacy `bgm=synth` can both fall back to the synth pad.

### Narration (`narration.json`, optional)

When the gate answer is a narration option, write the narration lines to `narration.json` and run
`motion_narrate`:

```json
{
  "provider": "edge",
  "voice": "zh-CN-XiaoxiaoNeural",
  "duration": 15,
  "lines": [
    { "id": 1, "text": "Look up at the sky.", "start": 0.5 },
    { "id": 2, "text": "The blue you see is scattered sunlight.", "start": 3.2 }
  ]
}
```

| Field | Meaning |
|---|---|
| `lines` | Required non-empty array of `{ id, text, start? }`. `id` is a string or number and must be unique; `text` is required; `start` is the requested start time in seconds (if omitted, lines are chained). |
| `provider` | `edge` or `say`. Defaults to `edge` when omitted; `say` works only on macOS. |
| `voice` | `edge` defaults to `zh-CN-XiaoxiaoNeural`; `say` defaults to `Tingting`. |
| `rate` | `edge` uses percentages (`+10%`, `-5%`, default `+0%`); `say` uses words per minute (default 230). |
| `pitch`, `volume` | `edge` only; default `+0Hz` / `+0%`. |
| `duration` | Film duration in seconds. Defaults to `max(30, last audio end + 0.5)`. |
| `edge` | Optional object `{ voice, rate, pitch, volume, proxy, retries }` used by the `edge` provider. |

`motion_narrate` writes `audio/<provider>/l<id>.mp3`, `audio/<provider>/l<id>.json`, a combined
`timing.json`, and `captions.srt`. Lines are cached by a hash of provider/voice/rate/pitch/volume/
text/proxy; use `force: true` to re-synthesise.

## Storyboard (optional)

`storyboard.json` is an authoring document. The tools never read or validate it; it exists so the
agent can record design tokens, per-scene intent, copy, and motion beats before writing HTML. Keep
it consistent with `plan.json` and `scenes.json` by hand.

## APPROVALS.json

The requirement gate writes a staged ledger. In `lib/html/brief-gate.js`:

```json
{
  "version": 1,
  "projectId": "sky-blue",
  "project": "/absolute/project/dir",
  "mode": "standard",
  "createdAt": "…",
  "stages": {
    "requirements": {
      "label": "需求",
      "status": "approved",
      "at": "…",
      "by": "agent",
      "confirmation": "ask_user_question id",
      "note": "…",
      "brief": { "duration": "15s", "aspect": "1920x1080", "fps": "30fps", "delivery": "silent", "style": "auto", "audience": "general", "narration": "none", "captions": "none", "bgm": "none", "…": "…" },
      "briefHash": "sha256…"
    }
  }
}
```

Modes and stages:

| Mode | Stages |
|---|---|
| `light` | requirements → script_storyboard → look → start |
| `standard` | requirements → script → storyboard → look → delivery → start |
| `full` | requirements → script → storyboard → animatic → look → delivery → start |

- `requirements` and `start` approval require a `confirmation` token (the id of an
  `ask_user_question` call).
- A stage can be approved only after all earlier stages are approved; skipping is
  `approval.pending`.
- Re-approving `requirements` resets downstream stages to `pending`.
- The approved requirements record is hashed; a manual edit that breaks the hash makes the ledger
  `tampered`.
- Refusals, approvals, and init events are appended to `<project>/.dsh-motion/approvals.jsonl`.
- The ledger must belong to the project directory (`projectId` equals the directory name).
- `motion_html_frames` requires an approved, complete `requirements` stage;
  `motion_html_render` requires every stage of the mode to be approved.

## Tool results

Successful tools print pretty-printed JSON. A typical frame-preview result:

```json
{
  "ok": true,
  "project": "sky-blue",
  "frames": ["/abs/path/dsh-motion-projects/sky-blue/out/frames/title/frame-000001.png"],
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "issues": []
}
```

The `frames` tool also returns `captures` (scene and time for each file), `audit`, and
`warnings`; see [TOOLS.md](TOOLS.md) for each tool's complete return shape.

## Errors

A tool failure returns an error payload instead of throwing at the model:

```json
{
  "ok": false,
  "error": {
    "code": "scene.contract",
    "message": "3 个 scene 契约错误，先修 scene 再渲染：…",
    "issues": [{ "code": "scene.contract", "severity": "error", "message": "…", "scene": "open", "source": "scenes/open/index.html", "line": 12 }],
    "hint": "…"
  }
}
```

Error `code`s, JSON field names, and tool names are stable English identifiers. Human-readable
`message` / `hint` text is currently Chinese in the implementation; match on `code` and fields, not
on message text.

Codes emitted by the contract layer (`lib/html/errors.js`):

| Code | Meaning |
|---|---|
| `brief.invalid` | `brief.json` missing, unparsable, or a required field/limit is invalid. |
| `plan.invalid` | Timeline gaps, duration mismatch, fps/aspect disagreement, duplicate ids, or scenes/plan mismatch. |
| `scene.missing` | A scene source is absent from `scenes.json`, does not exist, or escapes the project. |
| `scene.contract` | A scene source is absolute or not `.html`/`.htm`, or the static audit found error-level contract violations (missing `window.render`/`__ready`, prohibited API, external script). |
| `scene.script.missing` | A scene references a local `<script src>` file that does not exist. The render aborts: the page would load with missing code. (Other audit findings such as a missing local stylesheet or wall-clock CSS animation stay warning-level and appear in `issues`.) |
| `render.failed` | Frame capture or encoding failed, Chrome is missing, dimensions/fps/crf are invalid, or an underlying Node script (narration, mix) exited non-zero. |
| `review.failed` | The video to probe/review is missing, or probing failed. |
| `project.missing` | The project directory (or the `project` argument) cannot be resolved. |
| `project.io` | A project or scene file cannot be read. |
| `scenes.invalid` | `scenes.json` is not an array or `{ scenes: [...] }` / `{ items: [...] }`. |
| `doctor.failed` | Declared in the error-code list; the environment doctor normally reports problems through `ready`/`warnings`/`hints` instead of throwing. |
| `library.missing` | The Lemo index is missing, malformed, or has no such style. |

The requirement gate adds `approval.invalid` (bad stage/status/mode or an incomplete requirements
record), `approval.missing` (no ledger), `approval.pending` (unapproved stages, including
prerequisite stages), and `approval.confirmation` (`requirements`/`start` approved without a
confirmation token).
`motion_brief_approve` also returns `{ ok: false, code: "approval.required", missing, questions }`
when answers are still missing — that is a normal response, not a thrown error.

Every `issues[]` entry has `{ code, severity: "error" | "warning", message }` plus optional
`scene`, `source`, and `line`.

## Validation summary

| Checked by | What it enforces |
|---|---|
| Project validation (`lib/html/project.js`) | Required brief fields and limits, plan timeline and fps/aspect agreement, scene sources, plan↔scenes id consistency. Run by frames, render, and review. |
| Static scene audit (`lib/html/audit.js`) | Scene page contract and prohibited APIs. Frames reports and render blocks error-level findings. |
| Requirement gate (`lib/html/brief-gate.js`) | Staged approvals; frames needs `requirements`, render needs the whole mode. |
| Release review (`lib/html/review.js`) | Probe facts, blank frames, first frame, scene audit, plan/scene consistency, and audio presence. |
