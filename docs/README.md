# dsh-motion documentation

`dsh-motion` is a DeepSeek Harness plugin for making animated short videos: you describe the
video, the agent writes the animation as code, and the plugin previews frames, renders the MP4,
adds optional narration/music, and reviews the result.

This page is the documentation index. If you are new to the project, start with the root
[README.md](../README.md) (or the Chinese [README.zh.md](../README.zh.md)); the pages below go
deeper.

## Start here

| Page | What it covers |
|---|---|
| [README.md](../README.md) | What the plugin is, install, quick start, limits, common issues, configuration, and CLI. English. |
| [README.zh.md](../README.zh.md) | The same guide in Simplified Chinese. |
| [examples/README.md](../examples/README.md) | Runnable example project(s) you can validate, preview, and render. Examples, not templates. |

## English technical documentation

These pages are written for developers, integrators, and anyone debugging a render.

| Page | What it covers |
|---|---|
| [en/ARCHITECTURE.md](en/ARCHITECTURE.md) | The v4 pipeline: module map, data flow, scene contract, direct-render and audio pipelines, project contract, tool boundaries. |
| [en/SCHEMA.md](en/SCHEMA.md) | Project schema: `brief.json`, `plan.json`, `scenes.json`, the audio section, narration, `APPROVALS.json`, limits, tool results, and error codes. |
| [en/TOOLS.md](en/TOOLS.md) | Complete reference for all eleven `motion_*` tools: parameters, defaults, limits, return shapes, and errors. |
| [en/MIGRATION.md](en/MIGRATION.md) | How to migrate legacy projects (pre-v4, pre-0.12 Manim/manimgx, routes, templates) to the current HTML/Canvas pipeline, including gate and audio changes. |
| [en/PLATFORM.md](en/PLATFORM.md) | macOS/Linux/Windows setup: Chrome/Chromium discovery, FFmpeg/FFprobe, CJK fonts, `edge-tts` vs macOS `say`, offline/proxy setups, headless/CI, permissions. |

## Chinese references

The Chinese originals remain in the repository and are the source the English pages adapt. They
stay available for readers and for cross-checking field-level details.

| Page | What it covers |
|---|---|
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Chinese architecture note for the v4 agent-scene + JPEG direct-render pipeline. The English adaptation is [en/ARCHITECTURE.md](en/ARCHITECTURE.md). |
| [docs/plugin/SCHEMA.md](plugin/SCHEMA.md) | Chinese schema reference for brief, plan, scenes, and audio. The English adaptation is [en/SCHEMA.md](en/SCHEMA.md). |
| [docs/plugin/PLAN.md](plugin/PLAN.md) | Chinese product/plan document: goals, tool list, project contract, phases, non-goals. |

## Reference and background

| Page | What it covers |
|---|---|
| [docs/v2/README.md](v2/README.md) | The optional v2 layer: read-only Lemo style index and the frozen Chrome/FFmpeg renderer reused by v4. |
| [docs/COMPATIBILITY.md](COMPATIBILITY.md) | Tested/expected platform, Node, DSH, Chrome, and FFmpeg versions, plus compatibility troubleshooting. |
| [docs/assets/preview.png](assets/preview.png) | Preview frames used by the README. |

## Releases and versioning

| Page | What it covers |
|---|---|
| [VERSIONING.md](../VERSIONING.md) | Semver policy, 0.x rules, the v4 pipeline generation vs package version, deprecation, support windows. |
| [CHANGELOG.md](../CHANGELOG.md) | Changelog of record, generated from git history by `scripts/changelog.mjs`. |
| [docs/RELEASE.md](RELEASE.md) | Release checklist, automated changelog/release notes, failure recovery, rollback/deprecate. |

## Contributing and community

| Page | What it covers |
|---|---|
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Development setup, checks to run before a PR, commit conventions, and review expectations. |
| [SECURITY.md](../SECURITY.md) | How to report vulnerabilities privately. |
| [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | Community behavior expectations (Contributor Covenant). |
| [SUPPORT.md](../SUPPORT.md) | Where to ask questions and get help. |
| [GitHub Discussions](https://github.com/cogito0823/dsh-motion/discussions) | Usage questions and open-ended ideas. |
| [GOVERNANCE.md](../GOVERNANCE.md) | Project decision-making and roles. |
| [MAINTAINERS.md](../MAINTAINERS.md) | Current maintainers and their areas. |
| [ROADMAP.md](../ROADMAP.md) | Direction and planned work. |
| [Sponsor](https://github.com/sponsors/cogito0823) | Optional financial support. |

## License and third-party notices

| Page | What it covers |
|---|---|
| [LICENSE](../LICENSE) | The package's MIT license. |
| [NOTICE.md](../NOTICE.md) | Third-party components and attribution: Lemo style references (CC BY-NC 4.0 styles, MIT code), Openverse/Freesound music, Chrome/Chromium, FFmpeg, system fonts. |

## Documentation conventions

- **Identifiers are not translated.** Tool names (`motion_html_render`), parameter names
  (`project`, `times`), file names (`brief.json`), and field names (`bgm.seek`) keep their English
  API form in every document and every locale. Prose is translated; identifiers are not.
- **The implementation is the final authority.** The schema and tool references describe the
  behavior of `lib/`, `scripts/`, and `v2/` at the current release. If a document and the
  implementation disagree, the implementation wins — please report the mismatch.
- **Chinese originals vs English adaptations.** [en/ARCHITECTURE.md](en/ARCHITECTURE.md) adapts the
  Chinese [ARCHITECTURE.md](../ARCHITECTURE.md); [en/SCHEMA.md](en/SCHEMA.md) adapts
  [docs/plugin/SCHEMA.md](plugin/SCHEMA.md). When they drift, the Chinese originals and the code are
  authoritative.
- **Local links are checked.** The repository's docs check (`npm run check:docs`, implemented in
  `scripts/check-docs.mjs`) validates relative Markdown links and heading anchors in the root
  Markdown files and `docs/`.
