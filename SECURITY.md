# Security Policy

## Supported versions

The current minor line is fully supported, and security fixes land in the newest
release of that line. The previous minor line may receive critical fixes only,
on a best-effort basis, per the rolling support window in
[VERSIONING.md](VERSIONING.md). Older lines are unsupported.

| Version | Status |
|---|---|
| 0.13.x | :white_check_mark: Supported — current line; security fixes land in the latest release |
| 0.12.x | Critical fixes only, best effort, during its support window (see [VERSIONING.md](VERSIONING.md)) |
| 0.11.x and older | :x: Unsupported |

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

The project does not publish a contact email address; GitHub private
vulnerability reporting is the security contact. See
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
  Python helpers in `scripts/lib/`), and `v2/src/render/`.
- **Scene execution and audit**: bypasses of the scene static audit or the local
  render server that let an agent-authored scene load remote content, read local
  files it should not reach, or otherwise escape the intended project boundary.
  The audit is a contract check, not a browser sandbox; reports should show a
  concrete impact, not only that an audit rule can be evaded.
- **Path traversal**: project resolution, `scenes.json` sources, media and asset
  paths, or output paths that allow reading or writing files outside the project
  directory or the intended cache/output location.
- **Command injection**: user- or project-controlled values passed to `ffmpeg`,
  `ffprobe`, Chrome, Python, or TTS processes in a way that executes additional
  commands or arguments.
- **Approval gate integrity**: bypassing the requirement gate so that previews or
  renders run without the approvals the user was asked to give, or undetected
  tampering with the approval record.
- **Supply chain**: the npm tarball and release workflow — unexpected files or
  lifecycle scripts in the published package, a release that does not match the
  tagged commit, or a path that would let a pull request compromise Trusted
  Publishing/OIDC release credentials. The package has no runtime dependencies,
  no install scripts, and uses Node.js built-ins only.

### Out of scope

- **Third-party software**: vulnerabilities in Chrome/Chromium, FFmpeg, the
  optional `edge-tts` package, Openverse, or other local tools. Report those to
  their maintainers. This package does not bundle those binaries or dependencies;
  see [NOTICE.md](NOTICE.md).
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
  large project, or to use `edge-tts`/`bgm=auto` on purpose.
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
