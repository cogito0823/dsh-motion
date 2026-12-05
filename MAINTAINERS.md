# Maintainers

Maintainers review and merge changes, triage issues, release versions, respond to
security reports, and enforce the [Code of Conduct](CODE_OF_CONDUCT.md).
Governance, decision-making, and how maintainer status is granted are described
in [GOVERNANCE.md](GOVERNANCE.md).

## Current maintainers

| Maintainer | GitHub | Responsibilities |
|---|---|---|
| dsh-motion maintainer | [@cogito0823](https://github.com/cogito0823) | Founder and lead maintainer; final decision authority; release manager; security and code-of-conduct contact |

The project currently has one maintainer. Areas may be delegated to area owners
without granting full release authority; area ownership is recorded below.

## Areas

| Area | Primary paths | Owner |
|---|---|---|
| Plugin core and tool registration | `lib/index.js`, `lib/html/` | [@cogito0823](https://github.com/cogito0823) |
| Rendering pipeline (Chrome capture, JPEG → FFmpeg) | `lib/html/render.js`, `v2/src/render/` | [@cogito0823](https://github.com/cogito0823) |
| Project contract, requirement gate, scene audit, review | `lib/html/project.js`, `lib/html/brief-gate.js`, `lib/html/audit.js`, `lib/html/review.js`, `lib/html/errors.js`, `docs/en/SCHEMA.md` | [@cogito0823](https://github.com/cogito0823) |
| Audio, narration, music selection, and mixing | `scripts/narrate.mjs`, `scripts/music.mjs`, `scripts/bed.mjs`, `scripts/sfx.mjs`, `scripts/mix.mjs`, `scripts/lib/` | [@cogito0823](https://github.com/cogito0823) |
| Agent skills | `skills/` | [@cogito0823](https://github.com/cogito0823) |
| Documentation and examples | `README.md` (canonical English), `docs/README.zh.md` (translation), `ARCHITECTURE.md`, `docs/`, `examples/`, `market/` | [@cogito0823](https://github.com/cogito0823) |
| Release engineering, CI, and packaging | `.github/workflows/`, `package.json`, `scripts/changelog.mjs`, `scripts/coverage-report.mjs`, `eslint.config.js`, `tsconfig.json`, the `badges` branch, `locale/`, `market/` | [@cogito0823](https://github.com/cogito0823) |
| Community and governance | `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `GOVERNANCE.md`, `MAINTAINERS.md`, `ROADMAP.md`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md` | [@cogito0823](https://github.com/cogito0823) |

## Contact

- Normal questions, bug reports, and feature requests: GitHub issues (see
  [SUPPORT.md](SUPPORT.md)).
- Security vulnerabilities and code-of-conduct incidents: private reporting
  only, as described in [SECURITY.md](SECURITY.md) and
  [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Do not post them in a public issue.
- The project does not publish a contact email address.

Maintainer responses are best effort. There is no response-time SLA and no
commercial support offering.

## Becoming a maintainer

The criteria and process are described in the "Becoming a maintainer" section of
[GOVERNANCE.md](GOVERNANCE.md). Appointments, area delegations, and departures are
recorded here in the pull request that makes the change.
