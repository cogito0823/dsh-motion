# Security Policy

## Supported versions

The current minor line is fully supported, and security fixes land in the newest
release of that line. The previous minor line may receive critical fixes only,
on a best-effort basis, per the rolling support window in
[VERSIONING.md](VERSIONING.md). Older lines are unsupported.

| Version | Status |
|---|---|
| 0.14.x | :white_check_mark: Supported — current line; security fixes land in the latest release |
| 0.13.x | Critical fixes only, best effort, for its support window after 0.14.0 (see [VERSIONING.md](VERSIONING.md)) |
| 0.12.x and older | :x: Unsupported |

The project is pre-1.0; breaking changes are allowed between minor versions and
are marked in the changelog and release notes. If you are on an older line,
upgrade to the latest release before reporting. The full version policy is
documented in [VERSIONING.md](VERSIONING.md).

## Reporting a vulnerability

**Do not report security vulnerabilities in a public issue, discussion, or pull
request.** Public reports expose users before a fix is available.

Use GitHub private vulnerability reporting:

1. Open the repository's **Security** tab:
   <https://github.com/cogito0823/dsh-motion/security>
2. Choose **Report a vulnerability** (direct link:
   <https://github.com/cogito0823/dsh-motion/security/advisories/new>).
3. Describe the issue in the private advisory. The maintainer is notified and
   can reply there.

GitHub private vulnerability reporting is enabled for this repository. If the
Security tab or the direct advisory link is temporarily unavailable (for example
a GitHub incident, or an account that cannot open advisories), open a **minimal
public issue** stating only that you need a private security channel — do not
include the vulnerability, a reproduction, or affected-version details in it.
The maintainer will arrange the private route before any technical detail is
shared.

The project does not publish a contact email address, PGP key, or bug bounty;
GitHub private vulnerability reporting is the security contact. See
[SUPPORT.md](SUPPORT.md) for ordinary (non-security) support.

### What to include

- Affected `dsh-motion` version (exact, from `npm ls dsh-motion` or the plugin
  manager — not "latest" guessed from memory).
- Your environment: operating system, Node.js version, DeepSeek Harness version,
  Chrome/Chromium version, and FFmpeg/FFprobe version when relevant.
- A minimal reproduction: project files, a scene snippet, tool arguments, or a
  script. Redact anything private.
- The impact and the attack scenario: what an attacker gains, and what
  preconditions are required.
- Any suggested fix or mitigation, if you have one.

Do not include real credentials, private project content, or personal data in
the report.

## What happens next

- The maintainer acknowledges the report on a best-effort basis. This is a
  volunteer-run project without a formal response SLA.
- The report is investigated privately. If it is confirmed, a fix is prepared and
  released through the normal automated release process.
- A GitHub Security Advisory is published with the fix, and the reporter is
  credited if they want to be. Please allow reasonable time for a fix and
  release before publishing details publicly.
- There is no bug bounty program. Reports are handled by one maintainer and are
  not paid.

## Scope

### In scope

- **Plugin code**: `lib/index.js`, `lib/html/`, `scripts/` (including the
  Python helpers in `scripts/lib/`), and `v2/src/`.
- **Scene execution and isolation**: bypasses of the renderer's scene controls
  — the runtime network enforcement in the browser session (a scene page may
  reach only that project's render-server origin and local schemes; WebSocket,
  EventSource, workers, Service Worker registration, WebRTC, WebTransport and
  `sendBeacon` are disabled before page scripts run; external DNS resolution
  fails) and the static contract audit — that let an agent-authored scene load
  remote content, read local files it should not reach, escape the intended
  project boundary, or otherwise defeat isolation in a way with concrete impact.
  The static audit is a contract check, not a sandbox; a report limited to "an
  audit rule can be evaded" is not enough on its own. Also in scope: something
  that lets a scene escape the network-restricted browser session into a
  *different* origin or network path (bypassing the exact-origin allowlist, the
  disabled network APIs, or the DNS rule).
- **Path traversal**: project resolution, `scenes.json` sources, media and asset
  paths, or output paths that allow reading or writing files outside the project
  directory or the intended cache/output location.
- **Command injection**: user- or project-controlled values passed to `ffmpeg`,
  `ffprobe`, Chrome, Python, or TTS processes in a way that executes additional
  commands or arguments.
- **Approval gate integrity**: bypassing the requirement gate so that previews or
  renders run without the approvals the user was asked to give, or undetected
  tampering with the approval record.
- **Supply chain and release credentials**: the npm tarball and release workflow
  — unexpected files or lifecycle scripts in the published package, the release
  environment's OIDC/Trusted Publishing path, a release that does not match the
  tagged commit, the coverage-badge publishing branch, or a path that would let a
  pull request compromise publishing credentials. The published package has no
  runtime dependencies and no install scripts; the development-only lint/type
  dependencies are not part of the installed package.

### Out of scope

- **Third-party software**: vulnerabilities in Chrome/Chromium, FFmpeg, the
  optional `edge-tts` package, Openverse, or other local tools. Report those to
  their maintainers. This package does not bundle those binaries or dependencies;
  see [NOTICE.md](NOTICE.md).
- **The documented `--no-sandbox` launch**: headless Chrome is launched with
  `--no-sandbox` for portability in CI and containers. This is a documented
  deliberate configuration (the runtime exact-origin allowlist, disabled network
  APIs, and DNS rule are the isolation layers that ship with it), so "Chrome has
  no OS sandbox" alone is not a vulnerability report. A report still needs a concrete impact beyond that known trade-off,
  such as remote content being loaded despite the network enforcement, or scene
  code escaping the project boundary.
- **Documented network behavior**: narration through `edge-tts` sends narration
  lines to the Edge TTS service, and automatic music selection sends mood
  keywords to Openverse. This is documented in [README.md](README.md) and is a
  user choice, not a vulnerability. Reports that only restate it as a privacy
  concern are out of scope; a report that narration or project content leaks
  somewhere *undocumented* is in scope.
- **Content and output quality**: blank frames, layout or typography problems,
  aesthetic issues, missing fonts, rendering performance, or the content the
  model writes.
- **Expected local behavior**: a user choosing to render a very long or very
  large project, or to use `edge-tts`/`bgm=auto` on purpose, or fetching
  third-party style reference documents into the local cache.
- **Attacks that require control of the user's machine, browser profile, or
  GitHub account**, and social-engineering reports.
- **Issues in the example projects under `examples/`** that do not affect the
  plugin itself; report those as ordinary bugs.

## Safe harbor

Good-faith security research is welcome. When testing:

- Work only against your own machine, accounts, and projects.
- Do not access other people's data, degrade other users' service, or test
  against GitHub or npm infrastructure.
- Do not publish the details before a fix is released.
- Keep testing proportionate: a proof of concept that demonstrates the impact is
  enough; do not turn it into a sustained attack.

The maintainer will not pursue legal action for good-faith research that follows
these rules. The rules do not authorize activity that violates the law or
third-party terms of service.
