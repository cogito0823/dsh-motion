# Migration guide · legacy projects to the v4 HTML/Canvas pipeline

This page is for projects and workflows created **before the v4 freeform rewrite** — pre-0.12
projects, and in particular 0.10.x-and-earlier projects built on the old
Manim/manimgx Python pipeline, style routes, and scaffold templates. It explains what was removed,
how the current contract differs, and how to rewrite a project so the current tools accept it.

There is **no migration tool, importer, compatibility mode, or legacy fallback**. The plugin does
not read legacy project files, and a legacy project is rejected by normal validation rather than
silently upgraded. Migration means rewriting the project into the current contract (and
re-authoring the visuals as HTML/Canvas, because the rendering engine changed).

For the current project contract see [SCHEMA.md](SCHEMA.md); for the tools see
[TOOLS.md](TOOLS.md).

## Version boundaries

The pipeline was replaced across two releases, then the audio gate changed in a third series:

| Version | Change |
|---|---|
| `0.10.x` and earlier | Legacy pipeline: Manim/manimgx `scene.py`, `timeline.json`/`timeline.py`, `assemble.py`, `motion.project.json`, a bundled style library with a style router, and `templates/project/` scaffolding. Tools: `motion_frames`, `motion_doctor`, `motion_setup`, `motion_render`, `motion_probe`, `formula_check`. |
| `0.11.0` | **Breaking rewrite.** The v4 HTML/Canvas direct-render pipeline replaced the Python/Manim/manimgx pipeline: `lib/html/*`, Chrome + FFmpeg JPEG→image2pipe rendering, `brief.json`/`plan.json`/`scenes.json` projects, and the v4 tool set (later trimmed in 0.12.0). The legacy `lib/` modules, scaffold/route scripts, templates, bundled styles, showcase, and old skills were removed. |
| `0.12.0` | Freeform cleanup: removed the last v4 scaffold tool (`motion_project_init`), removed the fixed scene `role` enum (`title` / `point` / `proof` / `statement` / `close`) in favour of free-form roles, added the custom-style answer (`style` + `styleText`), and moved examples to regression fixtures. |
| `0.13.0` | Requirement gate expanded to up to eight conditional questions: the background-music question (`none` / `file` / `auto`) was added, narration/captions questions replaced the old `delivery` question, cue-based sound effects and automatic CC0 music selection were added. |
| `0.13.1` | Background-music time fields clarified: `bgm.seek` is the in-track start point, `bgm.delay` is the timeline delay, `bgm.duration` limits the take. The old `bgm.start` is a synonym of `seek` (and is **not** a timeline delay). |
| `0.13.2` | `audio.bgm` is always read; the `cues` option only controls whether the sound-effect layer is rendered. |
| `0.13.3` | `motion_review` fails when the approved requirements promised narration/music but the film has no audio track. |

If your project was created for `0.10.x` or earlier, treat it as legacy and rewrite it. A
`0.11.x`/`0.12.x` project uses the current file layout and mostly needs the current requirement
gate and the 0.13 audio fields; the role enum and the removed scaffold tool are the only layout
differences.

## At a glance: before and after

| | Legacy (≤ 0.10.x) | Current |
|---|---|---|
| Authoring | Python scene classes (`scene.py`) on Manim/manimgx | One self-contained HTML/Canvas page per scene |
| Project identity | `motion.project.json` | `brief.json` (`id` = project slug = directory name) |
| Timeline | `timeline.json` cues (`at` / `hold` / `lineId`) + `timeline.py` | `plan.json` (`start` / `duration`) + `scenes.json` (`source`) |
| Visual direction | `DESIGN.md` (front-matter style, colours, type) | optional `storyboard.json` authoring notes; validated fields live in `brief.json` |
| Style selection | Bundled style library + explicit style router (`scripts/route-style.mjs`, `styles/registry.json`) | `motion_library` searches the read-only Lemo index; the style is a requirement-gate answer (Lemo slug / `custom` / `auto`) |
| Preview | `motion_frames` rendering PNGs from a scene file | `motion_html_frames` capturing PNGs from the project |
| Delivery | `motion_render` (raw) + `assemble.py`/HyperFrames post (CFR, captions) | `motion_html_render` direct JPEG→FFmpeg H.264 MP4 |
| Runtime dependencies | Python venv with manimgx/sympy, optional Manim, optional HyperFrames, FFmpeg, Chrome | Node ≥ 22, Chrome/Chromium, FFmpeg/FFprobe; Python only for audio/edge-tts |
| Requirement gate | Fixed seven questions; a missing `APPROVALS.json` did not block preview frames | Conditional up-to-eight questions; frames and render are both hard-gated, no bypass |
| Audio | Separate narration/mix scripts; no background-music gate answer | Gated narration/BGM answers; cue-based SFX; `audio` section in `scenes.json`; auto CC0 music or synth pad |

## What was removed

Removed in `0.11.0` (the v4 rewrite):

| Removed | Replacement |
|---|---|
| `motion_frames`, `motion_render`, `motion_setup` tools | `motion_html_frames`, `motion_html_render` (no setup tool; the picture pipeline needs no Python/venv) |
| `formula_check` tool | No replacement; verify identities by hand before drawing them |
| `lib/*.js` legacy modules (`ops`, `project`, `approvals`, `timeline`, `setup`, `doctor`, `env`, `preflight`, `cache`, `metrics`, `fresh`), `lib/probe_env.py` | `lib/html/*` (current implementation) |
| `motion.project.json` project manifest | `brief.json` |
| `scene.py`, `timeline.json`, `timeline.py`, `assemble.py` | `scenes/<id>/index.html`, `plan.json`, `scenes.json` |
| `templates/project/` scaffold templates | No template library; write the project files directly |
| `styles/` bundled style library, `styles/registry.json`, `scripts/route-style.mjs` (style "route") | `motion_library` + the style requirement question; Lemo index is read-only reference |
| `scripts/scaffold.mjs`, `scripts/dev.mjs`, `scripts/build-style-index.mjs`, `scripts/check-meta.mjs`, `scripts/run-report.mjs`, `scripts/timeline-check.mjs`, `scripts/projects.mjs` | Current tools and `scripts/` CLIs listed in [TOOLS.md](TOOLS.md#backing-node-scripts-debugging-only) |
| Manim/manimgx/sympy venv, `MOTION_PROJECTS_HOME`, project-set `registry.json`, metrics `.dsh-motion/metrics.jsonl`, HyperFrames post/build integration | Removed. Projects live under `<session working directory>/dsh-motion-projects/`; Chrome + FFmpeg are the render path |
| Skills `animation-router`, `design-spec`, `qa-rubric` | Skills `motion-director`, `motion-review`, `motion-style` |
| Bundled `showcase/` projects and demo videos | No demos are shipped: no Lemo demo assets and no Lemo-derived showcase clips are tracked (the old `v2/showcase/*.mp4` files were removed in 0.14.0). The regression fixtures under `test/fixtures/acceptance/` are not templates |

Removed in `0.12.0`:

| Removed | Replacement |
|---|---|
| `motion_project_init` tool and `lib/html/scaffold.js` | Create `brief.json` / `plan.json` / `scenes.json` / `scenes/<id>/index.html` yourself |
| Fixed `role` enum (`title` / `point` / `proof` / `statement` / `close`) | `role` is any optional free-form string |

## Mapping legacy artifacts to the current contract

| Legacy artifact | Current file | Mapping notes |
|---|---|---|
| `motion.project.json` | `brief.json` | Copy `id` (the convention is `brief.id` = project slug = directory name; the approval ledger validates the directory name), `name` → `subject`; add `contentType`, `audience`, `language`, `duration`, `fps`, `aspect` required by the current schema. `createdAt` / `kind` / `primaryScene` have no current equivalent. |
| `timeline.json` (`cues[].at` / `hold`) | `plan.json` + `scenes.json` | Each cue becomes one scene: `id` ← cue id, `start` ← `at`, `duration` ← `hold`. Fix gaps/overlaps so starts are contiguous and `sum(duration)` matches `plan.duration` within one frame. |
| `timeline.py` (`TimedScene.cue()`) | — | The cue timing moves into `plan.json`; there is no runtime latency checker. |
| `scene.py` | `scenes/<id>/index.html` | Re-author the drawing code as HTML/Canvas that draws a pure function of scene-local `t`. Split the legacy `construct()` timeline by cue into scenes. |
| `DESIGN.md` | `brief.json` + optional `storyboard.json` | Design tokens have no validated home; record them in `storyboard.json` (`design`) if they help consistency. |
| `narration.json` | `narration.json` | Mostly reusable: `lines[]` with `id` / `text` / `start`, plus `provider`, `voice`, `rate`, `duration`. Re-run `motion_narrate`; do not reuse legacy line audio or timing files. |
| `APPROVALS.json` | `APPROVALS.json` | Do not copy the ledger. Re-run the current requirement gate (see below). |
| Loose sound-design notes | `scenes.json` `audio` | Sound design becomes its own layer: BGM fields plus scene-anchored `cues` with optional BPM quantization. |
| `scene.py` style imports (`styles/…/theme.py`) | `brief.json.styleRefs` + scene code | The style library is gone; pick a Lemo reference through `motion_library` and translate its style grammar into your own HTML/Canvas code. |

## Rewriting a legacy project step by step

1. **Create the new project directory**: `<session working directory>/dsh-motion-projects/<slug>/`.
   Use a lowercase kebab-case `slug`; the convention is `brief.id` = directory name.
2. **Write `brief.json`** from the legacy request and manifest: `schema: 1`, `id` = slug, `subject`,
   `contentType`, `audience`, `language`, `duration`, `fps`, `aspect` (plus `width`/`height` for a
   custom size). Add `tone`, `mustInclude`, `styleRefs`, and `notes` where they are still useful.
   Full rules: [SCHEMA.md](SCHEMA.md#brief).
3. **Write `plan.json`** by converting the legacy cue table into contiguous scenes. Use integer
   frame counts where possible: define each scene in frames and divide by `fps` so the timeline
   stays frame-exact.
4. **Write `scenes.json`** with one `{ id, source, start, duration }` entry per plan scene; `source`
   is `scenes/<id>/index.html`, relative to the project root.
5. **Port each scene** to `scenes/<id>/index.html` (see the next section). The page must expose
   `window.render(t)` (scene-local seconds) and set `window.__ready = true` after the first frame.
6. **Re-run the requirement gate** (see [Requirement gate changes](#requirement-gate-changes)):
   `motion_brief_questions` → ask the user every applicable question → `motion_brief_approve` with
   the `confirmation` id → `motion_approvals` for the remaining stages. Do not copy an old
   `APPROVALS.json`; legacy ledgers are tied to the old `motion.project.json` identity and may be
   rejected as mismatched.
7. **Preview and render**: `motion_html_frames` → fix → `motion_html_render`.
8. **Add audio only if the gate promised it** (see [Audio and BGM changes](#audio-and-bgm-changes)):
   write `narration.json` → `motion_narrate`; add `audio` to `scenes.json` → `motion_audio_mix`.
9. **Review the deliverable**: `motion_review` on the full film (not a sample). Fix the scenes or
   the audio and repeat; only a `PASS` (or an accepted `WARN`) is deliverable.

## Porting a Manim/manimgx scene to HTML/Canvas

The two engines have different models. Manim/manimgx builds a stateful animation with
`play` / `wait` / `Transform`; the current renderer taps `render(t)` at each frame time and expects
the same output for the same `t`. There is no playback state to lean on.

- **Time is input, not state.** Express every visual as a function of scene-local `t`. Replace
  `play(…, run_time=d)` + `wait(…)` sequences with keyframe/easing math over explicit time windows.
- **Split by cue.** One legacy scene class with several cues becomes several scenes, one per cue;
  each scene's local timeline starts at 0.
- **Determinism is mandatory.** No `Date.now`, wall-clock dates, `Math.random`, network requests, or
  remote modules. For "random-looking" particles/textures, generate a static array once with a
  seeded PRNG at load, then index it by `t`.
- **No CSS-driven time.** No `transition`, `animation`, or `@keyframes`; compute all motion from
  `t`. Static `transform` / `filter` / `mask` are fine.
- **First frame and safe area.** At `t = 0` the core content must already be visible. Keep readable
  content at least ~5% away from the edges; no clipped or overlapping text.
- **Fonts and assets.** Use system font stacks (`PingFang SC`, `Noto Sans CJK SC`,
  `Source Han Sans`, `Helvetica Neue`, `Georgia`, `ui-monospace`); no web fonts. Images and
  textures live inside the project; draw the rest on canvas.
- **Prefer Canvas 2D / DOM.** The renderer launches headless Chrome with GPU disabled for
  determinism, so do not rely on WebGL.
- **Formulas.** `formula_check` no longer exists. Verify every identity by hand (or by independent
  evaluation) before drawing it; keep derivations in `storyboard.json`, not on screen.
- **Style references, not demo copies.** A Lemo style gives you colour/type/texture/composition and
  motion grammar. Do not copy demo content, text, or pixel layouts, and keep the Lemo attribution
  (CC BY-NC 4.0 style documents; code MIT) in `storyboard.json` when you reference a style.

## Requirement gate changes

The staged approval **modes and stages are unchanged** (`light` / `standard` / `full`, with
`requirements` … `start`), and `requirements` / `start` still require a `confirmation` token.
What changed:

- **Questions.** The legacy fixed set was audience → style → delivery → duration → aspect → fps →
  narration. The current set is audience → style → narration → (captions, only when narration is
  requested) → background music (unless the request is frames-only) → duration → aspect → fps.
  `delivery` is no longer asked directly: it is derived (`narrated` when narration is wanted,
  otherwise `silent`).
- **Background music is a gate answer (`0.13.0`).** `none` / `file` / `auto` (legacy `synth` is
  accepted as "synth pad only"). The answer commits the mix pass to produce a track: `file`
  requires `audio.bgm` in `scenes.json`, `auto` searches and falls back to the synth pad.
- **Preview frames are hard-gated.** In the legacy plugin a missing `APPROVALS.json` did not block
  `motion_frames` (only delivery was gated). Now `motion_html_frames` refuses without an approved,
  complete `requirements` stage, and `motion_html_render` requires every stage of the mode. There is
  no temporary-exploration bypass.
- **Ledger identity changed.** The legacy ledger belonged to the `motion.project.json` id. The
  current ledger validates `projectId` against the project directory name and records a
  requirements hash; re-run the gate rather than copying a legacy `APPROVALS.json`.
- **Custom style answer (`0.12.0`).** The style question can answer `custom` with a free-form
  `styleText`; a custom style needs the text, otherwise the gate reports `approval.required`.

## Audio and BGM changes

The picture is silent by design; audio is a separate pass. Legacy projects may have narration audio
and a mix, but the current contract differs:

- **Narration.** `motion_narrate` synthesises `narration.json` into `audio/<provider>/l<id>.mp3`,
  `timing.json`, and `captions.srt`. Legacy line audio/timing is not reused; re-run the tool. The
  default provider comes from `narration.json`, falling back to `edge`; macOS can use offline `say`.
- **Audio lives in `scenes.json`.** Use the object form `{ scenes: […], audio: {…} }`. The `audio`
  section defines BGM (`bpm`, `quantize`, `offset`, `bgm`) and sound-effect `cues` anchored to
  scenes. A plain array means no audio. Full fields: [SCHEMA.md](SCHEMA.md#audio-optional).
- **BGM time semantics (`0.13.1`).** `bgm.seek` is the in-track start point, `bgm.delay` is the
  timeline delay, `bgm.duration` limits the take. The old `bgm.start` field is still accepted as a
  synonym of `seek`; it is **not** a timeline delay, so do not reuse it to schedule an entrance.
- **`cues` option semantics (`0.13.2`).** `motion_audio_mix` always reads `audio.bgm`; setting
  `cues: false` only skips the sound-effect layer.
- **Mixing.** `motion_audio_mix` writes a -14 LUFS / -1 dBTP / 48 kHz / 24-bit master and muxes it
  into the picture as AAC, by default `out/final-narrated.mp4` when a rendered picture exists. Needs FFmpeg and Python with numpy.
- **Automatic music.** `bgm=auto` resolves `audio/bgm/selection.json` → user-level library →
  Openverse CC0 search/download → deterministic synth pad. No music is bundled; the plugin only
  ships the picker. The legacy `synth` value still works as "synth pad only".
- **Review checks audio.** Since `0.13.3`, a film without an audio track fails review when the
  approved requirements promised narration or music. Review the narrated MP4, not the silent
  picture. `motion_probe` reports the audio track and drift.

## Tool rename map

| Legacy | Current | Notes |
|---|---|---|
| `motion_frames` | `motion_html_frames` | Input changed from a scene file to a project; `times` syntax is similar (`"2.5"`, `"end"`, and `"scene:1.5"` / `"scene:end"`). |
| `motion_render` | `motion_html_render` | One direct-rendered MP4; no raw+assemble stage, no HyperFrames. |
| `motion_setup` | — | Removed. The picture pipeline needs no Python/venv; see [PLATFORM.md](PLATFORM.md). |
| `formula_check` | — | Not registered; verify formulas by hand. |
| `motion_project_init` (0.11–0.12) | — | Removed in `0.12.0`; create the files yourself. |
| `motion_probe` | `motion_probe` | Same purpose; parameters changed to `{ video, sampleFps? }`; returns `probe`/`blank`/`issues` instead of a contact sheet. |
| `motion_doctor` | `motion_doctor` | Same name; reports `ready`/`checks`/`warnings`/`hints`, and no longer depends on Python. |
| Style routing (`route-style.mjs` + `styles/registry.json`) | `motion_library` | Lemo style search only; never downloads or plays demos. |

## What is deliberately not provided

- **No migration command or converter.** Nothing reads `motion.project.json`, `scene.py`, or
  `timeline.json`.
- **No Manim/manimgx compatibility layer.** The Python pipeline and its dependencies are gone.
- **No route or template directory.** Every project's scenes are written for that project's
  request; there is no template gallery and no style route to run.
- **No demo playback.** Lemo demos are style references only; copying their content is not a valid
  deliverable.
- **No placeholder/fake deliverable path.** Missing Chrome or FFmpeg is a blocking error; do not
  substitute screenshots, placeholder videos, or hand-written `REVIEW.md` files.

## Post-migration checklist

- [ ] `brief.json`, `plan.json`, and `scenes.json` exist under
      `dsh-motion-projects/<slug>/`, and `brief.id` follows the slug convention (equal to the
      directory name).
- [ ] Scene starts are contiguous from 0; `sum(scene.duration)` matches the film duration within one
      frame; `fps`/`aspect` agree between brief and plan.
- [ ] Every scene source is relative, inside the project, ends in `.html`/`.htm`, and exists.
- [ ] Every scene exposes `window.render(t)` + `window.__ready`, is deterministic, and has a
      non-blank first frame.
- [ ] The requirement gate was re-run and every stage in the mode is approved.
- [ ] `motion_html_frames` was actually used to inspect frames.
- [ ] A full `motion_html_render` produced `out/final.mp4`; if audio was promised,
      `motion_narrate` + `motion_audio_mix` produced `out/final-narrated.mp4`.
- [ ] `motion_review` (full film, without `allowPartial`) wrote `REVIEW.md`/`review.json` with
      `PASS`, or a `WARN` whose P1 issues were fixed or explicitly accepted.
