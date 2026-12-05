# sky-blue — 为什么天空是蓝的

A 15-second science explainer about Rayleigh scattering: a white beam enters the atmosphere,
short wavelengths are scattered by air molecules, and that is why the sky looks blue. The
on-screen copy is Chinese (the brief asks for a Chinese `science-explainer` for a high-school
audience).

This is a **complete, runnable example project, not a template**. The three scenes were written
for this subject. Read them to see the scene contract and a real timeline, then write new scenes
for your own brief — there is no copyable scene skeleton here by design.

## What it shows

One idea told in three acts. The palette and typography are set by `storyboard.json`: a dusk
observatory board (full-bleed sky, low sun, hairline rules, mono labels) with a `lemo/blueprint`
style reference — the reference is a style metadata card only (the style documents stay under
Lemo's own license; see [NOTICE.md](../../NOTICE.md)), every line of scene code is bespoke.

| Scene | Time | Role | What happens |
|---|---|---|---|
| `title` | 0–4 s | `title` | Dusk sky and a sun just above the horizon; the visible-spectrum ruler (400–700 nm) enters from the left, the two-line title lands, 450 nm blue and 650 nm warm markers pulse. |
| `scatter` | 4–10 s | `point` | A light-path diagram: the sun's white beam crosses 13 air molecules; blue rays grow outward from each molecule, red keeps going; the `I ∝ 1/λ⁴` formula and the ≈4.4× 450/650 nm readout land. |
| `close` | 10–15 s | `close` | The sun sinks, warm color floods the horizon, and the closing lines answer the question. |

## Spec

| Field | Value |
|---|---|
| Duration | 15 s / 450 frames (title 120, scatter 180, close 150) |
| FPS | 30 |
| Stage | 1920×1080 (16:9) |
| Audio | none — the picture is silent; narration/music is an optional second pass |
| Approval ledger | none — see [Using the agent tools](#using-the-agent-tools) |

## Files

```text
examples/sky-blue/
  brief.json                 # the request: subject, audience, tone, style refs, must-includes
  plan.json                  # validated timeline (3 scenes, contiguous starts)
  scenes.json                # scene sources + start/duration
  storyboard.json            # authoring notes: palette, type, per-scene visual and motion
  scenes/title/index.html    # self-contained scene pages
  scenes/scatter/index.html
  scenes/close/index.html
  demo.gif                   # small committed preview of the rendered result
  README.md
```

Every scene is one standalone HTML page with inline CSS and inline JavaScript. Nothing is
loaded from disk or the network — system font stacks only — and each page exposes
`window.render(t)` (scene-local seconds) and sets `window.__ready = true`. `render(t)` is a pure
function of `t`: no `Date.now`, no `Math.random`, no CSS transitions or keyframes.

## Preview

Run from the repository root. PNG frames go to `/tmp`:

```bash
node --input-type=module -e "import { renderFrames } from './lib/html/render.js'; const r = await renderFrames('examples/sky-blue', { times: ['title:0', 'title:2.5', 'scatter:2', 'close:2'], out: '/tmp/sky-blue-frames' }); console.log(JSON.stringify({ frames: r.frames, auditErrors: r.audit.errorCount }))"
```

`times` accepts global seconds (`"2.5"`), scene-local seconds (`"title:2.5"`), and `"end"`.
The audit (`window.render`/`__ready`, prohibited APIs, remote assets) runs on every preview.

## Render

Render the full 15 s MP4 (450 frames, H.264/yuv420p, silent):

```bash
node --input-type=module -e "import { renderProject } from './lib/html/render.js'; const r = await renderProject('examples/sky-blue', { out: '/tmp/sky-blue.mp4' }); console.log(JSON.stringify({ mp4: r.mp4, frames: r.frames, fps: r.fps, size: r.width + 'x' + r.height, duration: r.duration, chrome: r.chrome }))"
```

Useful options: `frames: 48` for a fast sample of the first 48 frames, `quality: 85` for a faster
draft (render the delivered copy at 90+), `crf: 20` for a smaller file (CRF trades size for fidelity,
not speed), and `out: 'out/final.mp4'` (relative to the project) to write the default
`examples/sky-blue/out/` directory (gitignored) instead of `/tmp`.

## Validate

Checks the project contract and the static scene audit without opening Chrome:

```bash
node --input-type=module -e "import { validateProject } from './lib/html/project.js'; import { auditProject } from './lib/html/audit.js'; const p = validateProject('examples/sky-blue'); const a = auditProject('examples/sky-blue'); console.log(JSON.stringify({ ok: p.ok, duration: p.duration, totalFrames: p.totalFrames, scenes: p.scenes.map((s) => s.id), warnings: p.warnings, auditErrors: a.errorCount, auditWarnings: a.warningCount }))"
```

Expected result:

```json
{"ok":true,"duration":15,"totalFrames":450,"scenes":["title","scatter","close"],"warnings":[],"auditErrors":0,"auditWarnings":0}
```

## Using the agent tools

`motion_html_frames` / `motion_html_render` go through the requirement gate and reject a project
without an approved `APPROVALS.json` (`approval.missing`). This example ships no approval ledger
on purpose: approvals record a real request, and a committed ledger would be fake data.

To use the tools, copy the project into a session workspace as a new project and run the gate
once:

```bash
mkdir -p dsh-motion-projects && cp -R examples/sky-blue dsh-motion-projects/sky-blue
```

Then call `motion_brief_questions` and `motion_brief_approve` (needs the confirmation id of an
`ask_user_question`), approve the stages for the project mode — 15 s and silent means `light`
(`requirements → script_storyboard → look → start`) — and finally call `motion_html_frames` /
`motion_html_render` with `project: "dsh-motion-projects/sky-blue"`. For the checked-in example,
the direct `node` imports above are the simpler path: they call the same
`lib/html/render.js` functions the tools call, without the gate.

## Demo asset

`demo.gif` is the committed preview of this project, made by downscaling a real render:

| Property | Value |
|---|---|
| Size | 2,391,341 bytes (2.3 MB — under the 5 MB budget) |
| Dimensions | 640×360 |
| Frame rate / frames | 12 fps / 180 frames |
| Duration / loop | 15.0 s, infinite loop |
| Content | all three scenes (title 0–4 s, scatter 4–10 s, close 10–15 s) |

![sky-blue demo](demo.gif)

The source render is 1920×1080, 30 fps, 450 frames (2.84 MB as H.264 CRF 18); only the GIF is
committed. Reproduce it from a fresh render:

```bash
node --input-type=module -e "import { renderProject } from './lib/html/render.js'; const r = await renderProject('examples/sky-blue', { out: '/tmp/sky-blue.mp4' }); console.log(r.mp4)"
ffmpeg -y -i /tmp/sky-blue.mp4 -vf "fps=12,scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3" examples/sky-blue/demo.gif
```

## Not a template; `test/fixtures` is separate

Do not scaffold new projects by copying these scene files: the point of `dsh-motion` is that the
agent writes scenes for the brief at hand. If you need the project contract, `README.md` at the
repository root, [ARCHITECTURE.md](../../ARCHITECTURE.md), and
[docs/en/SCHEMA.md](../../docs/en/SCHEMA.md) are the reference, and `motion-director` is the
authoring workflow.

The copy under [`test/fixtures/acceptance/sky-blue/`](../../test/fixtures/acceptance/sky-blue/) is
the automated test fixture (`test/plugin-html.test.mjs`). It is test data — leave it alone when
editing this example, and keep the two in sync by hand if the contract changes.
