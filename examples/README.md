# Examples

Runnable example projects for `dsh-motion`. Each directory is a complete project that the
renderer can validate and render: `brief.json` + `plan.json` + `scenes.json` (+ optional
`storyboard.json`) and one self-contained HTML page per scene under `scenes/<id>/index.html`.

These are **examples, not templates or a scaffold**. The scenes were authored for these specific
subjects; there is no copyable scene skeleton to fill in. They exist so you can read a real
project, see the contract a scene page must satisfy (`window.render(t)` + `window.__ready`), and
run the renderer without inventing a project from scratch.

| Example | Subject | Duration | FPS | Stage | Scenes | Demo |
|---|---|---|---|---|---|---|
| [`sky-blue/`](sky-blue/) | Why the sky is blue — Rayleigh scattering (the on-screen copy is Chinese) | 15 s / 450 frames | 30 | 1920×1080 (16:9) | 3 | [`demo.gif`](sky-blue/demo.gif) |

![sky-blue demo — 15 s, 640×360, 12 fps](sky-blue/demo.gif)

## Requirements

- Node.js >= 22 (the examples are validated and rendered with `node --input-type=module`)
- Chrome or Chromium (the renderer discovers it; set `MOTION_CHROME` to point at a specific binary)
- `ffmpeg` and `ffprobe` on `PATH`

No `npm install`, network, or Python is needed to validate, preview, or render an example: the
renderer is plain Node, and the scenes are self-contained HTML (no external assets, system font
stacks). A fresh development checkout does use `npm ci` for the repository's dev-only lint and
type-check tooling, but that is not needed to run the examples.

## Preview and render

Run these commands from the repository root. Render artifacts go to `/tmp` so the checkout stays
clean.

Preview PNG frames — `times` accepts global seconds (`"2.5"`), scene-local seconds
(`"title:2.5"`), and `"end"`:

```bash
node --input-type=module -e "import { renderFrames } from './lib/html/render.js'; const r = await renderFrames('examples/sky-blue', { times: ['title:0', 'title:2.5', 'scatter:2', 'close:2'], out: '/tmp/sky-blue-frames' }); console.log(JSON.stringify({ frames: r.frames, auditErrors: r.audit.errorCount }))"
```

Render the full MP4:

```bash
node --input-type=module -e "import { renderProject } from './lib/html/render.js'; const r = await renderProject('examples/sky-blue', { out: '/tmp/sky-blue.mp4' }); console.log(JSON.stringify({ mp4: r.mp4, frames: r.frames, fps: r.fps, size: r.width + 'x' + r.height, duration: r.duration }))"
```

Validate without opening Chrome:

```bash
node --input-type=module -e "import { validateProject } from './lib/html/project.js'; import { auditProject } from './lib/html/audit.js'; const p = validateProject('examples/sky-blue'); const a = auditProject('examples/sky-blue'); console.log(JSON.stringify({ ok: p.ok, duration: p.duration, totalFrames: p.totalFrames, warnings: p.warnings, auditErrors: a.errorCount, auditWarnings: a.warningCount }))"
```

### Using the agent tools instead

The `motion_html_frames` and `motion_html_render` tools enforce the requirement gate, so they
reject a project that has no `APPROVALS.json` (`approval.missing`). The checked-in examples
deliberately ship **no** approval ledger: approvals are a per-request record produced by the
gate, not example data, and a committed fake ledger would defeat the gate.

To preview/render an example through the tools, copy it into a session workspace as a new
project and run the gate once (the normal agent flow):

```bash
mkdir -p dsh-motion-projects && cp -R examples/sky-blue dsh-motion-projects/sky-blue
```

Then use `motion_brief_questions` / `motion_brief_approve` with a confirmation token from
`ask_user_question`, approve the remaining stages for the project's mode with
`motion_approvals` (`light` for this 15 s silent piece), and call `motion_html_frames` /
`motion_html_render` on `dsh-motion-projects/sky-blue`.

Directly importing `renderFrames` / `renderProject` from `lib/html/render.js` (as above) bypasses
the gate because it does not go through the tool layer — use that path for the checked-in
examples.

## Relation to `test/fixtures`

`test/fixtures/acceptance/sky-blue/` is a **separate copy** used as input by the automated tests
(`test/plugin-html.test.mjs`). Do not edit the fixture when working on the example: the fixture is
test data, while `examples/sky-blue/` is the human-facing runnable project. CI validates both: the
test suites consume the fixture, and the `docs` job runs `npm run check:examples`, which validates
every project under `examples/`. Keep the two copies in sync by hand if the project contract
changes.

## Repository hygiene

Keep generated artifacts out of the checkout: render `out/` directories, `contact.png` contact
sheets, and review reports (`REVIEW.md` / `review.json`) are local artifacts. The committed demo
GIF is intentionally small and is the only binary asset under `examples/`.
