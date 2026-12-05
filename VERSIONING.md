# Versioning policy

This document defines how `dsh-motion` is versioned, what counts as a breaking
change, how deprecations and support windows work, and how to read the
pipeline codenames that appear in the code ("v4", "v2") without confusing them
with package versions.

- Current package version: **0.13.5** (released 2026-12-05).
- Source of truth: `version` in [`package.json`](package.json).
- Changelog of record: [`CHANGELOG.md`](CHANGELOG.md), generated from git history.
- Release process: [`docs/RELEASE.md`](docs/RELEASE.md).
- Runtime/tool support matrix: [`docs/COMPATIBILITY.md`](docs/COMPATIBILITY.md).

## Semantic versioning

`dsh-motion` follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html)
for the npm package `dsh-motion`: `MAJOR.MINOR.PATCH`, with an optional
prerelease suffix (`1.2.3-rc.1`).

One version covers the whole package — the `motion_*` tools in `lib/index.js`,
the renderer in `lib/html/` and `v2/src/`, the Node CLIs in `scripts/`, the
skills in `skills/`, the Lemo reference index, and the documentation. Nothing
inside the package is versioned independently.

The version in `package.json` and the git tag are the same number: a release is
a tag `v<version>` whose commit has that `package.json` version. The release
workflow refuses to publish when they disagree (see `docs/RELEASE.md`).
Published npm versions are immutable; a release is corrected by publishing a
new patch, never by reusing a version number.

There is no separate prerelease/`next` channel today: the release workflow
publishes every `v*` tag to the default `latest` dist-tag. Until a dist-tag
workflow exists, use `--unreleased` / `--from`/`--to` locally to preview
changes instead of publishing a prerelease tag.

## The 0.x rules (current)

The package is in initial development (`0.y.z`). Per Semantic Versioning,
nothing about the public API is promised to be stable in 0.x. We still keep
version bumps meaningful:

| Change | 0.x bump | 1.x bump |
| --- | --- | --- |
| Breaking change (see below) | **MINOR** (`0.12.0` → `0.13.0`) | MAJOR |
| Backward-compatible feature | MINOR | MINOR |
| Backward-compatible bug fix, performance, docs, CI | PATCH | PATCH |
| Internal refactor with no contract change | PATCH | PATCH |

Concretely: a PATCH release never intentionally breaks a documented workflow,
and a change marked `!` / `BREAKING CHANGE:` lands in a MINOR release. Recent
examples: `0.11.0` introduced the current "v4" HTML/Canvas direct-render
pipeline as a breaking rewrite (replacing the legacy Python/Manim/manimgx
path), `0.12.0` (`feat!`) was the freeform cleanup on top of that pipeline
(removed the last scaffold tool and the fixed scene-role enum, added custom
style answers), and `0.13.0` (`feat!`) made background music a gated part of
the requirement flow — all were MINOR bumps in 0.x even though they broke
workflows from the previous version. The pipeline codename did not change the
package version: the package never became 4 (see "v4" below).

`1.0.0` will be declared once the public contracts are stable enough to promise
them: the `motion_*` tool parameters and return shapes, the project schema
(`brief.json` / `plan.json` / `scenes.json` / `scenes/<id>/index.html`), the
scene contract (`window.render(t)` / `window.__ready`), and the delivered MP4
contract. Until then, assume a MINOR bump may require a migration.

## What counts as a breaking change

A change is breaking when a user or an external automation that worked with the
previous version can reasonably stop working without an explicit opt-in:

**Tools and data contracts**

- Removing or renaming a `motion_*` tool, or removing an option/parameter a
  documented workflow relies on.
- Making a previously optional parameter required, or narrowing accepted
  values (aspect ratios, frame rates, duration limits, style ids, audio modes,
  `provider` values).
- Changing a documented return shape incompatibly — including
  `REVIEW.md` / `review.json`, `motion_probe` output, and error payloads that
  automation parses.
- Changing the requirement-gate semantics so that projects approved under the
  previous flow are rejected or silently reinterpreted (`APPROVALS.json`
  stages, modes, and confirmation rules).

**Projects and projects' files**

- A schema change that existing project directories cannot load (`brief.json`,
  `plan.json`, `scenes.json`, `schema` version bumps), or a change to the scene
  contract (`window.render(t)` / `window.__ready`) that breaks existing scene
  HTML.
- Moving or renaming documented delivery paths (`out/final.mp4`,
  `out/final-narrated.mp4`, `REVIEW.md`, `review.json`,
  `dsh-motion-projects/<slug>/`).

**Environment and integration**

- Removing a documented environment variable (`MOTION_CHROME`,
  `MOTION_FFMPEG`, `MOTION_FFPROBE`, `MOTION_TTS_PYTHON`,
  `DSH_MOTION_LEMO_CACHE`, `DSH_HOME`).
- Raising the minimum Node.js major (`engines.node`) or dropping a runtime
  dependency that was documented as supported (for example a Chrome
  requirement, an FFmpeg feature, or an OS).
- Breaking the plugin entry contract (package `exports`, `main`,
  `dsh.bundle.patch`, Cordis plugin registration) or silently raising a hard
  DeepSeek Harness minimum.

**Output and defaults**

- Changing the delivered video contract in a way that breaks downstream
  automation: H.264 / `yuv420p` / `faststart` MP4, the audio codec/layout, or
  filenames.
- Changing defaults in a way that silently changes the deliverable (for
  example default aspect ratio, frame rate, CRF, duration caps, or the
  requirement gate defaults).

### Not breaking

- New tools; new optional parameters; new optional fields in returned JSON or
  `review.json`.
- New styles, new docs, new skills, new examples; reworded messages or errors;
  performance improvements.
- Internal refactors, internal module moves, and internal codenames (including
  "v4" — see below) as long as the documented contracts above are unchanged.
- Stricter validation that only rejects input which was already invalid or
  documented as unsupported. If a previously valid workflow is rejected, it is
  treated as breaking above.
- Adding a new optional external dependency for an optional feature; adding a
  new required external dependency is MINOR and documented in
  [`docs/COMPATIBILITY.md`](docs/COMPATIBILITY.md).

## Deprecation window

When something needs to go away:

1. **Announce** the deprecation in the release's generated changelog entry and
   in the reference documentation, and in the tool/skill text where practical.
   State the replacement and the earliest removal release.
2. **Keep it working** for at least one subsequent MINOR release. Deprecated
   behavior is never removed in a PATCH release.
3. **Remove** it only in a breaking release (MINOR while 0.x, MAJOR after
   1.0.0) and list the removal under "Breaking Changes".

Because releases are irregular, "at least one subsequent MINOR release" is the
commitment; the project aims for roughly 30 days of visibility where practical,
but the release-count guarantee is the one to rely on. Deprecated code that has
no documented external contract (internal helpers) may be removed at any time
with no notice.

## Support window

Support is rolling, not calendar-long-term:

- **Current MINOR line** (for example `0.13.x`): fully supported; fixes and
  documentation land here.
- **Previous MINOR line** (for example `0.12.x`): critical fixes only
  (security, data loss, or "cannot render/review at all") when they apply
  cleanly, best effort. No new features and no routine backports.
- **Older lines**: unsupported. Upgrade, then report problems against the
  latest release.
- **PATCH releases** are cut from the current line only. Old versions are not
  patched retroactively.
- There is no long-term-support (LTS) version. The latest published version is
  the supported version.

Support status as of **0.13.5** (2026-12-05):

| Line | Status |
| --- | --- |
| `0.13.x` | **Supported** — current development line |
| `0.12.x` | Critical fixes only, best effort, until 2027-01-04 (30 days after `0.13.0`) |
| `0.11.x` and older | Unsupported |

This table is part of the minor-release checklist: when a new MINOR line
starts, the old current line moves to "critical fixes only" for its window and
older lines become unsupported. [`docs/RELEASE.md`](docs/RELEASE.md) lists the
step.

Raising the minimum supported Node.js major, or dropping a supported OS/tool,
is a breaking change and follows the breaking-change rules above. The detailed
runtime matrix (what is tested vs. only expected) lives in
[`docs/COMPATIBILITY.md`](docs/COMPATIBILITY.md).

## Release cadence

There is no fixed release calendar:

- A release ships when there is something worth shipping: a feature batch, a
  user-visible fix, or a breaking redesign. Multiple releases can land on the
  same day (see [`CHANGELOG.md`](CHANGELOG.md) for the actual rhythm); quiet
  periods are normal.
- Version numbers are decided by change content, not by date.
- Releases are tag-driven and fully automated: pushing a tag publishes npm,
  generates release notes from git history, and updates the changelog. There
  are no hand-written release notes and no release branches. See
  [`docs/RELEASE.md`](docs/RELEASE.md).
- Release notes and the changelog are generated from
  [Conventional Commits](https://www.conventionalcommits.org/); commit messages
  are part of the release tooling, so they need to describe user-facing
  changes. See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## "v4" is a pipeline generation, not package version 4

The repository uses "v4" as the **internal generation name of the current
rendering architecture** (introduced in package `0.11.0`) — the fourth
generation of the picture pipeline (agent-authored HTML/Canvas scenes →
headless Chrome JPEG frames → FFmpeg direct render). It appears in places such
as
[`ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/plugin/PLAN.md`](docs/plugin/PLAN.md),
code comments, and tool descriptions.

- "v4" is **not** the npm package version. The package is `0.13.5`; there has
  never been a `dsh-motion` 4.x release, and a future package `4.0.0` would be
  an unrelated semver MAJOR that says nothing about the pipeline generation.
- "v4" is not a compatibility marker and is not a product name. Do not use it
  when reporting version-sensitive issues.
- Likewise, the `v2/` directory (Lemo reference index and the render modules
  the current pipeline uses) and the "v2 render" naming in the code are folder
  names from an earlier generation — not package version 2.
- When you need the actual version: `npm view dsh-motion version`, the
  installed package's `package.json`, the Plugin Manager entry, or the
  `motion_doctor` environment report. Include the package version (and the
  `motion_doctor` output where relevant) in bug reports.

## Changelog and release notes

[`CHANGELOG.md`](CHANGELOG.md) and the GitHub Release notes for each tag are
generated by [`scripts/changelog.mjs`](scripts/changelog.mjs) from
Conventional Commits. Do not edit either by hand, and do not include manual
release-note text in a release: fix the commit messages and regenerate.

Each entry ends with the short commit hash so a claim in the changelog can be
traced to the commit that made it. Release bookkeeping commits
(`chore(release): …`, `chore(changelog): …`) are omitted from generated notes.

## See also

- [`docs/COMPATIBILITY.md`](docs/COMPATIBILITY.md) — supported DSH, Node,
  Chrome, FFmpeg, Python, platform, and narration matrix.
- [`docs/RELEASE.md`](docs/RELEASE.md) — release checklist, automated notes,
  post-publish verification, rollback/deprecate commands, hotfixes.
- [`CHANGELOG.md`](CHANGELOG.md) — generated history.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — module layout and pipeline
  generations.
