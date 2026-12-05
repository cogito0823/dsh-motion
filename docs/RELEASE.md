# Release guide

How `dsh-motion` is released. The short version: **bump the version, commit,
push the tag — the tag-driven workflow publishes to npm, generates the release
notes from git history, creates the GitHub Release, and commits the regenerated
`CHANGELOG.md` back to `main`.** There are no hand-written release notes.

- Versioning rules: [`../VERSIONING.md`](../VERSIONING.md).
- Runtime matrix for a release: [`COMPATIBILITY.md`](COMPATIBILITY.md).
- Generated history: [`../CHANGELOG.md`](../CHANGELOG.md).
- Workflow: [`.github/workflows/release.yml`](../.github/workflows/release.yml).

## How a release works

```text
main green
  → decide version (VERSIONING.md)
  → bump package.json version, commit "chore(release): vX.Y.Z"
  → push the commit to main
  → push tag vX.Y.Z
        │
        ▼  .github/workflows/release.yml (only triggers on v* tags)
  syntax/smoke + tag==package.json preflight
  → stage generated CHANGELOG.md for the tarball
  → npm publish (Trusted Publishing / OIDC, provenance; skipped if the version
    is already on npm, which makes recovery runs safe)
  → generate release notes for vX.Y.Z from git history
  → create or update the GitHub Release from those notes (--notes-file)
  → commit the regenerated CHANGELOG.md back to main (best effort)
```

There are no release branches, no manual changelog entries, and no npm tokens
in GitHub secrets. The workflow filename and its `v*` tag trigger are fixed:
the npm Trusted Publisher entry is bound to `.github/workflows/release.yml`.

## One-time setup (maintainers)

- **npm Trusted Publishing** is configured on npmjs.com for `dsh-motion`:
  publisher = GitHub Actions, repository `cogito0823/dsh-motion`, workflow
  `release.yml`. No `NPM_TOKEN` secret should exist; the workflow writes with
  OIDC (`id-token: write`) and tooling requires npm >= 11.5.1, so the workflow
  upgrades npm before publishing.
- **GitHub Actions permissions**: the workflow requests `contents: write` to
  create the GitHub Release and push the changelog commit, and `id-token: write`
  for OIDC.
- **Branch protection caveat**: the changelog commit is pushed to `main` by
  `github-actions[bot]` using `GITHUB_TOKEN`. If `main` is protected against
  that actor, the push is rejected: the release still succeeds (the step warns
  and never fails the run), but `CHANGELOG.md` on `main` stays behind until a
  maintainer pushes it manually (see "Recovering a failed release"). Allow the
  bot to bypass the rule if you want the automated commit.
- **Local tools**: git, Node >= 22, npm, and optionally the GitHub CLI (`gh`).
  No Chrome/FFmpeg are needed just to tag; they are needed for a full local
  test run.

## Version decision

Pick the bump from the change content, per [`../VERSIONING.md`](../VERSIONING.md):

- breaking change (marked `!` / `BREAKING CHANGE:`) → **MINOR** while 0.x (for
  example `0.12.0` → `0.13.0`);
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
npm run check          # syntax checks for entries, scripts, render modules
npm test               # node:test suites (audio tests need Python + numpy; without them they skip with a reason — see COMPATIBILITY)
npm run smoke          # package/directory contract
npm run check:docs     # Markdown local links + heading anchors
npm run check:package  # package metadata / npm description length / pack list
npm pack --dry-run     # inspect the published file list
```

For a render or audio change, also run the acceptance fixture through
`motion_html_frames` / `motion_html_render` / `motion_audio_mix` in a DSH
session on a machine with Chrome + FFmpeg (audio additionally needs Python +
numpy). CI already renders when a browser is available; a local sample catches
what a skipped CI assertion would hide.

### 3. Review the generated notes before tagging

The GitHub Release body is generated for the tagged range; preview the same
range from the pre-tag `HEAD`:

```bash
PREV=$(git describe --tags --abbrev=0)
node scripts/changelog.mjs --from "$PREV" --to HEAD --notes /tmp/release-notes-preview.md
cat /tmp/release-notes-preview.md
```

- The output should contain only user-facing changes, grouped as
  `### Features`, `### Bug Fixes`, `### Breaking Changes`, etc., with short
  commit hashes.
- If something is missing or misclassified, fix the commit message (rebase /
  amend) and re-run. Do not hand-write notes — they would be discarded.
- Optionally preview the full file:
  `node scripts/changelog.mjs --output /tmp/CHANGELOG.preview.md`.

### 4. Metadata preflight

The workflow automatically fails when the tag and `package.json` disagree, but
catch it locally first:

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
[`COMPATIBILITY.md`](COMPATIBILITY.md), breaking changes in
[`../CHANGELOG.md`](../CHANGELOG.md) (generated) and the release notes.

### 5. Bump, commit, tag

Bump `version` in `package.json` (and update a tracked lockfile with
`npm install --package-lock-only` if the repository tracks one). Either edit it
directly, or let npm do it without making a commit/tag:

```bash
VERSION=<x.y.z>
npm version "$VERSION" --no-git-tag-version   # or edit package.json by hand
node -p "require('./package.json').version"   # must print $VERSION
git add package.json
git commit -m "chore(release): v$VERSION"
git push origin main
git tag -a "v$VERSION" -m "v$VERSION"
git push origin "v$VERSION"
```

Use an annotated tag (`-a`); the tag name **must** be `v<version>` (for example
`v0.13.6`). The `chore(release)` commit is excluded from generated notes and
the release commit itself must not contain feature changes.

Do **not** commit a hand-generated `CHANGELOG.md` in the release commit: the
workflow regenerates it for the tag and commits it to `main` after publishing
(it also stages it before `npm publish` so the published tarball contains the
current section).

Pushing the tag starts the release workflow. Pushing `main` first is
recommended so the tag commit is already on the branch the workflow wants to
update.

### 6. Watch the workflow

```bash
gh run list --workflow=release.yml --limit 3
gh run watch <run-id>
```

Expected steps: syntax/smoke → tag/package version check → stage changelog →
already-published check → npm publish (OIDC) → generate notes → create/update
GitHub Release → commit `CHANGELOG.md` to `main` (best effort).

### 7. Post-publish verification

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

# CHANGELOG.md on main has the new section and the workflow's commit
git fetch origin main
git log -1 --oneline origin/main -- CHANGELOG.md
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

### 8. After the release (only when the policy/environment changed)

- [ ] New MINOR line? Update the support table in
      [`../VERSIONING.md`](../VERSIONING.md) (current line supported, previous
      line critical-fixes window, older unsupported) and the "last supported
      minor" row.
- [ ] Environment changed for this release (new Node/Chrome/FFmpeg/Python,
      new platform tested)? Update [`COMPATIBILITY.md`](COMPATIBILITY.md)
      "last verified" date and the tested matrix — distinguish tested from
      expected; do not promote rows without a run.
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
node scripts/changelog.mjs --output CHANGELOG.md               # full CHANGELOG.md
node scripts/changelog.mjs --version v0.13.5 --notes /tmp/notes.md   # release notes for one tag
node scripts/changelog.mjs --unreleased                         # next release preview
node scripts/changelog.mjs --from v0.13.0 --to HEAD --notes /tmp/notes.md
node scripts/changelog.mjs --version v0.13.5                    # print one version section
node scripts/changelog.mjs --help
```

`--version` accepts `v0.13.5` or `0.13.5`. The release workflow calls
`--version "$GITHUB_REF_NAME" --notes release-notes.md` and passes that file to
`gh release create`/`gh release edit` with `--notes-file` (never
`--generate-notes`), so release notes never depend on GitHub's PR-only view.

## Recovering a failed release

The workflow is a single job. If it fails **before** the `npm publish` step,
nothing was published: fix the problem and re-run the workflow ("Re-run all
jobs" or `gh run rerun <run-id>`). The publish step is guarded by the
already-published check, so re-running an already-published version is safe —
the publish step is skipped and the remaining steps run.

If a step **after** `npm publish` fails, the package is out but release notes,
the GitHub Release, and/or the `CHANGELOG.md` commit may be missing. Do **not**
publish a new version just to fix the automation; complete the generated steps
locally:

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

# 3. Regenerate and commit the changelog (only CHANGELOG.md)
node scripts/changelog.mjs --output CHANGELOG.md
git add CHANGELOG.md
git commit -m "chore(changelog): update for $TAG [skip ci]" -- CHANGELOG.md
git push origin HEAD:main
```

If the changelog step warned that the push to `main` failed, the same three
steps fix the changelog (or a maintainer with bypass rights pushes the commit).

Other notes:

- **Do not** re-run a workflow whose publish step already succeeded *if* the
  already-published guard is removed in the future; as configured now, a re-run
  is safe because the publish step is skipped when the version exists.
- A failed FFmpeg/npm install or a `prepack` test failure before publish leaves
  nothing on npm; re-run after fixing.
- If the `Generate release notes` step fails, the release is not created. Use
  the manual recovery above; if the script itself is broken, fix it in a normal
  commit (not a release tag) and re-run the failed workflow (publish will be
  skipped).

## Rollback, deprecate, unpublish

Published npm versions are immutable. Prefer **deprecate + forward fix** over
removal.

### Deprecate a bad version (preferred)

```bash
npm deprecate dsh-motion@<bad-version> "Broken release; use <new-version> (reason)"
# remove the deprecation later:
npm deprecate dsh-motion@<bad-version> ""
```

Deprecation keeps the tarball installable (existing lockfiles keep working) but
shows a warning on install and on the npm page. It is the correct response to a
regression, a broken optional feature, or a wrong dependency/tool requirement.

### Unpublish (last resort)

Only for a version that must not exist at all (for example a leaked secret in
the tarball), and only within npm's unpublish window / policy — never as a
routine rollback:

```bash
npm unpublish dsh-motion@<version> --force   # if npm allows it for this version
```

Then clean up the matching GitHub Release/tag if the version should not be
referenced again:

```bash
gh release delete "v<version>" --yes
git tag -d "v<version>"
git push origin ":refs/tags/v<version>"
```

Never re-publish the same version number after an unpublish; bump to a new
version instead. If the unpublish happens after the changelog was committed,
leave history alone (a follow-up patch release is the correction); do not force
push `main`.

### GitHub Release correction

If the generated notes are wrong, fix the source commits and regenerate the
release body (or wait for the next release — the notes are not the source of
truth for the code):

```bash
node scripts/changelog.mjs --version "v<version>" --notes /tmp/release-notes.md
gh release edit "v<version>" --notes-file /tmp/release-notes.md
```

## Hotfix process

A hotfix is a normal PATCH release with an urgent timeline:

1. Branch from `main` (the repository uses `main` only; there are no release
   branches).
2. Fix the regression with a Conventional Commit (`fix(scope): …`) and, when
   relevant, a `BREAKING CHANGE:` footer — never hide a breaking change in a
   hotfix.
3. Run the full local verification (step 2) for the affected area. A hotfix
   still needs the normal gate: broken releases are how patches pile up.
4. Bump PATCH, commit `chore(release): vX.Y.(Z+1)`, push `main`, push the tag.
5. Deprecate the broken version with a message pointing at the fix:
   `npm deprecate dsh-motion@<bad> "use <good> (regression fixed in <good>)"`.
6. Follow the normal post-publish verification. Do not amend or reuse the bad
   version's tag.

If the regression is a security issue, coordinate disclosure per
[`../SECURITY.md`](../SECURITY.md) and keep the generated notes factual (do not
put exploit details in commit messages before disclosure).

## Workflow loops and safe automation

- `release.yml` triggers only on `v*` tags. It never triggers itself: pushes
  made with the workflow's `GITHUB_TOKEN` do not start new workflow runs, and
  the changelog commit is committed only by `release.yml` to `main`.
- CI (`ci.yml`) runs on pushes to `main` and pull requests; the bot's changelog
  commit therefore does not start an additional workflow run.
- The changelog commit message includes `[skip ci]` as an extra guard for
  external CI systems that do not share GitHub's token behavior.
- Keep the tag trigger and workflow filename unchanged: npm Trusted Publishing
  validates both.

## Quick reference

| Task | Command |
| --- | --- |
| Preview next release notes | `node scripts/changelog.mjs --unreleased` |
| Preview notes for a tag | `node scripts/changelog.mjs --version v0.13.5 --notes /tmp/notes.md` |
| Regenerate full changelog | `node scripts/changelog.mjs --output CHANGELOG.md` |
| Verify registry publish | `npm run verify:publish -- <version>` |
| Watch release workflow | `gh run list --workflow=release.yml` |
| Fix a release body | `gh release edit "v<version>" --notes-file /tmp/notes.md` |
| Deprecate a version | `npm deprecate dsh-motion@<version> "use <newer> (reason)"` |
