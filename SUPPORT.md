# Support

This page explains how to get help with `dsh-motion`, where to report problems,
and what kind of support to expect. The project is maintained by one volunteer
on a best-effort basis; it is not a commercial support offering.

## Where to get help

| Need | Where to go |
|---|---|
| Usage, installation, requirements, limits, and common issues | [README.md](README.md) — the "Start here" section covers most questions |
| Technical docs index | [docs/README.md](docs/README.md) — canonical English technical docs (architecture, schema, tools, platform setup, decisions), compatibility, versioning, release, governance, and the secondary Chinese references |
| Platform setup and troubleshooting (macOS, Linux, Windows) | [docs/en/PLATFORM.md](docs/en/PLATFORM.md) |
| Supported platforms, Node, Chrome, and FFmpeg versions | [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) |
| How the plugin is built and why | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Project, plan, scene, and audio field reference | [docs/en/SCHEMA.md](docs/en/SCHEMA.md) (canonical English). [docs/plugin/SCHEMA.md](docs/plugin/SCHEMA.md) is a legacy Chinese note. |
| Usage questions and open-ended ideas | [GitHub Discussions](https://github.com/cogito0823/dsh-motion/discussions) |
| Bug report | Open an issue and choose the **Bug report** form |
| Feature request | Open an issue and choose the **Feature request** form |
| Security vulnerability | **Private only** — follow [SECURITY.md](SECURITY.md). Do not open a public issue with details; if the private advisory link is unavailable, open a minimal issue asking for a private channel and post nothing further. |
| Code of conduct incident | **Private only** — follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Do not open a public issue. |

Use [GitHub Discussions](https://github.com/cogito0823/dsh-motion/discussions)
for usage questions, setup help, and open-ended ideas. Use the issue forms for a
reproducible bug or a concrete feature request; security and conduct reports stay
private as described above. If you are unsure which route fits, start a
discussion and the maintainer will redirect it.

## Before opening an issue

1. **Run `motion_doctor`** in a DSH session with the plugin enabled. It reports
   Node, Chrome, FFmpeg, FFprobe, CJK fonts, the Lemo style index, and the render
   modules. Most "nothing renders" reports are environment problems it names.
2. Check the common-issues table in [README.md](README.md).
3. Make sure you are on the latest release (`0.14.x` at the time of writing).
   Older lines are unsupported or receive critical fixes only; see the support
   window in [VERSIONING.md](VERSIONING.md) and the supported versions in
   [SECURITY.md](SECURITY.md). Note that the npm history has gaps (`0.0.0-stage`
   is an unsupported staging stub, and the `v0.11.8` tag was never published).
4. Search open and closed issues. If you find the same problem, add your
   reproduction there instead of opening a duplicate.
5. Try to reduce the problem to a minimal project or scene. A small reproduction
   is far more likely to be fixed quickly.

## What to include

- `dsh-motion` version (exact; from `npm ls dsh-motion` or the plugin manager).
- DeepSeek Harness version, operating system, Node.js version, Chrome/Chromium
  version, and FFmpeg/FFprobe version. Include Python and `edge-tts` versions
  when audio is involved.
- The tool or command you ran, with its arguments, and the full error output.
- The error code if one was returned (`brief.invalid`, `plan.invalid`,
  `scene.missing`, `scene.contract`, `render.failed`, `review.failed`,
  `approval.missing`, `approval.pending`). For a scene-audit failure, also paste
  the audit `issues` list; missing local scripts and CSS-animation warnings have
  their own issue codes (`scene.script.missing`, `scene.stylesheet.missing`,
  `scene.css-animation`).
- The relevant project files (`brief.json`, `plan.json`, `scenes.json`) and a
  scene snippet, or an attached minimal project.
- The tail of `$DSH_HOME/logs/motion.log` (default `~/.dsh/logs/motion.log`) if
  the failure is not explained by the tool output.

Redact anything private: prompts, footage, narration text, API keys, or absolute
paths that reveal personal information. Never attach credentials.

## What support covers

- **Supported:** questions about how the plugin works, reproducible bugs in the
  plugin code, documentation errors, and installation/environment problems that
  `motion_doctor` does not resolve.
- **Best effort:** this is a single-maintainer, volunteer-run project. There is no
  response-time SLA, and issues may be triaged in batches.
- **Not supported:** commercial support, guaranteed fixes or feature delivery,
  help with third-party tools (Chrome, FFmpeg, `edge-tts`, DeepSeek Harness
  itself), or requests to produce videos for you.
- **Feature requests** are considered against the project scope in
  [ROADMAP.md](ROADMAP.md) and [README.md](README.md). A request is not a
  commitment to implement it.

If you want to improve the plugin rather than report a problem, see
[CONTRIBUTING.md](CONTRIBUTING.md). Ownership and review areas are in
[MAINTAINERS.md](MAINTAINERS.md), and decision-making is described in
[GOVERNANCE.md](GOVERNANCE.md).
