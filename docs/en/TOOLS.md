# Tool reference · all `motion_*` tools

`dsh-motion` registers eleven tools. **Tool names and parameter names are the English API
identifiers**: they are never translated, and they stay the same in every locale. This page is the
complete reference; the parameter schemas in `lib/index.js` are the source of truth.

The eleven tools (the order they are registered in `lib/index.js`):

| # | Tool | One-line purpose |
|---|---|---|
| 1 | `motion_doctor` | Environment preflight (Node, FFmpeg, Chrome, fonts, Lemo index). |
| 2 | `motion_library` | Search the read-only Lemo style index. |
| 3 | `motion_narrate` | Synthesise `narration.json` into TTS audio, timing, and SRT. |
| 4 | `motion_audio_mix` | Render the sound-effect layer, mix narration/BGM/SFX, and mux into the MP4. |
| 5 | `motion_brief_questions` | Return the conditional requirement questions. |
| 6 | `motion_brief_approve` | Record the user's answers as the `requirements` stage. |
| 7 | `motion_approvals` | Initialise, advance, or check the staged approval ledger. |
| 8 | `motion_html_frames` | Capture preview PNGs and run the static scene audit; the browser session blocks non-local scene network. |
| 9 | `motion_html_render` | Render the project to one MP4 (direct JPEG → FFmpeg pipe). |
| 10 | `motion_review` | Probe the finished film, check the contract, write `REVIEW.md`/`review.json`. |
| 11 | `motion_probe` | Audit an existing MP4: frame facts, CFR, blank frames, audio. |

`formula_check` appears in [PLAN.md](../plugin/PLAN.md) as an optional capability but is **not
registered** in the current plugin; do not call it. The legacy `motion_frames`, `motion_render`,
`motion_setup`, and `motion_project_init` tools were removed — see [MIGRATION.md](MIGRATION.md).

## Calling conventions

- **Project argument.** Every project tool takes `project`. A bare name (`"sky-blue"`) resolves to
  `<session working directory>/dsh-motion-projects/sky-blue`; a relative path resolves from the
  session working directory; an absolute path wins. The session working directory comes from the
  DeepSeek Harness `workingDirectory` service (then the session header, then the default
  directory). If none is available, pass an absolute project path.
- **Parameter schemas.** Every tool's `parameters` object sets `additionalProperties: false`, so
  unknown parameters are rejected by the schema; optional parameters may be omitted.
- **Output shape.** Tools return text content containing pretty-printed JSON. A successful call
  returns the tool's result object; an expected failure returns
  `{ "ok": false, "error": { "code", "message", "issues?", "hint?" } }` instead of throwing.
  Malformed arguments are rejected by the harness schema before the tool runs.
- **Timeouts.** Per-tool limits registered in `lib/index.js`: doctor 120 s, library 30 s, brief
  questions/approve/approvals 60 s, frames 300 s, narrate and audio mix 15 min, render 1 h, review
  10 min, probe 5 min.
- **Message language.** Tool names, parameter names, error `code`s, and JSON field names are stable
  English API identifiers. Human-readable `message` / `hint` / stage `label` text is currently
  Chinese in the implementation; match on `code` and field names, not on message text.
- **No aesthetic score.** Frame- and video-related tools report facts, not taste. Visual judgement
  belongs to the `motion-review` skill and to the user.

---

## `motion_doctor`

Environment preflight. Run it once before the first project. It checks Node, FFmpeg, FFprobe,
Chrome, CJK fonts, the Lemo index, the v2 render modules, and the bundled skills. It only reports;
it installs nothing and starts no render.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| — | — | — | — | The parameter object is empty (`{}`); no options. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true` when the picture pipeline is ready: `node && ffmpeg && ffprobe && chrome && library && v2`. Fonts are not part of `ok` (a missing CJK font is only a warning). |
| `ready` | Object of booleans: `node`, `ffmpeg`, `ffprobe`, `chrome`, `fonts`, `library`, `v2`. |
| `checks` | Full details: `node` (version, required), `ffmpeg` / `ffprobe` (bin, version, banner or error/hint), `chrome` (path, version, `versionOk`), `fonts` (scanned dirs, `fcList`, `cjkFonts`, `latinFonts`, `cjkCount`), `library` (index path, total, categories, cachedDocs, source, license), `v2` (missing modules), `skills` (count, names), `python` (`required: false`; the picture pipeline needs no Python). |
| `warnings` | Non-blocking problems (for example: Chrome exists but `--version` failed; no CJK font found). |
| `hints` | Actionable fixes; deduplicated. |
| `platform` | `process.platform/process.arch`. |
| `elapsedMs` | Wall time of the checks. |

**Errors**

Missing dependencies are reported in `ready` / `warnings` / `hints`; they are not thrown. Run the
tool again after fixing the environment.

---

## `motion_library`

Searches the read-only Lemo style index (`v2/library/lemo/index.json`, 99 styles) and returns style
reference cards. It never downloads or plays demos; it only returns index data and reference URLs
(plus local `STYLE.md` paths when a style document is already cached).

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `query` | string | no | `""` | Keywords: style name, Chinese name, category, or demo title (for example `"blueprint"`, `"art deco"`, `"title"`). |
| `limit` | integer | no | `8` | Number of results, 1–20. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | Always `true` unless the index is broken. |
| `query`, `total`, `limit` | Echo of the query; index size; effective limit. |
| `needsInput` | `true` when the query is empty or matched nothing. |
| `source` | `{ type, name, url, license }` of the index. |
| `categories` | `[{ name, count }]`, sorted by count. |
| `results` | Style cards: `id`, `slug`, `name`, `nameZh`, `category`, `demoTitle`, `license`, `usage: "style-reference-only"`, `reference` (`styleSource`, `tokensSource`, `sourcePage`, `localStylePath`, `localTokensPath`, `demoEntry`, `demoCached`), `score`, `reasons`. |
| `hint` | Present when the query produced no matches, or when input is needed. |

Empty query returns categories with `needsInput: true` and **no default pick** — the agent must
choose a style from the request.

**Errors**

- `library.missing` — the index file is missing, is not valid JSON, or does not have the expected
  schema (`schema: 1` + `items[]`).

---

## `motion_narrate`

Synthesises `narration.json` line by line into narration audio, a combined timing file, and a
sidecar SRT. This is the TTS step only: it does not mix and does not touch the picture.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. Must exist and contain `narration.json`. |
| `provider` | string enum | no | from `narration.json`, else `edge` | `edge` (edge-tts, needs Python + `edge-tts`) or `say` (macOS offline). |
| `voice` | string | no | from `narration.json`; `edge`: `zh-CN-XiaoxiaoNeural`, `say`: `Tingting` | Voice name. |
| `rate` | string | no | from `narration.json`; `edge`: `+0%`, `say`: `230` | Speech rate. Pass a string: `"+10%"` / `"-5%"` for edge, words per minute for say. |
| `force` | boolean | no | `false` | Ignore the cache and re-synthesise every line. |
| `out` | string | no | `<project>/audio/<provider>` | Output directory. A relative path resolves from the session working directory. |
| `python` | string | no | resolver order (see [PLATFORM.md](PLATFORM.md#narration-tts)) | Python interpreter that has `edge-tts` installed. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true` on success. |
| `project` | Absolute project directory. |
| `provider`, `voice`, `rate` | Effective TTS settings. |
| `outDir` | Directory containing the line audio, `timing.json`, and `captions.srt`. |
| `timing`, `srt` | Absolute paths of `timing.json` and `captions.srt`. |
| `duration` | Film duration used for the SRT (from `narration.json` or the last line). |
| `lines` | `[{ id, start, end, audioEnd, text, estimated }]`. `estimated` is `true` for `say` words (no word boundaries). |
| `concurrency`, `cacheHits`, `ttsMs`, `ttsWallMs`, `totalMs` | Performance/caching report. |
| `warnings` | Overlaps, lines exceeding the film duration, and similar. |

**Errors**

- `project.missing` — the project directory or argument cannot be resolved.
- `render.failed` — the narration script failed (missing `narration.json`/`lines`, missing Python
  package, TTS failure, unsupported platform for `say`, …). The message carries the script output
  tail.

**Notes**

- `narration.json` fields are documented in [SCHEMA.md](SCHEMA.md#narration-narrationjson-optional).
- Lines are cached by a hash of provider/voice/rate/pitch/volume/text/proxy; re-running is cheap
  unless `force: true`.
- Narrated projects are delivered in two passes: render the silent picture first, then
  `motion_audio_mix` muxes the audio in.

---

## `motion_audio_mix`

Renders the sound-effect cue layer and mixes narration + background music + sound effects into a
master WAV, optionally muxing the master into an already-rendered MP4. The picture itself is never
re-rendered.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. |
| `video` | string | no | `<project>/out/final.mp4` when that file exists | MP4 to mux the audio into. Relative paths resolve from the session working directory. If the default file does not exist, the tool only produces the master WAV; an explicitly passed missing video is an error. |
| `out` | string | no | with video: `<video base>-narrated.mp4`; without video: `<project>/audio/master.wav` | Output MP4 (when muxing) or master WAV path. |
| `music` | string | no | `audio.bgm.src` from `scenes.json` | Music file overriding `audio.bgm.src`. Relative paths resolve from the session working directory. |
| `musicGainDb` | number | no | `audio.bgm.gainDb`, else level-aligned | Music overlay gain in dB. |
| `sfx` | string | no | re-rendered from `audio.cues` | Use an existing sound-effect stem instead of re-rendering the cue layer. |
| `cues` | boolean | no | `true` | Read `audio.cues` and render the sound-effect layer. `false` skips the SFX layer but **still reads `audio.bgm`**. |
| `duration` | number | no | `timing.json` duration, else `plan.json` duration | Film duration in seconds. |
| `python` | string | no | `python`/resolver (see [PLATFORM.md](PLATFORM.md#audio-mixing)) | Python interpreter that has numpy. |
| `lufs` | number | no | `-14` | Target integrated loudness (LUFS). True peak is -1 dBTP. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true` on success. |
| `project` | Absolute project directory. |
| `timing` | Narration timing file used, or `null` when there is no narration. |
| `premaster`, `master` | Intermediate and final WAV paths. |
| `music`, `musicGainDb` | Effective music file and gain. |
| `sfx`, `sfxCues` | Sound-effect stem and `{ count, stem, warnings }` when the cue layer was rendered. |
| `autoMusic` | When automatic music generation ran: `{ source, id?, title?, creator?, license?, licenseUrl?, file? }` (`source` is `openverse`, `library`, or `synth`). |
| `duration`, `stems`, `duck` | Mix duration, stem count, ducking ratio. |
| `voiceRms`, `musicRms`, `musicSeek`, `musicDelay`, `musicDuration`, `sfxRms` | Level and BGM placement report. |
| `loudness` | `{ lufs, truePeakDb, lra }` measured on the master. |
| `stream` | Audio stream facts of the master. |
| `gaps` | Narration-gap report data. |
| `mux`, `muxDuration`, `padded` | When muxing: output path, duration, and the padding applied if the audio outlasted the picture. |
| `warnings` | Non-fatal mix warnings. |

**Errors**

- `project.missing` — the project directory or argument cannot be resolved.
- `render.failed` — the mix script failed. The message carries the script output tail, including
  audio-field errors such as `audio.bgm.src: …` and gate-commitment errors such as
  “`brief` requires background music (`bgm=file`) but `scenes.json` has no `audio.bgm`”.

**Notes**

- Needs FFmpeg/FFprobe and Python with numpy. Without numpy, picture rendering and review still
  work; only audio mixing fails.
- `audio.bgm` is always read; `cues: false` only turns off the sound-effect layer.
- Muxing encodes AAC at 192 kbit/s with `+faststart`; if narration is longer than the picture, the
  last video frame is cloned to cover the extra audio.
- Relative `out` / `video` / `music` / `sfx` paths resolve from the session working directory;
  `audio.bgm.src` resolves from the project root.
- `bgm=auto` resolves, in order: `audio/bgm/selection.json` → user-level library → Openverse CC0
  search + download → deterministic synth pad. `bgm=file` requires `audio.bgm`.
- Captions are burned into the scene picture by the scenes themselves; `captions.srt` is a sidecar.

---

## `motion_brief_questions`

Requirement gate step 1: returns the conditional question set the agent must put to the user. The
agent may not answer these questions on the user's behalf.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. Used for display/workspace resolution; the questions are computed from `briefText`. |
| `briefText` | string | no | `""` | Original request text, used only to infer recommended options. It is not recorded automatically. |

**Encoding is not the render bottleneck.** Capture runs at roughly 10–14 fps for 1080p on a
reference Apple M3 Max while libx264 encodes 1080p at 200+ fps (4K ~72 fps), so encoding overlaps
capture with a large margin. Do not change the x264 preset for speed: it measured under a 1%
wall-clock difference and a faster preset tends to grow the file at the same CRF. Benchmark
manually only on unusually slow CPUs or resolutions far above 4K.

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true`. |
| `project` | The project argument, echoed. |
| `questionCount` | Length of `questions`. The conditional `captions` question is always listed (with its `when` clause) and counts; frames-only delivery omits `bgm`. |
| `questions` | Question objects: `{ id, header, question, options: [{ value, label, description }] }`; `captions` also has `when: { id: "narration", not: "none" }`. |
| `next` | The next step: hand the questions to the user, then call `motion_brief_approve`. |
| `workspace` | Resolved session workspace, or `null`. |

The possible question ids are `audience`, `style`, `narration`, `captions`, `bgm`, `duration`,
`aspect`, `fps`:

- `captions` is conditional: it is only relevant when narration is wanted.
- `bgm` (background music) is omitted when the request is inferred as frames-only delivery; that
  makes the frames-only flow seven questions instead of eight.
- One option per question is marked `（推荐）` (recommended) based on the request text; the
  recommendation is never an answer by itself.

**Errors**

Schema-level only; the tool does not read project files, so a missing project directory does not
fail here.

---

## `motion_brief_approve`

Requirement gate step 2: records the user-confirmed answers as the `requirements` stage in
`APPROVALS.json`. Until this stage is approved and complete, `motion_html_frames` and
`motion_html_render` refuse to run.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. The directory is created if necessary so the ledger can be written. |
| `answers` | object | yes | — | Answers keyed by question id. Extra fields are allowed; the tool normalises labels/values. `answers.style` may be a Lemo id, `custom`, `auto`, or a free style description; a custom style additionally needs `answers.styleText`. |
| `confirmation` | string | yes | — | The id of the `ask_user_question` call that collected the answers. Required for a `requirements` approval. |
| `briefText` | string | no | `""` | Original request text, used to rebuild the conditional question set. |
| `note` | string | no | `"需求题已确认"` | Note stored on the stage. |

**Returns** — success:

| Field | Meaning |
|---|---|
| `ok` | `true`. |
| `project` | Project directory name. |
| `approvalsPath` | Absolute path of `APPROVALS.json`. |
| `mode` | Derived gate mode: `light`, `standard`, or `full`. |
| `brief` | The normalised requirements record (duration/aspect/fps/delivery/style/styleText/audience/narration/captions/bgm/…). |
| `stages` | Stage table of the ledger. |
| `next` | Follow-up instruction (approve remaining stages, then render). |

**Returns** — missing answers:

```json
{
  "ok": false,
  "code": "approval.required",
  "message": "还有题没答完：缺 bgm",
  "missing": ["bgm"],
  "hint": "bgm 是新增题：none=不要背景音 / file=用 <project>/bgm/ 里的文件 / auto=自动从 CC0 曲库挑（离线用合成垫）",
  "questions": [ ]
}
```

This is a normal result; ask the user the missing questions and call the tool again.

**Mode derivation** (`gateModeOf`): duration > 60 s → `full`; narrated delivery or duration >
15 s → `standard`; otherwise `light`. An existing ledger keeps its mode.

**Errors**

- `approval.invalid` — invalid mode/stage/status, incomplete requirements record (for example a
  custom style without `styleText`, or `delivery: narrated` with `narration: none`).
- `project.missing` — the project argument cannot be resolved.
- Other contract errors carry their usual codes.

---

## `motion_approvals`

Staged approval ledger management: init / set / check / show. `motion_brief_approve` records the
`requirements` stage; this tool advances or reads the rest.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. |
| `action` | string enum | yes | — | `init`, `set`, `check`, or `show`. |
| `mode` | string enum | no | `standard` | `init` mode: `light`, `standard`, or `full`. Ignored by other actions. |
| `stage` | string | required for `set` | — | Stage to update. Valid values depend on the mode: `requirements`, `script`, `script_storyboard`, `storyboard`, `animatic`, `look`, `delivery`, `start`. |
| `status` | string enum | required for `set` | — | `pending`, `approved`, or `rejected`. |
| `confirmation` | string | required for `requirements`/`start` approval | — | `ask_user_question` id. |
| `note` | string | no | previous note | Free-form note stored on the stage. |

**Returns**

`init`:

| Field | Meaning |
|---|---|
| `ok` | `true`. |
| `project`, `mode`, `approvalsPath` | Project name, mode, ledger path. |
| `stages` | `{ stage: { label, status, at, by, confirmation, note } }`. |

`set`:

| Field | Meaning |
|---|---|
| `ok` | `true`. |
| `project`, `mode`, `stage`, `status`, `stages` | Result of the update; downstream stages reset to `pending` when requirements are re-approved. |

`check` / `show` (identical read-only report):

| Field | Meaning |
|---|---|
| `ok` | `true` only when the ledger status is `approved`. |
| `project` | Project name. |
| `status` | `missing`, `invalid`, `mismatch`, `tampered`, `pending`, or `approved`. |
| `missing` | Labels of stages that are not approved (or ledger problems). |
| `path` | Ledger path, or `null`. |
| `mode` | Ledger mode, or `null`. |
| `brief` | Approved requirements record, or `null`. |
| `stages` | Stage table, or `null`. |

**Errors**

- `approval.missing` — there is no `APPROVALS.json`; initialise the gate first.
- `approval.invalid` — bad mode/stage/status, missing `stage`/`status` for `set`, or an existing
  ledger on `init`.
- `approval.pending` — an earlier stage is not approved yet; approvals cannot skip stages.
- `approval.confirmation` — `requirements` or `start` was approved without a confirmation token.
- `project.missing` — the project argument cannot be resolved.

**Notes**

- `check` and `show` are the same operation in the implementation.
- `motion_brief_approve` initialises the ledger automatically when none exists, using the derived
  mode; use `init` only when you want to choose the mode explicitly.
- Refusals and approvals are appended to `<project>/.dsh-motion/approvals.jsonl`.

---

## `motion_html_frames`

Requirement-gate step for previews: captures PNG frames from the agent-authored scene project and
returns the static audit. It is the only tool that writes PNGs, and it is meant for visual
iteration: look at the frames, fix the scenes, capture again.

Previews run in a headless browser with runtime network enforcement: scene pages may load only that
project's exact render-server origin and local schemes; other loopback hosts/ports and external
requests are blocked, non-HTTP network APIs (WebSocket, EventSource, workers, Service Worker, WebRTC,
WebTransport, `sendBeacon`) are disabled before page scripts run, and external DNS resolution fails.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. The `requirements` stage must be approved. |
| `times` | string[] | no | one midpoint frame per scene | Capture times. Accepted forms: `"2.5"` (global seconds, resolved to its scene), `"title:1.5"` (scene-local seconds), `"end"` / `"title:end"` (last renderable frame of the film/scene). Times are clamped to the film/scene range; duplicates are ignored. |
| `out` | string | no | `<project>/out/frames` | Frame output directory. A relative path resolves from the project directory. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true`. |
| `project`, `dir` | Project name and absolute directory. |
| `frames` | Absolute PNG paths, one per captured frame. |
| `captures` | `[{ path, scene, source, t, globalTime }]` — which scene and time produced each file. |
| `width`, `height`, `fps` | Capture size and project frame rate. |
| `audit` | Static audit result: `{ ok, dir, scenes: [{ id, source, file, issues }], issues, errorCount, warningCount }`. |
| `issues` | Flat audit issues (same entries as `audit.issues`), each with `scene`/`source` when applicable. Issue codes include `scene.contract` (prohibited APIs / missing `render`/`__ready`), `scene.script.missing` (error: a local `<script src>` target does not exist), `scene.stylesheet.missing` (warning), and `scene.css-animation` (warning: CSS `transition`/`animation` breaks determinism). |
| `warnings` | Project validation warnings (for example start/duration fallbacks). |
| `elapsedMs` | Wall time. |

**Errors**

- `approval.missing` / `approval.pending` — no ledger, requirements not approved, or an incomplete
  requirements record. There is no bypass for temporary exploration.
- `brief.invalid` / `plan.invalid` / `scene.missing` / `scene.contract` — project validation or
  scene-source failure.
- `render.failed` — invalid/empty `times`, Chrome missing, or frame capture failure.
- `project.missing` / `project.io` — the project or a scene file cannot be read.

**Notes**

- Error-level audit issues do **not** block this tool; they are returned in `issues` so the agent
  can fix the scene before rendering. `motion_html_render` does block them. The static audit is a
  contract check, not a sandbox; the browser-level network enforcement is the isolation layer.
- Scene pages are captured in a headless browser, so `window.__ready` / `window.render(t)` must be
  valid even for previews.

---

## `motion_html_render`

Renders the whole project to one MP4 through headless Chrome and FFmpeg: Chrome screenshots are
JPEG-encoded in memory and piped into `ffmpeg image2pipe` (H.264 / `yuv420p` / `faststart`). There
are no per-frame PNGs, no per-scene clips, and no concat step. A static audit runs first; any
error-level scene issue rejects the render before encoding. During rendering the browser session
also enforces scene-network isolation (only that project's exact render-server origin and local
schemes; non-HTTP network APIs are disabled and external DNS resolution fails).

Headless Chrome is launched with `--no-sandbox` for portability; that disables Chrome's OS-level
sandbox and is documented in [SECURITY.md](../../SECURITY.md). Do not render scene code you do not
trust.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. Every stage of the ledger mode must be approved. |
| `out` | string | no | `<project>/out/final.mp4` | Output: an `.mp4` file path, or a directory (the file becomes `<dir>/final.mp4`). A relative path resolves from the project directory. |
| `frames` | integer ≥ 1 | no | all frames | Render only the first N frames as a debug sample. |
| `width` | integer ≥ 2 | no | from the project aspect | Override width; must be even. |
| `height` | integer ≥ 2 | no | from the project aspect | Override height; must be even. |
| `fps` | integer 1–120 | no | `plan.fps` | Override frame rate. |
| `crf` | integer 0–51 | no | `18` | H.264 CRF. Trades size for fidelity, not speed: keep `18` for delivery; `20–22` for drafts/uploads (about 25–43% smaller). |
| `quality` | integer 70–100 | no | `94` | JPEG screenshot quality feeding the encoder. Use 90–94 for delivery; 80–85 for drafts/short samples (about 8–14% faster; the extra JPEG noise can slightly grow the H.264 stream at the same CRF). |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true`. |
| `project`, `dir` | Project name and absolute directory. |
| `mp4`, `outDir` | Absolute video path and output directory. |
| `mode` | `"generated"` for the direct-render mode. |
| `frames` | Frames actually rendered (for a sample, fewer than planned). |
| `plannedFrames` | Total frames planned by the timeline (the full film, before any `frames` sample limit). |
| `totalFrames` | Total frames of the validated plan. |
| `fps`, `width`, `height`, `duration` | Effective encoding parameters and video duration. |
| `probe` | ffprobe facts (duration, frame count, fps/CFR, codec, pixel format, audio, …). |
| `clips` | Empty in direct-render mode (kept for compatibility). |
| `audit` | Static scene audit result. |
| `issues` | Audit issues. |
| `warnings` | Project warnings plus filtered non-actionable encoder notes. |
| `chrome` | Chrome executable used. |
| `elapsedMs` | Wall time. |

**Errors**

- `approval.missing` / `approval.pending` — no ledger, or any stage of the mode is not approved.
- `scene.contract` — the static audit found error-level scene issues; the render aborts and the
  result lists the scenes/problems. The audit issue list uses codes such as `scene.contract` and
  `scene.script.missing` (a missing local script file).
- `brief.invalid` / `plan.invalid` / `scene.missing` — project validation failure.
- `render.failed` — Chrome missing, odd width/height (`yuv420p` needs even dimensions), fps > 120,
  CRF out of range, an invalid `frames` value, or encoder failure. A failed render deletes the
  partial MP4.
- `project.missing` / `project.io` — project access failure.

**Notes**

- A sample render (`frames: N`) still produces an MP4, but `motion_review` needs
  `allowPartial: true` for it; a delivery review must use a full render.
- The default output is always a single MP4. Rendering is single-process; 4K and long films take
  proportionally longer.

---

## `motion_review`

Delivery review of an already-rendered film. It probes the MP4, scans for blank frames, checks the
first frame, validates the project/scene contract, checks whether an expected audio track is
present, and writes `<project>/REVIEW.md` plus `<project>/review.json`. It never edits a scene and
never assigns an aesthetic score.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `project` | string | yes | — | Project name, relative path, or absolute path. |
| `video` | string | no | `<project>/out/final.mp4` | Film to review. A relative path resolves from the project directory. |
| `allowPartial` | boolean | no | `false` | Allow a short sample render: the film may have fewer frames than the plan instead of failing. Use only for sample iteration; delivery review must not pass it. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true` unless the verdict is `FAIL`. |
| `project`, `dir`, `video` | Project name, absolute directory, reviewed video. |
| `verdict` | `PASS`, `WARN`, or `FAIL`. |
| `partial` | `true` when the film has fewer frames than the plan. |
| `reviewPath`, `reviewJsonPath` | Absolute paths of the written `REVIEW.md` and `review.json`. |
| `checks` | `[{ id, ok, severity?, message, detail? }]`: `project.contract`, `project.warnings` (when present), `scene.audit`, `video.cfr`, `video.frames`, `video.duration`, `video.resolution`, `video.codec`, `video.audio`, `blank.frames`, `blank.first`. |
| `issues` | Failing checks, plus every audit issue tagged `origin: "audit"`; each entry has a severity. |
| `probe` | ffprobe facts for the film. |
| `blank` | `{ sampleFps, sampledFrames, blankCount, blankTimes, firstFrameBlank, blankRatio }`. |
| `elapsedMs` | Wall time. |

**Verdict rules:** any error-severity issue → `FAIL`; otherwise any warning or a partial film →
`WARN`; otherwise `PASS`.

**Errors**

- `review.failed` — the video does not exist or probing/blank-frame detection failed.
- `brief.invalid` / `plan.invalid` / `scene.missing` / `scene.contract` — project validation
  failure (review validates the project before probing the film).
- `project.missing` / `project.io` — project access failure.

**Notes**

- Audio expectation: review reads the approved requirements brief (falling back to `brief.json`).
  If `delivery` is `narrated` or `bgm` is not `none`, a silent MP4 is an error, not a warning.
- `REVIEW.md` contains the specification table, blank-frame report, checks, timeline, and a
  P0/P1/P2 issue list; `review.json` is the machine-readable report.
- Reviewing the silent picture of a project that promised audio produces `FAIL` — mix first, then
  review the narrated MP4.

---

## `motion_probe`

Audits an existing MP4: container facts (duration, frame count, CFR/VFR, resolution, codec, pixel
format, audio track) plus a whole-film blank-frame sample via FFmpeg `signalstats`. It does not
require a project and does not write files.

**Parameters**

| Name | Type | Required | Default | Description |
|---|---|---|---|---|
| `video` | string | yes | — | MP4 path. Pass an absolute path: a relative path resolves against the plugin process's current working directory, not the project. |
| `sampleFps` | integer 1–12 | no | `4` | Frame-sampling rate for blank-frame detection. |

**Returns**

| Field | Meaning |
|---|---|
| `ok` | `true` unless a check produced an error. |
| `video` | Absolute video path. |
| `probe` | `{ ok, file, duration, fps, avgFps, frames, cfr, vfr, width, height, codec, pixFmt, bitrate, frameSource, fpsSource, audio }`. `audio` is `{ present, codec, sampleRate, channels, duration, drift }`. |
| `blank` | `{ sampleFps, sampledFrames, blankCount, blankTimes, blankFrames, firstFrameBlank, blankRatio, thresholds }`. |
| `issues` | Non-CFR, blank first frame, and blank-frame samples, each as `{ code: "review.failed", severity: "error", message }`. |
| `elapsedMs` | Wall time. |

**Errors**

- `review.failed` — the video does not exist, has no video stream, or probe/blank detection failed.

**Notes**

- Use it for objective self-checks of an existing film; `motion_review` is the delivery-level tool
  that also validates the project and writes the report.
- Blank detection samples at `sampleFps` and flags near-uniform frames (flat luma), including
  paper-light and near-black frames.
- `probe.audio.drift` reports the audio duration minus the video duration in seconds.

---

## Backing Node scripts (debugging only)

The supported interface is the `motion_*` tools. The Node scripts they invoke are useful for
debugging and automation:

| Script | Purpose |
|---|---|
| `scripts/narrate.mjs` | `motion_narrate` implementation; accepts extra flags such as `--proxy`, `--pitch`, `--volume`, `--gap`. |
| `scripts/music.mjs` | Auto-music picker (`pick` / `discover` / `show`) with Openverse CC0 search and snapshot. |
| `scripts/bed.mjs` | Deterministic synth-pad generator (`--preset calm` or `--preset cute`). |
| `scripts/sfx.mjs` | Sound-effect cue-layer renderer. |
| `scripts/mix.mjs` | Mixing and muxing; extra flags include `--no-network`, `--duck`, `--music-db`, `--report-gaps`. |
| `scripts/brief-questions.mjs` | Requirement-question CLI for the same question set. |
| `scripts/approvals.mjs` | Command-line equivalent of the staged approval gate. |

See the root [README.md](../../README.md) for CLI examples and [PLATFORM.md](PLATFORM.md) for
environment setup.
