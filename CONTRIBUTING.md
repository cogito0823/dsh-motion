# Contributing to dsh-motion

Thanks for taking the time to contribute. `dsh-motion` is a community plugin for
DeepSeek Harness that turns agent-written HTML/Canvas scene code into MP4 videos.
Bug reports, fixes, tests, documentation, and careful review are all welcome.

This document covers the development setup, the tests we expect to pass, and the
conventions this repository follows.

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
  need an issue — open the PR directly.
- **Example projects.** Improvements to the runnable example under `examples/`
  are welcome as documentation. Examples are not templates; do not turn them
  into a template gallery.

Please do not send: prebuilt scene templates, demo players, route directories,
copied Lemo demo assets, or new runtime dependencies (see the rules below).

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
| Chrome or Chromium | Previews, rendering, render tests | Google Chrome, Chromium, Edge, Brave, and Playwright headless shells are discovered. Override with `MOTION_CHROME`. |
| FFmpeg + FFprobe | Encoding, probing, audio, render tests | Must be on `PATH`, or set `MOTION_FFMPEG` / `MOTION_FFPROBE`. |
| Python 3 + numpy | Audio mixing tests (optional) | Point `MOTION_TTS_PYTHON` at an interpreter with numpy. Without it, audio integration tests skip with an explicit reason. |
| edge-tts (Python package) | `edge` narration (optional) | Install into the same Python environment. On macOS, `say` is an offline alternative (`--provider say`). |
| A CJK font | Chinese scene layouts (optional) | `motion_doctor` lists installed CJK fonts and warns when none are found; it does not block the picture pipeline. |

Platform-specific setup and troubleshooting (macOS, Linux, Windows) is documented
in [docs/en/PLATFORM.md](docs/en/PLATFORM.md).

### Get the code

```bash
git clone https://github.com/cogito0823/dsh-motion.git
cd dsh-motion
node --version   # must be v22 or newer
```

There is no install step: the package has zero runtime and development
dependencies, so the npm scripts run directly from a clone. Do not add npm
dependencies; package code must use Node.js built-ins only.
The Python helpers under `scripts/lib/` are optional and only used for audio
and text-to-speech.

To check the host environment, enable the plugin in a DSH profile and run the
`motion_doctor` tool from a session. It reports Node, Chrome, FFmpeg, FFprobe,
CJK fonts, the Lemo style index, and the render modules; a missing font is a
warning, not a blocker.

### Commands

| Command | What it does | Requires |
|---|---|---|
| `npm run check` | Syntax-checks every entry point (`lib/`, `lib/html/`, `scripts/`, `test/`, `v2/src/render/`) | Node |
| `npm test` | Runs the `node:test` suites: project/scene validation, static audit, frame and sample rendering, review, requirement gate, audio cues, music selection | Chrome and FFmpeg for render assertions; Python + numpy for audio integration |
| `npm run smoke` | Checks the package and directory contract without starting Chrome or using the network | Node |
| `npm pack --dry-run` | Prints the published file list so packaging changes are visible | Node |
| `npm run check:docs` | Validates local Markdown links and anchors | Node |
| `npm run check:examples` | Validates every project under `examples/` | Node |
| `npm run check:package` | Validates package metadata and required files | Node |

Run `npm run check`, `npm test`, `npm run smoke`, and `npm pack --dry-run`
before opening a pull request. `npm test` runs `test/run-all.mjs`, which refuses
to report success when required fixtures or implementation modules are missing.
When Chrome, FFmpeg, or numpy is unavailable, the affected assertions skip with
a printed reason; never make a skipped test look passed.

CI runs the full suite on Linux with Node 22 and 24, with FFmpeg installed and
a numpy virtual environment available, then runs `npm run check`, `npm test`,
`npm run smoke`, and `npm pack --dry-run`. It also runs `npm run check` and
`npm run smoke` on macOS and Windows.

### Repository layout

```text
lib/index.js        tool registration and parameter schemas
lib/html/           project validation, scene audit, rendering, review, doctor, library, errors, requirement gate
skills/             agent guidance: motion-director, motion-review, motion-style
scripts/            narration, music selection, sound effects, mixing, requirement-gate CLIs (no npm dependencies)
v2/                 optional Lemo style index and developer reference tooling (not the main render path)
test/               node:test suites and acceptance fixtures
docs/               plugin schema/plan documents, English technical docs, README image
locale/             plugin-manager metadata
```

Code rules that reviewers enforce:

- **Zero runtime dependencies.** Use Node.js built-ins in package code. No npm
  packages, no remote modules, no hosted services.
- **The main path is agent-authored scenes.** Do not add scene templates,
  route directories, a demo player, or prebuilt demo content. The projects under
  `test/fixtures/acceptance/` are regression fixtures, not templates, and are
  excluded from the npm package.
- **Do not redistribute Lemo demos.** The Lemo index is a read-only style
  reference; demos are never downloaded, cached, or packaged. See
  [NOTICE.md](NOTICE.md).
- **Keep rendering deterministic.** A frame must depend only on time. Do not
  introduce clock, randomness, or network dependencies into the scene or render
  path.

## Tests and fixtures

- Tests use the built-in `node:test` runner and live in `test/`. Add coverage to
  the most relevant suite; do not add a test framework dependency.
- Tests that require external binaries must skip with an explicit reason when
  the binary is unavailable, so the rest of the suite stays meaningful.
- Rendering changes should be verified with `motion_html_frames` and
  `motion_html_render` against an acceptance fixture or your own project.
  Do not commit render outputs (`out/`, MP4, WAV, or frame PNGs).
- If you change a fixture, keep it a valid project: contiguous scene starts,
  the sum of durations equal to the project duration within one frame, and
  existing scene sources.

## Documentation

- **User-facing behavior** changes: update both [README.md](README.md) and
  [README.zh.md](README.zh.md).
- **Project, plan, scene, and audio schema** changes: update
  [docs/plugin/SCHEMA.md](docs/plugin/SCHEMA.md) and keep the
  [docs index](docs/README.md) accurate.
- **Module boundaries and pipelines**: update [ARCHITECTURE.md](ARCHITECTURE.md).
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
- **No manual release notes.** Do not edit [CHANGELOG.md](CHANGELOG.md), do not
  add release-note files, and do not bump the version in `package.json`. The
  release automation generates the changelog and GitHub release notes from
  conventional commits and publishes from a tag (see
  [VERSIONING.md](VERSIONING.md) and [docs/RELEASE.md](docs/RELEASE.md)).
- **Do not commit generated or local artifacts**: `out/`, `*.mp4`, `*.wav`,
  frame PNGs, `dsh-motion-projects/`, `.dsh-motion/`, `__pycache__/`.
- Add or update tests for behavior changes; explain any test that was skipped
  and why.
- Update the documentation in the same pull request.
- Keep public contracts backward-compatible where possible. Breaking changes
  need an agreed issue and maintainer approval first.

Every pull request requires review from the maintainer listed in
[MAINTAINERS.md](MAINTAINERS.md); `.github/CODEOWNERS` records review
ownership. Reviews are best effort, and CI must pass before merge.

## Releases

Releases are tag-driven and automated. The maintainer creates the release tag;
the release workflow verifies that the tag matches `package.json`, publishes to
npm through Trusted Publishing (OIDC, no long-lived token), generates the
changelog and release notes from conventional commits, and commits the updated
changelog back to `main`. Contributors do not create tags, publish packages, or
write release notes. The policy is in [VERSIONING.md](VERSIONING.md) and the
procedure is in [docs/RELEASE.md](docs/RELEASE.md).

## License

`dsh-motion` is released under the [MIT License](LICENSE). No CLA or DCO
sign-off is required: by submitting a pull request you agree that your
contribution is licensed under the MIT License. Third-party components keep
their own terms; see [NOTICE.md](NOTICE.md).
