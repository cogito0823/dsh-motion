# Release guide

How `dsh-motion` is released. The short version: **prepare the release in a pull
request (version bump plus the generated changelog), merge it to `main`, then
push an annotated `vX.Y.Z` tag. The tag-driven workflow waits behind a release
environment with a 2-minute abort window, re-verifies the tag and changelog,
runs the strict test gates, publishes to npm through Trusted Publishing, and
creates the GitHub Release from generated notes. Nothing is committed back to
`main`.**

- Versioning rules, version history, and rollback policy:
  [`../VERSIONING.md`](../VERSIONING.md).
- Runtime matrix for a release: [`COMPATIBILITY.md`](COMPATIBILITY.md).
- Generated history: [`../CHANGELOG.md`](../CHANGELOG.md).
- Workflow: [`.github/workflows/release.yml`](../.github/workflows/release.yml).

## How a release works

```text
main green
  → decide version (VERSIONING.md)
  → npm ci
  → bump package.json version
  → node scripts/changelog.mjs --release vX.Y.Z --output CHANGELOG.md
  → commit both through a pull request; required checks must pass
  → merge the PR to main
  → create an annotated tag vX.Y.Z on the merged main commit
  → push the tag
        │
        ▼  .github/workflows/release.yml (only triggers on v* tags)
  wait on the `release` environment (2-minute abort window)
  → tag/semver/guard checks + tag must be on main
  → syntax/smoke, strict tests (numpy audio integration required)
  → regenerate CHANGELOG.md and fail if the committed file differs
  → npm publish (Trusted Publishing / OIDC, provenance; skipped if the version
    is already on npm, which makes recovery runs safe)
  → verify the published package
  → generate release notes for vX.Y.Z from git history
  → create (or update) the GitHub Release from those notes
```

There is no release branch, no hand-written release note, no npm token in
GitHub secrets, and **no bot commit back to `main`**. The changelog is committed
in the release pull request, so the tagged commit already contains the final
`CHANGELOG.md`; the workflow only checks that the committed file equals the
generated one.

The workflow filename, its `v*` tag trigger, and the `release` environment name
are fixed: the npm Trusted Publisher entry and the environment gate are bound to
them. The tag trigger only matches semver-looking refs (`v[0-9]*`), and the
workflow rejects a tag that is lightweight, not `vX.Y.Z`, not equal to the
`package.json` version, or not on `main`.

## One-time setup (maintainers)

- **npm Trusted Publishing** is configured on npmjs.com for `dsh-motion`:
  publisher = GitHub Actions, repository `cogito0823/dsh-motion`, workflow
  `release.yml`. No `NPM_TOKEN` secret should exist; the workflow writes with
  OIDC (`id-token: write`) and requires npm >= 11.5.1, so the workflow upgrades
  npm before publishing.
- **GitHub Actions permissions**: the workflow requests `contents: write` to
  create the GitHub Release and `id-token: write` for OIDC. It does not push
  commits.
- **`release` environment**: create an environment named `release` with a
  **wait timer of 2 minutes** and a deployment branch policy that allows **only
  tags matching `v*`** (the release workflow waits on that environment before
  any step runs). There are **no required reviewers**: GitHub does not let
  a maintainer approve their own deployment, and this project has a single
  maintainer. The wait timer is the safeguard — it is a 2-minute abort window
  between pushing the tag and anything being published, during which the run can
  be cancelled from the Actions UI.
- **Branch protection / required checks** on `main`: the release pull request
  must pass the required jobs — `test (node 22)`, `test (node 24)`, `quality`,
  `docs`, `package`, `coverage (node 22)`, and `CodeQL`. The `check+smoke (macos-latest)`
  and `check+smoke (windows-latest)` jobs are informational, not required.
- **Local tools**: git, Node >= 22, npm, and optionally the GitHub CLI (`gh`).
  Chrome/FFmpeg are needed for a full local test run, not for tagging.

## Version decision

Pick the bump from the change content, per [`../VERSIONING.md`](../VERSIONING.md):

- breaking change (marked `!` / `BREAKING CHANGE:`) → **MINOR** while 0.x (for
  example `0.13.0` → `0.14.0`);
- backward-compatible feature → MINOR;
- backward-compatible fix/perf/docs/CI → PATCH;
- never reuse a published version; never publish a "replace" for a version
  that already exists.

Inspect what would go into the release:

```bash
git fetch --tags --prune
git describe --tags --abbrev=0                     # latest reachable tag
git log --oneline "$(git describe --tags --abbrev=0)..HEAD"
```

Every commit in that range is a candidate changelog entry: **commit messages
are the release notes**, so fix/reword them (amend/rebase) *before* tagging if
they do not describe user-facing changes accurately. Release bookkeeping
commits (`chore(release): …`, `chore(changelog): …`) are omitted automatically.

## Release checklist

Run from a clean, up-to-date `main` checkout.

### 1. Preconditions

- [ ] `git switch main && git pull --ff-only` — no local changes other than
      intentionally untracked files.
- [ ] CI on `main` is green (`.github/workflows/ci.yml`).
- [ ] Decide the version (above) and confirm the tag does not exist:
      `git tag --list "v<version>"`.

### 2. Full local verification

```bash
npm ci                 # dev tooling: lint, type check, coverage helper
npm run check          # syntax checks for entries, scripts, render modules
npm run lint           # eslint .
npm run typecheck      # tsc -p tsconfig.json (allowJs + checkJs, no emit)
npm test               # node:test suites
npm run test:coverage  # coverage report; CI enforces the line-coverage threshold (COVERAGE_MIN)
npm run smoke          # package/directory contract
npm run check:docs     # Markdown local links + heading anchors
npm run check:examples # validate every examples/<name>/ project
npm run check:package  # package metadata / npm description length / pack list
npm pack --dry-run     # inspect the published file list
```

Audio integration tests normally skip with an explicit reason when Python +
numpy are unavailable. CI and the **release workflow treat a skip as a failure**
(`MOTION_REQUIRE_INTEGRATION=1`), and this project's rule is that a release is
never cut from a run where audio integration was skipped — run it locally with
`MOTION_TTS_PYTHON` pointed at an interpreter that has numpy.

For a render or audio change, also run the acceptance fixture through
`motion_html_frames` / `motion_html_render` / `motion_audio_mix` in a DSH
session on a machine with Chrome + FFmpeg.

### 3. Generate the changelog for the release

The changelog section for the new version must exist in the release commit. Do
not wait for the workflow to generate it — it does not commit anything back.

```bash
VERSION=<x.y.z>
node scripts/changelog.mjs --release "v$VERSION" --output CHANGELOG.md
```

`--release <tag>` writes the full `CHANGELOG.md` **plus a synthetic section for
that tag** computed from `git log <previous-tag>..HEAD` (the section date is the
`HEAD` commit date). The tag does not need to exist yet — that is the point: the
section is committed before tagging.

Review the diff of `CHANGELOG.md`; the newest section must describe the release
and must not contain bookkeeping commits. If entries are missing or
misclassified, fix the commit messages (rebase/amend) and regenerate. Do not
hand-write or hand-edit entries — the workflow compares the committed file
against its own output and fails on any difference.

### 4. Metadata preflight

```bash
VERSION=<x.y.z>
node -p "require('./package.json').version"                  # must equal $VERSION
node -p "require('./package.json').engines.node"             # must stay >=22
node -p "require('./package.json').description.length"       # must be <=255 (npm truncates at 255)
git tag --list "v$VERSION"                                   # must be empty
npm view "dsh-motion@$VERSION" version                        # must be 404 (not published yet)
npm view dsh-motion dist-tags --json                         # latest must be the current release
npm run check:package                                        # metadata + tarball contents
```

Also confirm the release does not accidentally raise the supported environment
without documenting it: Node/Chrome/FFmpeg/Python changes belong in
[`COMPATIBILITY.md`](COMPATIBILITY.md), breaking changes in the generated
[`../CHANGELOG.md`](../CHANGELOG.md) and the release notes.

### 5. Commit the release preparation through a pull request

Bump `version` in `package.json` (and refresh a tracked lockfile with
`npm install --package-lock-only` if the repository tracks one). Either edit it
directly or use npm without letting it commit/tag:

```bash
VERSION=<x.y.z>
npm version "$VERSION" --no-git-tag-version   # or edit package.json by hand
node -p "require('./package.json').version"   # must print $VERSION
node scripts/changelog.mjs --release "v$VERSION" --output CHANGELOG.md
git add package.json package-lock.json CHANGELOG.md
git commit -m "chore(release): v$VERSION"
```

Push the branch and open a pull request. The release PR is the only kind of PR
allowed to bump the version and edit `CHANGELOG.md`; it should contain nothing
else. Wait for all required checks to pass, then merge it to `main`.

### 6. Tag the merged commit

```bash
git switch main && git pull --ff-only        # the merge commit / squashed commit
git tag -a "v$VERSION" -m "v$VERSION"
git push origin "v$VERSION"
```

Use an annotated tag (`-a`); lightweight tags are rejected. The tag name
**must** be `v<version>` (for example `v0.14.0`), it must equal the
`package.json` version, and it must point at a commit on `main` — the workflow
verifies that the tagged commit is an ancestor of `origin/main` and refuses to
publish otherwise. **Tags are never moved**: if the tag is wrong and nothing has been
published, stop the workflow (cancel during the environment window), delete the
unused tag, fix, and tag again. Once a release has been published, the tag is
permanent.

### 7. Watch the workflow and the environment gate

```bash
gh run list --workflow=release.yml --limit 3
gh run watch <run-id>
```

The run pauses on the `release` environment for **2 minutes** before publishing.
Use that window to abort (`gh run cancel <run-id>` or *Cancel workflow* in the
Actions UI) if the tag or changelog is wrong. Expected steps after the gate:
guards (semver tag name, annotated tag, `package.json` match, tag commit on
`main`) → FFmpeg/numpy install and `npm ci` → quality gate (`check`, `lint`,
`typecheck`, `check:docs`, `check:package`, `smoke`) → verify the committed
`CHANGELOG.md` equals the generated one → strict tests (numpy audio integration
enforced, skips are failures) → already-published check → npm publish (OIDC,
`--ignore-scripts` because the full prepack gate already ran) → registry
verification → generated release notes → create/update GitHub Release.

### 8. Post-publish verification

Do not consider the release done until these pass:

```bash
VERSION=<x.y.z>

# Registry: version exists, is `latest`, description matches package.json
npm view dsh-motion version
npm view dsh-motion dist-tags --json
npm view "dsh-motion@$VERSION" version dist.tarball description
npm run verify:publish -- "$VERSION"        # polls the registry (version, description, latest, fileCount)

# Provenance / signatures (Trusted Publishing): from a scratch directory
mkdir -p /tmp/dsh-motion-verify && cd /tmp/dsh-motion-verify
npm init -y >/dev/null
npm install --ignore-scripts "dsh-motion@$VERSION"
npm audit signatures

# GitHub Release body equals the generated notes, not a placeholder
gh release view "v$VERSION" --json tagName,title,body
gh release view "v$VERSION" --json body --jq .body | head -30

# The tagged commit's CHANGELOG.md contains the release section, and main has it too
git fetch origin main --tags
git show "v$VERSION:CHANGELOG.md" | head -40
git show origin/main:CHANGELOG.md | head -40
```

Then a human smoke test in a disposable DSH profile:

```bash
dsh plugin --profile <test-profile> add "dsh-motion@$VERSION"
# open a new session (the tool list is built at session start) and run motion_doctor
```

Confirm `motion_doctor` reports the new version and a ready picture pipeline.
A published package with a broken plugin entry is not a successful release even
if npm and GitHub are green.

### 9. After the release (only when the policy/environment changed)

- [ ] New MINOR line? Update the support table in
      [`../VERSIONING.md`](../VERSIONING.md) (current line supported, previous
      line critical-fixes window, older unsupported) in the release PR or a
      follow-up documentation PR.
- [ ] Environment changed for this release (new Node/Chrome/FFmpeg/Python,
      new platform tested)? Update [`COMPATIBILITY.md`](COMPATIBILITY.md)
      "last verified" date and the tested matrix — distinguish tested from
      expected; do not promote rows without a run.
- [ ] Check the coverage badge still renders
      (`https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cogito0823/dsh-motion/badges/coverage.json`);
      the separate `coverage badge` job updates the `badges` branch on pushes to
      `main`.
- [ ] Do not edit `CHANGELOG.md` or the GitHub Release body by hand; fix the
      source commits and let the generator handle the next release.

## Generated changelog and release notes

[`../CHANGELOG.md`](../CHANGELOG.md) and the GitHub Release body are produced by
[`../scripts/changelog.mjs`](../scripts/changelog.mjs) from
[Conventional Commits](https://www.conventionalcommits.org/). The script has no
dependencies and uses only `git log`/`git tag`.

What it does:

- splits history per semver tag: each version's section is the range from the
  previous tag to that tag (the first tag includes the history up to it);
- groups commits as `feat → Features`, `fix → Bug Fixes`, `perf → Performance`,
  `refactor → Refactoring`, `docs → Documentation`, `test → Tests`,
  `build → Build System`, `ci → Continuous Integration`, `chore → Chores`,
  `revert → Reverts`; `!` or a `BREAKING CHANGE:` footer goes to
  `Breaking Changes`; unknown/non-conventional commits go to `Other Changes`;
- includes the short commit hash in every entry and ignores merge commits;
- omits release bookkeeping (`chore(release): …`, `chore(changelog): …`) so the
  notes describe user-facing work only.

Commands:

```bash
node scripts/changelog.mjs --release v0.14.0 --output CHANGELOG.md   # prep: full file + section for an untagged version
node scripts/changelog.mjs --output CHANGELOG.md                     # regenerate the full file from existing tags
node scripts/changelog.mjs --version v0.14.0 --notes /tmp/notes.md   # GitHub Release notes for a tag
node scripts/changelog.mjs --unreleased                              # next release preview
node scripts/changelog.mjs --from v0.13.6 --to HEAD --notes /tmp/notes.md
node scripts/changelog.mjs --version v0.13.6                         # print one version section
node scripts/changelog.mjs --help
```

`--version` accepts `v0.14.0` or `0.14.0`. The release workflow calls
`--version "$GITHUB_REF_NAME" --notes release-notes.md` and passes that file to
`gh release create`/`gh release edit` with `--notes-file` (never
`--generate-notes`), so release notes never depend on GitHub's PR-only view.
The maintainer runs `--release "$VERSION_TAG"` (for example
`--release v0.14.0`) in the release pull request; after the tag exists, the
workflow reruns `--output CHANGELOG.md` and requires the committed file to be
byte-identical (a version whose tag already exists is rejected by `--release`).

## Recovering a failed release

The workflow is a single job and is safe to re-run: the publish step is guarded
by an already-published check, so a re-run never publishes twice.

- **Failed or aborted during the environment wait / before `npm publish`:**
  nothing was published. Fix the problem, then re-run the workflow ("Re-run all
  jobs" or `gh run rerun <run-id>`). If the tag itself pointed at the wrong
  commit, cancel the run, delete the unused tag, fix, and tag again.
- **Failed after `npm publish`:** the package is out, but release notes, the
  GitHub Release, or registry verification may be incomplete. **Do not publish
  a new version just to fix the automation.** Re-run the failed workflow — the
  publish step is skipped and the remaining steps run. If the workflow cannot
  finish, complete the generated steps locally:

```bash
VERSION=<x.y.z>
TAG="v$VERSION"

# 1. Generate the same notes the workflow would have produced
git fetch --tags --prune
node scripts/changelog.mjs --version "$TAG" --notes /tmp/release-notes.md
cat /tmp/release-notes.md

# 2. Create or update the GitHub Release from the generated notes
if gh release view "$TAG" >/dev/null 2>&1; then
  gh release edit "$TAG" --title "dsh-motion $VERSION" --notes-file /tmp/release-notes.md
else
  gh release create "$TAG" --title "dsh-motion $VERSION" --notes-file /tmp/release-notes.md
fi

# 3. Verify the registry and the tagged changelog
node scripts/verify-publish.mjs "$VERSION" --timeout=240
git show "$TAG:CHANGELOG.md" | head -40
```

- **The changelog check failed because committed ≠ generated:** fix the release
  commit and regenerate (`--release` before tagging), or, if the release was
  already published, open a follow-up documentation PR that updates
  `CHANGELOG.md`; do not move the tag and do not force-push `main`.
- **A failed FFmpeg/npm install or a strict-test failure before publish** leaves
  nothing on npm; fix and re-run.
- If the *code* released is wrong after a successful publish, see
  [Rollback, deprecate, and yank policy](../VERSIONING.md#rollback-deprecate-and-yank-policy):
  deprecate the version and ship a PATCH.

## Rollback, deprecate, unpublish

The policy is in [`../VERSIONING.md`](../VERSIONING.md#rollback-deprecate-and-yank-policy).
In short:

- **Deprecate, then fix forward** — keeps lockfiles working and warns new
  installs:
  `npm deprecate dsh-motion@<bad-version> "Broken release; use <new-version> (reason)"`.
- **Never unpublish as a routine rollback.** Unpublish is a last resort (leaked
  secret, malware) within npm's policy window; the version number is still never
  reused.
- **Never move or delete a published tag**, and never force-push `main`.
- **Dist-tags:** the workflow publishes to `latest`; moving `latest` backwards is
  an emergency-only action, recorded in the next release's notes.

## Hotfix process

A hotfix is a normal PATCH release with an urgent timeline:

1. Branch from `main` (the repository uses `main` only; there are no release
   branches).
2. Fix the regression with a Conventional Commit (`fix(scope): …`) and, when
   relevant, a `BREAKING CHANGE:` footer — never hide a breaking change in a
   hotfix.
3. Run the full local verification (step 2) for the affected area, including
   lint/type-check and the coverage gate. A hotfix still needs the normal gate.
4. Prepare the release PR (PATCH bump + `--release vX.Y.(Z+1)` changelog), merge,
   and tag the merged commit.
5. Deprecate the broken version with a message pointing at the fix:
   `npm deprecate dsh-motion@<bad> "use <good> (regression fixed in <good>)"`.
6. Follow the normal post-publish verification. Do not amend or reuse the bad
   version's tag.

If the regression is a security issue, coordinate disclosure per
[`../SECURITY.md`](../SECURITY.md) and keep the generated notes factual (do not
put exploit details in commit messages before disclosure).

## Workflow loops and safe automation

- `release.yml` triggers only on `v*` tags (the trigger pattern is `v[0-9]*`, so
  only semver-looking tags start a run). It never triggers itself, and it does
  not push a changelog commit to `main` — the release PR carries the changelog,
  so no bot commit or `[skip ci]` workaround is involved.
- CI (`ci.yml`) runs on pushes to `main` and pull requests, plus a weekly
  scheduled run; tag pushes are handled by `release.yml`.
- Keep the tag trigger, workflow filename, and `release` environment name
  unchanged: npm Trusted Publishing and the environment gate are bound to them.

## Quick reference

| Task | Command |
| --- | --- |
| Preview next release notes | `node scripts/changelog.mjs --unreleased` |
| Generate the release section before tagging | `node scripts/changelog.mjs --release vX.Y.Z --output CHANGELOG.md` |
| Preview notes for a tag | `node scripts/changelog.mjs --version vX.Y.Z --notes /tmp/notes.md` |
| Regenerate full changelog | `node scripts/changelog.mjs --output CHANGELOG.md` |
| Verify registry publish | `npm run verify:publish -- <version>` |
| Watch release workflow | `gh run list --workflow=release.yml` |
| Fix a release body | `gh release edit "v<version>" --notes-file /tmp/notes.md` |
| Deprecate a version | `npm deprecate dsh-motion@<version> "use <newer> (reason)"` |
