# Roadmap

This is a direction document, not a schedule and not a set of commitments. There
are no target dates, and items can change order or be dropped. What has actually
shipped is recorded in [CHANGELOG.md](CHANGELOG.md) and the generated GitHub
releases; this file is about where the project is heading next.

## Current focus (0.14.x)

The `0.14.x` line is the maintained line. The focus is a stable, reproducible
agent-authored render pipeline plus the readiness, compliance, and quality
infrastructure around it.

- **Keep the v4 pipeline stable.** Agent-authored HTML/Canvas scenes, project
  parsing and validation, the static scene audit, deterministic Chrome frame
  capture, the single JPEG → FFmpeg render pipe, and the review evidence. Fix
  regressions; avoid adding new scope to the main path.
- **English-canonical documentation and examples.** Make English the canonical
  language for every normative document (the Chinese README and notes are
  translations/references), add platform setup, compatibility, migration, and
  decision-log pages, and keep a small runnable example project that shows the
  flow end to end. Examples demonstrate the flow; they are not templates.
- **Release reliability.** Changelog and GitHub release notes generated from
  conventional commits; a release pull request carries the version bump and the
  generated changelog; an annotated tag on merged `main` publishes through npm
  Trusted Publishing behind a `release` environment with a 10-minute abort
  window and strict test gates. No manual release notes and no bot commit back
  to `main`.
- **CI, security, and package quality.** Code scanning, dependency-update
  automation for CI actions, package metadata and tarball verification, local
  documentation link checking, lint and type-check gates, a required line
  coverage gate enforced in CI with a published coverage badge, and cross-platform
  check/smoke runs.
- **Community baseline.** Issue forms, a pull request template, support, security,
  code-of-conduct, governance, and maintainer documentation so contributors know
  how to report, contribute, and reach the maintainer.

## Next

- **Cross-platform robustness.** Go beyond check/smoke: Chrome/Chromium
  discovery, FFmpeg/FFprobe handling, CJK font fallback, and path handling on
  macOS, Linux, and Windows should be covered by the test suite where feasible.
- **Audio pipeline robustness.** Narration timing, cue and beat placement, music
  selection fallback, muxing, and the audio evidence reported by review should
  fail clearly instead of producing a silently wrong track.
- **Pre-1.0 contract hardening.** Write down and test the public contract — tool
  parameters and results, the project schema, error codes, and the MP4 output
  contract — so a future stability commitment is based on evidence rather than
  aspiration. A 1.0 release is not scheduled.
- **Review evidence.** Strengthen objective checks in `motion_review` and
  `motion_probe` so a delivery verdict rests on facts that are cheap to verify
  and hard to misread.

## Later

- **Captions and audio review.** Improve sidecar caption workflows and add
  objective checks for audio where they can be automated; burned-in captions
  remain the scene author's responsibility.
- **Performance for large jobs.** Long clips and 4K output are supported but
  slow; improvements should keep the local, single-process, deterministic model
  intact.
- **Optional tooling cleanup.** Keep the optional `v2/` reference tooling and the
  Lemo style index from growing into the main render path; remove what no longer
  earns its place.
- **Zero dependencies, local first.** No npm runtime dependencies, no hosted
  rendering, no model calls from the plugin. Convenience features must not break
  these properties.

## Not planned

These are outside the project's scope; see [README.md](README.md) for the full
statement of what the plugin is and is not:

- text-to-video generation by the plugin itself, stock-footage libraries, or a
  template/demo gallery;
- a video editor, a hosted rendering service, or an aesthetic scoring system;
- bundling Chrome, FFmpeg, fonts, music, or Lemo documents/demo assets;
- copying or redistributing Lemo demos or clips rendered from them instead of
  using the index metadata as style reference.

## Influencing the roadmap

Open an issue with the use case and the problem, not just the proposed
implementation. Read [CONTRIBUTING.md](CONTRIBUTING.md) before sending code, and
[VERSIONING.md](VERSIONING.md) before proposing a breaking change. Priority is
given to reproducible bugs, security fixes, and work that keeps the render
pipeline trustworthy.
