# Decision log

This page records architecture and behaviour decisions that are **referenced from the code**.
Source comments cite an entry by a stable id (`DECISIONS D-001`, `D-008`, and so on) so that a
non-obvious rule can be explained without a long comment in the implementation.

The log is English and canonical, like the rest of the documentation (see
[docs/README.md](../README.md)). It is not a complete history of every choice; it lists the
decisions that need a durable, citable rationale. Ids are assigned once and never reused. The
numbering has gaps on purpose: entries that are no longer referenced were retired rather than
renumbered.

## D-001 — How a tool `project` argument is resolved

- **Context:** every `motion_*` tool that opens a project accepts a project argument, and agents
  pass many shapes of it: a bare project name, a relative path, an absolute path, or a structured
  object. The session workspace is the base directory for generated projects
  (`<workspace>/dsh-motion-projects/`), but users may keep projects anywhere.
- **Decision:** resolve `project` in a fixed order: (1) an absolute path is used as-is;
  (2) a relative path — one containing a path separator or starting with `.` — resolves from the
  session workspace; (3) a bare name resolves to `<workspace>/dsh-motion-projects/<name>`. A
  structured object may carry `dir` / `root` / `projectDir` and resolves like a path. Existence
  is checked unless the caller explicitly turns it off.
- **Consequence:** a bare name can never escape the session workspace, while an explicit path can
  point anywhere the process can read. When the session workspace cannot be resolved, tools fail
  with an error that asks for an absolute project path instead of guessing a directory.
- **Code:** `lib/html/project.js` (`resolveProjectPath`).

## D-008 — Frame-preview time argument format

- **Context:** `motion_html_frames` must sample arbitrary moments, but a project is a list of
  scenes with scene-local time. Users and agents need to name a moment either in whole-film
  seconds or inside one scene.
- **Decision:** accept three forms in `times` entries: `"2.5"` is whole-film seconds and is mapped
  to the scene containing that moment; `"title:2.5"` is scene-local seconds in the named scene;
  `"end"` (or `"title:end"`) means the last renderable frame of the film (or of that scene). The
  same parser is used for preview times and for short render samples.
- **Consequence:** one tool call can mix both time bases, and `"0"` reliably means the first frame
  of the film. Scene names in the `scene:time` form must match the plan; an unknown scene is an
  error rather than a silently skipped sample.
- **Code:** `lib/html/render.js` (`resolveTimeSpec`, `resolveSceneLocalTime`, `normalizeTimeRequests`).

## D-010 — Bundled skills registration is best-effort

- **Context:** the package ships its authoring skills (`skills/motion-director`,
  `skills/motion-review`, `skills/motion-style`) and registers them through the host's optional
  `skills` service. That service is not present in every DeepSeek Harness release or profile, and
  a missing host service must not take the whole plugin down.
- **Decision:** register the bundled skills during `apply()`, but treat any failure of the skills
  provider as non-fatal: log it and continue registering the `motion_*` tools. Tools must work in
  a session with no skill service at all.
- **Consequence:** a missing or older skills service degrades only the bundled workflow guidance,
  never tool availability. The failure is visible in the log and in `motion_doctor`, not silently
  swallowed.
- **Code:** `lib/index.js` (`apply`), `lib/skills.js`.

## D-019 — Filter expected v2 plan-mode warnings

- **Context:** the v4 project schema deliberately has no `mode` field in `plan.json`; the exact
  stage set is recorded by the requirement gate instead. The reused v2 render layer, however,
  warns that `plan.json` is missing `mode` and that it is inferring a layout. For a valid v4
  project this warning is expected noise, and repeating it on every preview would train users to
  ignore the warnings that do matter.
- **Decision:** keep the v2 warning in the render layer (it is a valid warning for the v2 plan
  format), and filter exactly the known "missing mode / inferred by file layout" warning in the v4
  render wrapper. The filter matches a small declared list of expected messages, not a broad
  pattern.
- **Consequence:** valid v4 projects are not flagged for a v2-only concept, while genuinely
  unexpected render warnings still reach `motion_html_frames` / `motion_html_render` output.
- **Code:** `lib/html/render.js` (`V2_EXPECTED_WARNINGS`, `filterV2Warnings`).

## See also

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — module boundaries and pipelines.
- [SCHEMA.md](SCHEMA.md) — project fields and error codes.
- [TOOLS.md](TOOLS.md) — tool parameters and results.
