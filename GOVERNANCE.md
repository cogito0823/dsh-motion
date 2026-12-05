# Governance

## Model

`dsh-motion` is a single-maintainer, **BDFL-style** project ("benevolent
dictator for life"). The project is intentionally lightweight while it is young
(`0.x`): one accountable maintainer, clear review rules, and no committees or
voting bodies.

The current maintainer is listed in [MAINTAINERS.md](MAINTAINERS.md) and owns:

- final decisions on the codebase, public contracts, and release contents;
- release authority (tags, npm publishing, release infrastructure);
- security response and code-of-conduct enforcement.

`dsh-motion` is a community plugin for DeepSeek Harness. It is not an official
DeepSeek Harness component and does not speak for the DeepSeek Harness project.

This document describes the current model. It is amended by pull request when
the model changes; the repository history is the record of those changes.

## Decision making

- **Day-to-day changes.** Open a pull request. It needs a green CI run and
  approval from the maintainer (or an area owner listed in
  [MAINTAINERS.md](MAINTAINERS.md)). `.github/CODEOWNERS` records review
  ownership. Small, clearly scoped fixes can be merged without a prior issue.
- **Lazy consensus.** Larger proposals start as an issue. If no maintainer or
  community objection is raised and the maintainer approves, the change proceeds.
  Silence is not approval for unanswered proposals; the maintainer decides.
- **Public contracts.** Tool names, parameter and result shapes, the project
  layout (`brief.json`, `plan.json`, `scenes.json`), error codes, and the MP4
  output contract are public contracts. Changing them requires an issue with the
  rationale and migration impact, maintainer sign-off, and a breaking-change
  marker where applicable.
- **Breaking changes.** Allowed while the project is `0.x`, but never silent.
  They must be marked in the conventional commit and release notes, documented in
  the changelog, and follow [VERSIONING.md](VERSIONING.md).
- **Security reports and conduct incidents.** Handled privately under
  [SECURITY.md](SECURITY.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), never
  by public discussion or vote.
- **Appeals.** If you disagree with a decision, reply in the relevant issue or
  pull request with the technical case, or contact the maintainer through the
  private route in [SUPPORT.md](SUPPORT.md) when the matter is sensitive. The
  maintainer makes the final call, but decisions can be revisited when new
  evidence is presented.

## Release authority

Only the maintainer may create release tags, publish to npm, or change release
infrastructure (including `.github/workflows/`, the `release` environment,
package metadata, the changelog tooling, and the `badges` coverage branch).
Releases are prepared through a maintainer pull request and triggered by an
annotated tag:

- the release pull request carries only the version bump and the generated
  `CHANGELOG.md` section (`node scripts/changelog.mjs --release …`);
- after merge, the maintainer pushes the annotated tag on the merged `main`
  commit;
- the release workflow waits behind a `release` environment with a 10-minute
  abort window, verifies the tag (semver, `package.json` version, tag is on
  `main`), requires the strict test gates (including audio integration), checks
  that the committed changelog equals the generated one, publishes with npm
  Trusted Publishing (OIDC, no long-lived token), and creates the GitHub Release
  from generated notes;
- no workflow commits anything back to `main`; tags are never moved.

Contributors must not bump the version, edit the generated changelog, or prepare
release notes. The policy is in [VERSIONING.md](VERSIONING.md) and the procedure
is in [docs/RELEASE.md](docs/RELEASE.md).

## Roles

| Role | How to get it | What it means |
|---|---|---|
| Reporter | Open an issue | Reports bugs, requests, or documentation problems |
| Contributor | Open a pull request | Contributes code, tests, docs, or examples accepted under [CONTRIBUTING.md](CONTRIBUTING.md) |
| Area owner | Appointed by the maintainer, listed in [MAINTAINERS.md](MAINTAINERS.md) | Reviews and steers a specific area; may be granted merge rights without full release authority |
| Maintainer | See below | Full decision, release, security, and enforcement authority |

## Becoming a maintainer

There is no application form, exam, or vote. The current maintainer grants the
role to contributors who have demonstrated all of the following over a
meaningful period:

- sustained, high-quality contributions — code, tests, documentation, or
  reviews — that show understanding of the project's contracts and constraints
  (zero runtime dependencies, deterministic rendering, no templates or copied
  demos);
- sound judgment on compatibility, security, and user-facing behavior;
- constructive, respectful collaboration consistent with the
  [Code of Conduct](CODE_OF_CONDUCT.md);
- willingness to take on review, triage, security response, and release duties.

In practice, the path is: contribute consistently, review others' work, and
discuss the role with the maintainer. A maintainer may first delegate a narrow
area (for example audio or documentation) without granting release authority.
Appointments and area changes are recorded in [MAINTAINERS.md](MAINTAINERS.md).

A maintainer may step down at any time. If a maintainer becomes inactive for an
extended period, successor arrangements are made in the repository and announced
in the release notes; access to release credentials and the npm package is
transferred by the outgoing maintainer.

## Amendments

Changes to this document are made by pull request and reviewed by the current
maintainer. Changes that affect release authority or the security policy are
called out in the release notes for the version that includes them.
