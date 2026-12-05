# Contributing to dsh-motion

Thanks for taking the time to contribute. `dsh-motion` is a community plugin for
DeepSeek Harness that turns agent-written HTML/Canvas scene code into MP4 videos.
Bug reports, fixes, tests, documentation, and careful review are all welcome.

This document covers the development setup, the checks we expect to pass, and the
conventions this repository follows. Documentation is English-canonical (see
[docs/README.md](docs/README.md)).

## Code of conduct

By participating in this project you agree to follow our
[Code of Conduct](CODE_OF_CONDUCT.md). Report unacceptable behavior privately;
see [SECURITY.md](SECURITY.md) for the private reporting route, and do not open a
public issue about it.

## What to contribute

- **Bug reports.** Use the bug report issue form. Include exact versions, the
  `motion_doctor` output, and a minimal reproduction. A reproducible report is
  the most useful thing you can send.
- **Fixes and features.** Open an issue first for anything large, breaking, or
  touching a public tool contract (tool names, parameters, results, project
  schema, error codes, or the MP4 output contract).
- **Tests.** Regression coverage is especially valuable. Tests that reproduce a
  bug before the fix are the fastest route to a merged PR.
- **Documentation.** The docs should match the code. Documentation fixes do not
  need an issue — open the PR directly. English pages are canonical; update the
  Simplified Chinese translation when the English page changes.
- **Example projects.** Improvements to the runnable example under `examples/`
  are welcome as documentation. Examples are not templates; do not turn them
  into a template gallery.

Please do not send: prebuilt scene templates, demo players, route directories,
Lemo documents/demo assets (or clips rendered from them), or new runtime
dependencies (see the rules below).

## Before you start

1. Search the existing issues, pull requests, and discussions. If someone already reported
   it, add your reproduction there instead of opening a duplicate.
2. For a large change, prove the need in an issue first: describe the problem,
   the proposed change, and the compatibility impact.
3. For security issues, **never** open a public issue. Follow
   [SECURITY.md](SECURITY.md).
4. Read [README.md](README.md) for user-facing behavior and
   [ARCHITECTURE.md](ARCHITECTURE.md) for module boundaries and pipelines.

## Development setup

### Prerequisites

| Component | Needed for | Notes |
|---|---|---|
| Node.js ≥ 22 | Everything | `.nvmrc` pins 22; CI tests Node 22 and 24. |
| npm dev tooling | Lint, type check, coverage | `npm ci` installs eslint and TypeScript as dev-only dependencies (see `devDependencies`). Not needed at runtime and not shipped in the tarball. |
| Chrome or Chromium | Previews, rendering, render tests | Google Chrome, Chromium, Edge, Brave, and Playwright headless shells are discovered. Override with `MOTION_CHROME`. |
| FFmpeg + FFprobe | Encoding, probing, audio, render tests | Must be on `PATH`, or set `MOTION_FFMPEG` / `MOTION_FFPROBE`. |
| Python 3 + numpy | Audio mixing tests (optional locally) | Point `MOTION_TTS_PYTHON` at an interpreter with numpy. Locally, audio integration tests skip with an explicit reason when numpy is unavailable; CI and the release workflow require them (`MOTION_REQUIRE_INTEGRATION=1`). |
| edge-tts (Python package) | `edge` narration (optional) | Install into the same Python environment. On macOS, `say` is an offline alternative (`--provider say`). |
| A CJK font | Chinese scene layouts (optional) | `motion_doctor` lists installed CJK fonts and warns when none are found; it does not block the picture pipeline. |

Platform-specific setup and troubleshooting (macOS, Linux, Windows) is documented
in [docs/en/PLATFORM.md](docs/en/PLATFORM.md).

### Get the code

```bash
git clone https://github.com/cogito0823/dsh-motion.git
cd dsh-motion
node --version   # must be v22 or newer
npm ci           # dev-only tooling: eslint, TypeScript
```

The published package has **zero runtime dependencies** and no install scripts.
`npm ci` installs only the development tooling used for linting, type checking,
and coverage reporting. Package code must use Node.js built-ins only. Do not add
runtime npm dependencies; add a development dependency only when it is strictly
for lint/type-check/coverage tooling and is not shipped in the tarball.
The Python helpers under `scripts/lib/` are optional and only used for audio
and text-to-speech.

To check the host environment, enable the plugin in a DSH profile and run the
`motion_doctor` tool from a session. It reports Node, Chrome, FFmpeg, FFprobe,
CJK fonts, the Lemo style index, and the render modules; a missing font is a
warning, not a blocker.

### Commands

| Command | What it does | Requires |
|---|---|---|
| `npm run check` | Syntax-checks every entry point (`lib/`, `lib/html/`, `scripts/`, `test/`, `v2/src/`, `v2/bin/`) | Node |
| `npm run lint` | Runs `eslint .` over the repository | `npm ci` |
| `npm run typecheck` | Runs `tsc -p tsconfig.json` (`allowJs` + `checkJs`, no emit) over `lib/`, `v2/`, and `scripts/` | `npm ci` |
| `npm test` | Runs the `node:test` suites: project/scene validation, static audit, scene-network enforcement, frame and sample rendering, review, requirement gate, audio cues, music selection | Chrome and FFmpeg for render assertions; Python + numpy for audio integration |
| `npm run test:coverage` | Coverage report (shields-endpoint JSON + summary); CI sets `COVERAGE_MIN` and fails when line coverage is below the threshold | `npm ci`, plus the test prerequisites |
| `npm run smoke` | Checks the package and directory contract without starting Chrome or using the network | Node |
| `npm run check:docs` | Validates local Markdown links and anchors | Node |
| `npm run check:examples` | Validates every project under `examples/` | Node |
| `npm run check:package` | Validates package metadata and required files | Node |
| `npm pack --dry-run` | Prints the published file list so packaging changes are visible | Node |

Run `npm run check`, `npm run lint`, `npm run typecheck`, `npm test`,
`npm run test:coverage`, `npm run smoke`, `npm run check:docs`,
`npm run check:examples`, `npm run check:package`, and `npm pack --dry-run`
before opening a pull request. `npm test` runs `test/run-all.mjs`, which refuses
to report success when required fixtures or implementation modules are missing.
When Chrome, FFmpeg, or numpy is unavailable locally, the affected assertions
skip with a printed reason; never make a skipped test look passed. CI runs the
render assertions and the audio integration tests, and it sets
`MOTION_REQUIRE_INTEGRATION=1` so a skipped audio integration test fails the run
(as does the release workflow).

CI runs the full suite on Linux with Node 22 and 24 (FFmpeg and numpy installed),
a required `quality` job (`check` + `lint` + `typecheck`), a required
`coverage (node 22)` job (line-coverage threshold enforced in CI), a required
`CodeQL` job (JavaScript/TypeScript and Python), a `docs` job (link checks +
example validation), a `package` job (metadata + tarball install smoke), and
informational `check` + `smoke` runs on macOS and Windows (plus a two-frame
Chrome preview smoke). A separate
`coverage badge` job publishes the badge JSON to the `badges` branch on pushes
to `main`. Required checks for a pull request to `main`: `test (node 22)`,
`test (node 24)`, `quality`, `docs`, `package`, `coverage (node 22)`, and
`CodeQL`.

### Repository layout

```text
lib/index.js        tool registration and parameter schemas
lib/html/           project validation, scene audit, rendering, review, doctor, library, errors, requirement gate
skills/             agent guidance: motion-director, motion-review, motion-style
scripts/            narration, music selection, sound effects, mixing, requirement-gate CLIs (no npm runtime dependencies)
v2/                 optional Lemo metadata index, frozen Chrome/FFmpeg render layer, reference tooling
test/               node:test suites and acceptance fixtures
docs/               canonical English docs (schema, tools, platform, decisions) and legacy Chinese notes
locale/             plugin-manager metadata
```

Code rules that reviewers enforce:

- **Zero runtime dependencies.** Use Node.js built-ins in package code. No npm
  runtime packages, no remote modules, no hosted services. Development-only
  tooling (lint/type-check/coverage) is the only exception, and it must not ship.
- **The main path is agent-authored scenes.** Do not add scene templates,
  route directories, a demo player, or prebuilt demo content. The projects under
  `test/fixtures/acceptance/` are regression fixtures, not templates, and are
  excluded from the npm package.
- **Do not redistribute Lemo material.** The Lemo index is a read-only metadata
  reference; Lemo documents, demo pages, films, posters, stills, and clips
  rendered from them are never committed to this repository. Fetched reference
  material stays in the local cache. See [NOTICE.md](NOTICE.md).
- **Keep rendering deterministic and isolated.** A frame must depend only on
  time. Do not introduce clock, randomness, or network dependencies into the
  scene or render path. The renderer enforces local-only scene network at the
  browser level; keep that layer intact and test it when touching rendering.

## Tests and fixtures

- Tests use the built-in `node:test` runner and live in `test/`. Add coverage to
  the most relevant suite; do not add a test framework dependency.
- Tests that require external binaries skip with an explicit reason when the
  binary is unavailable, so a local run stays meaningful. That skip is for local
  runs only: CI and the release workflow set `MOTION_REQUIRE_INTEGRATION=1`,
  which turns audio-integration skips into hard failures — there are no silent
  skips in CI or a release.
- Rendering changes should be verified with `motion_html_frames` and
  `motion_html_render` against an acceptance fixture or your own project.
  Do not commit render outputs (`out/`, MP4, WAV, or frame PNGs).
- If you change a fixture, keep it a valid project: contiguous scene starts,
  the sum of durations equal to the project duration within one frame, and
  existing scene sources.

## Documentation

- **English is canonical.** User-facing behavior changes update
  [README.md](README.md) first; update the Chinese
  [docs/README.zh.md](docs/README.zh.md) translation in the same pull request when feasible.
- **Project, plan, scene, and audio schema** changes: update the canonical
  [docs/en/SCHEMA.md](docs/en/SCHEMA.md). The Chinese
  [docs/plugin/SCHEMA.md](docs/plugin/SCHEMA.md) is a legacy note and is not the
  field reference.
- **Module boundaries and pipelines**: update [ARCHITECTURE.md](ARCHITECTURE.md).
- **Code-referenced decisions**: add a concise entry to
  [docs/en/DECISIONS.md](docs/en/DECISIONS.md) when a source comment cites a
  decision id.
- **English technical docs** live under `docs/en/`; link new pages from
  [docs/README.md](docs/README.md).
- Do not edit [CHANGELOG.md](CHANGELOG.md) or write release notes by hand; both
  are generated (see below).

Documentation that no longer matches the code is a bug. If a command, tool
parameter, or field is changing, the docs update belongs in the same pull
request.

## Commit messages

This repository uses [Conventional Commits](https://www.conventionalcommits.org/).
Release notes and [CHANGELOG.md](CHANGELOG.md) are generated from commit
messages, so the format matters.

```text
<type>(<optional scope>): <short imperative summary>
```

Common types: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `ci`, `build`,
`chore`. Useful scopes include `audio`, `render`, `gate`, `review`, `docs`,
`package`, and `ci`.

- Keep the subject in the imperative mood, lowercase, and without a trailing
  period.
- Reference issues in the pull request, not in the subject.
- **Breaking changes** need `!` after the type/scope and a `BREAKING CHANGE:`
  footer that explains what breaks and how to migrate. Marking them is mandatory
  even during `0.x`; see [VERSIONING.md](VERSIONING.md).

```text
fix(audio): keep bgm.seek as an in-point

docs: document the requirement gate in the README

feat!: replace per-scene clips with one direct render pipe

BREAKING CHANGE: out/final.mp4 is now produced by a single Chrome-to-FFmpeg
pipe; per-scene intermediate clips are no longer written.
```

## Pull requests

- **One topic per pull request.** Do not mix a refactor with a fix or a feature.
  Split large work into dependent, reviewable pull requests.
- Fill in the pull request template, including tests, docs, compatibility, and
  the checklist.
- **No manual release notes and no release preparation.** Do not edit
  [CHANGELOG.md](CHANGELOG.md), do not add release-note files, and do not bump
  the version in `package.json`. The maintainer prepares a release pull request
  that bumps the version and commits the generated changelog section; a
  separate annotated tag on the merged `main` commit publishes it (see
  [VERSIONING.md](VERSIONING.md) and [docs/RELEASE.md](docs/RELEASE.md)).
- **Do not commit generated or local artifacts**: `out/`, `*.mp4`, `*.wav`,
  frame PNGs, `dsh-motion-projects/`, `.dsh-motion/`, `__pycache__/`.
- Add or update tests for behavior changes; explain any test that was skipped
  and why.
- Update the documentation in the same pull request (English first, then the
  Chinese translation where applicable).
- Keep public contracts backward-compatible where possible. Breaking changes
  need an agreed issue and maintainer approval first.

Every pull request is reviewed by the maintainer listed in
[MAINTAINERS.md](MAINTAINERS.md); `.github/CODEOWNERS` records review
ownership. The required checks are `test (node 22)`, `test (node 24)`,
`quality`, `docs`, `package`, and `coverage (node 22)`; all must be green before
merge. Reviews are best effort.

## Releases

Releases are prepared through a pull request and triggered by an annotated tag,
with no manual release notes and no bot commit back to `main`:

1. The maintainer opens a release pull request containing the version bump and
   the generated `CHANGELOG.md` section
   (`node scripts/changelog.mjs --release vX.Y.Z --output CHANGELOG.md`).
2. Required checks pass and the release pull request merges to `main`.
3. The maintainer creates an annotated tag `vX.Y.Z` on the merged `main` commit
   and pushes it.
4. The release workflow waits behind a `release` environment gate (a 2-minute
   abort window), re-verifies the tag/version/changelog, runs the strict tests
   including required audio integration, publishes to npm through Trusted
   Publishing (OIDC, no long-lived token), and creates the GitHub Release from
   generated notes.

Contributors do not create tags, publish packages, or write release notes. The
policy is in [VERSIONING.md](VERSIONING.md) and the procedure is in
[docs/RELEASE.md](docs/RELEASE.md).

## License

`dsh-motion` is released under the [MIT License](LICENSE). No CLA or DCO
sign-off is required: by submitting a pull request you agree that your
contribution is licensed under the MIT License. Third-party components keep
their own terms; see [NOTICE.md](NOTICE.md).
