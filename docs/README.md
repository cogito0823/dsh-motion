# dsh-motion documentation

`dsh-motion` is a DeepSeek Harness plugin for making animated short videos: you describe the
video, the agent writes the animation as code, and the plugin previews frames, renders the MP4,
adds optional narration/music, and reviews the result.

This page is the documentation index. Documentation is **English-first and English-canonical**:
the root [README.md](../README.md) is the authoritative user guide, and the pages below go deeper.
The Simplified Chinese [README.zh.md](README.zh.md) (in this directory) and the Chinese notes under
[docs/plugin/](plugin/) are secondary translations/references, not the source of truth.

If you are new to the project, start with the root [README.md](../README.md).

## Start here

| Page | What it covers |
|---|---|
| [README.md](../README.md) | Canonical guide: what the plugin is, install, quick start, limits, common issues, configuration, development, and licensing. English. |
| [README.zh.md](README.zh.md) | Simplified Chinese translation of the README; it follows the English page. |
| [examples/README.md](../examples/README.md) | Runnable example project(s) you can validate, preview, and render. Examples, not templates. |

## English technical documentation

These pages are written for developers, integrators, and anyone debugging a render. They are the
canonical technical reference.

| Page | What it covers |
|---|---|
| [ARCHITECTURE.md](../ARCHITECTURE.md) | The v4 pipeline: module map, data flow, scene contract and its two enforcement layers, direct-render and audio pipelines, project contract, tool boundaries, Lemo license boundary. |
| [en/SCHEMA.md](en/SCHEMA.md) | Project schema: `brief.json`, `plan.json`, `scenes.json`, the audio section, narration, `APPROVALS.json`, limits, tool results, and error codes. |
| [en/TOOLS.md](en/TOOLS.md) | Complete reference for all eleven `motion_*` tools: parameters, defaults, limits, return shapes, and errors. |
| [en/MIGRATION.md](en/MIGRATION.md) | How to migrate legacy projects (pre-v4, pre-0.12 Manim/manimgx, routes, templates) to the current HTML/Canvas pipeline, including gate and audio changes. |
| [en/PLATFORM.md](en/PLATFORM.md) | macOS/Linux/Windows setup: Chrome/Chromium discovery, FFmpeg/FFprobe, CJK fonts, `edge-tts` vs macOS `say`, offline/proxy setups, headless/CI, permissions. |
| [en/DECISIONS.md](en/DECISIONS.md) | The decision log referenced from code comments (`DECISIONS D-001`, `D-008`, `D-010`, `D-019`): path resolution, preview time formats, best-effort skill registration, and expected v2 warning filtering. |

## Chinese references (secondary)

Chinese pages are kept as translations/reference notes for readers who prefer Chinese. English
remains authoritative: if a Chinese page disagrees with the English page or the code, the English
page and the code win.

| Page | What it covers |
|---|---|
| [README.zh.md](README.zh.md) | Simplified Chinese translation of the canonical README. |
| [plugin/SCHEMA.md](plugin/SCHEMA.md) | Legacy Chinese schema notes for brief, plan, scenes, and audio. The canonical field reference is [en/SCHEMA.md](en/SCHEMA.md). |
| [plugin/PLAN.md](plugin/PLAN.md) | Legacy Chinese product/plan notes: original goals, tool list, phases, non-goals. Kept for historical context only. |

## Reference and background

| Page | What it covers |
|---|---|
| [docs/v2/README.md](v2/README.md) | The optional v2 layer: the read-only Lemo style metadata index, the frozen Chrome/FFmpeg renderer reused by v4, and how to regenerate reference clips locally (the old tracked showcase videos were removed in 0.14.0). |
| [docs/COMPATIBILITY.md](COMPATIBILITY.md) | Tested/expected platform, Node, DSH, Chrome, and FFmpeg versions, the new dev-only quality tooling, and compatibility troubleshooting. |
| [docs/assets/preview.webp](assets/preview.webp) | Preview frames used by the README. |

## Releases and versioning

| Page | What it covers |
|---|---|
| [VERSIONING.md](../VERSIONING.md) | Semver policy, 0.x rules, version history gaps (`0.0.0-stage`, the missing 0.7/0.8 numbers, the unpublished `v0.11.8` tag), support windows, release cadence, rollback/deprecate/yank policy, and the v4 pipeline generation vs package version. |
| [CHANGELOG.md](../CHANGELOG.md) | Changelog of record, generated from git history by `scripts/changelog.mjs`. |
| [docs/RELEASE.md](RELEASE.md) | Release checklist: release pull request, environment gate, strict test gates, staged-changelog equality check, failure recovery, and rollback/deprecate commands. |

## Contributing and community

| Page | What it covers |
|---|---|
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Development setup, checks to run before a PR, commit conventions, quality gates, and review expectations. |
| [SECURITY.md](../SECURITY.md) | How to report vulnerabilities privately, supported versions, and the security scope (including the scene-network enforcement layer). |
| [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | Community behavior expectations (Contributor Covenant). |
| [SUPPORT.md](../SUPPORT.md) | Where to ask questions and get help. |
| [GitHub Discussions](https://github.com/cogito0823/dsh-motion/discussions) | Usage questions and open-ended ideas. |
| [GOVERNANCE.md](../GOVERNANCE.md) | Project decision-making, roles, and release authority. |
| [MAINTAINERS.md](../MAINTAINERS.md) | Current maintainers and their areas. |
| [ROADMAP.md](../ROADMAP.md) | Direction and planned work. |
| [Sponsor](https://github.com/sponsors/cogito0823) | Optional financial support. |

## License and third-party notices

| Page | What it covers |
|---|---|
| [LICENSE](../LICENSE) | The package's MIT license. |
| [NOTICE.md](../NOTICE.md) | Third-party components and attribution: Lemo-Opuscar's custom per-file license (CC BY-NC 4.0 documents, CC BY 4.0 films/pictures, MIT code, `NOASSERTION` metadata), Openverse/Freesound music, Chrome/Chromium, FFmpeg, system fonts, and development-only dependencies. |

## Documentation conventions

- **English is canonical.** Every normative document is written in English. Simplified Chinese
  pages are translations or legacy notes; they follow the English pages and are corrected when
  they drift.
- **Identifiers are not translated.** Tool names (`motion_html_render`), parameter names
  (`project`, `times`), file names (`brief.json`), and field names (`bgm.seek`) keep their English
  API form in every document and every locale. Prose is translated; identifiers are not.
- **The implementation is the final authority.** The schema and tool references describe the
  behavior of `lib/`, `scripts/`, and `v2/` at the current release. If a document and the
  implementation disagree, the implementation wins — please report the mismatch.
- **Generated files are not hand-edited.** `CHANGELOG.md` (and the GitHub Release notes) are
  generated by `scripts/changelog.mjs`; the release pull request commits the generated changelog
  for the version being released.
- **Local links are checked.** The repository's docs check (`npm run check:docs`, implemented in
  `scripts/check-docs.mjs`) validates relative Markdown links and heading anchors in the root
  Markdown files, `docs/`, `examples/`, and `market/`.
