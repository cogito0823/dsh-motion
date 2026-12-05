#!/usr/bin/env node
/**
 * Changelog / GitHub release-notes generator for dsh-motion.
 *
 * Node built-ins only. Reads `git log` (Conventional Commits), groups commits
 * into Markdown sections, and can render:
 *   - the full CHANGELOG.md across every `v*` semver tag;
 *   - the section for one released version (`--version v0.13.5`);
 *   - an arbitrary git range (`--from <ref> --to <ref>`);
 *   - the unreleased section since the latest tag (`--unreleased`);
 *   - the full changelog with an upcoming release's section, generated before
 *     the tag exists (`--release vX.Y.Z`);
 *   - GitHub release-notes files for any of the single-range modes (`--notes <file>`).
 *
 * The release workflow (.github/workflows/release.yml) uses this script, so
 * release notes are always derived from git history — never hand-written.
 *
 * What is parsed:
 *   type(scope)!: subject          e.g. feat(audio): add ducking
 *   BREAKING CHANGE: description   commit body footer (also BREAKING-CHANGE:)
 *   Types: feat, fix, docs, refactor, perf, test, build, ci, chore, revert.
 *   Unknown conventional types and non-conventional subjects go to "Other Changes".
 *
 * What is skipped on purpose:
 *   - merge commits (git log --no-merges);
 *   - release bookkeeping commits: chore(release): ..., chore: release X.Y.Z;
 *   - changelog bookkeeping commits produced by the release workflow:
 *     chore(changelog): ...
 *   They only bump metadata / regenerate this file and would otherwise appear
 *   in every later release's notes.
 *
 * Usage:
 *   node scripts/changelog.mjs --output CHANGELOG.md
 *   node scripts/changelog.mjs --version v0.13.5 --notes /tmp/release-notes.md
 *   node scripts/changelog.mjs --from v0.13.0 --to HEAD --notes /tmp/notes.md
 *   node scripts/changelog.mjs --unreleased
 *
 * Exit codes: 0 = success (including empty ranges), 1 = bad usage / git error.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** `v1.2.3`, `1.2.3`, and prereleases such as `v1.2.3-rc.1` are valid tags. */
const TAG_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/**
 * Tagged versions that were never published to npm. Their history entry stays
 * (the tag exists), but the changelog must say so instead of looking shippable.
 * Keep this list in sync with VERSIONING.md "version history: gaps and jumps".
 */
const UNPUBLISHED_VERSIONS = new Map([
  ['0.11.8', 'The tag is kept for history, but the release run was cancelled: this version was never published to npm, and 0.12.0 superseded it.'],
])
const COMMIT_FORMAT = `${['%H', '%h', '%aI', '%s', '%b'].join('%x1f')}%x1e`
const RECORD_SEP = '\x1e'
const FIELD_SEP = '\x1f'

/** Conventional commit types that are recognised explicitly. */
const KNOWN_TYPES = new Set(['feat', 'fix', 'docs', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'])

/** Section key -> Markdown heading, in rendering order. `breaking` is synthesized. */
const SECTION_TITLES = {
  breaking: 'Breaking Changes',
  feat: 'Features',
  fix: 'Bug Fixes',
  perf: 'Performance',
  revert: 'Reverts',
  refactor: 'Refactoring',
  docs: 'Documentation',
  test: 'Tests',
  build: 'Build System',
  ci: 'Continuous Integration',
  chore: 'Chores',
  other: 'Other Changes',
}
const SECTION_ORDER = Object.keys(SECTION_TITLES)

/** `type(scope)?(!)?: subject` (git subjects are single-line). */
const SUBJECT_PATTERN = /^([a-z][a-z0-9-]*)(?:\(([^()]*)\))?(!)?:\s+(.+)$/i

function fail(message) {
  throw new Error(message)
}

function warn(message) {
  process.stderr.write(`changelog: ${message}\n`)
}

/* -------------------------------------------------------------------------- */
/* git helpers                                                                */
/* -------------------------------------------------------------------------- */

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    }).trim()
  } catch (error) {
    const stderr = String(error?.stderr ?? '').trim()
    fail(`git ${args.join(' ')} failed${stderr ? `: ${stderr}` : ''}`)
  }
}

function gitMaybe(args) {
  try {
    return git(args)
  } catch {
    return null
  }
}

function isAncestor(ancestor, descendant) {
  return spawnSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], { cwd: ROOT }).status === 0
}

function resolveRev(ref) {
  const sha = gitMaybe(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
  if (!sha) fail(`Unknown git ref: ${ref}`)
  return sha
}

function commitDate(ref) {
  return gitMaybe(['log', '-1', '--format=%ad', '--date=short', ref]) ?? ''
}

/**
 * Read commits for a range (`from..to`) or a single ref (all ancestors).
 * @param {string|null} range
 * @returns {{hash: string, shortHash: string, date: string, subject: string, body: string}[]}
 */
function readCommits(range) {
  const args = ['log', '--no-merges', `--format=${COMMIT_FORMAT}`]
  if (range) args.push(range)
  const output = git(args)
  if (!output) return []

  return output
    .split(RECORD_SEP)
    .map((record) => record.replace(/^\n+/, '').trimEnd())
    .filter(Boolean)
    .map((record) => {
      const fields = record.split(FIELD_SEP)
      const [hash = '', shortHash = '', date = '', subject = ''] = fields
      return {
        hash,
        shortHash,
        date,
        subject,
        body: fields.slice(4).join(FIELD_SEP),
      }
    })
}

/* -------------------------------------------------------------------------- */
/* version tags                                                               */
/* -------------------------------------------------------------------------- */

function compareVersions(a, b) {
  for (const part of ['major', 'minor', 'patch']) {
    if (a[part] !== b[part]) return a[part] - b[part]
  }
  const aPre = a.prerelease
  const bPre = b.prerelease
  if (aPre === bPre) return 0
  // A release outranks any prerelease of the same version (semver §11.3).
  if (aPre === null) return 1
  if (bPre === null) return -1
  const aParts = aPre.split('.')
  const bParts = bPre.split('.')
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const aPart = aParts[i]
    const bPart = bParts[i]
    if (aPart === undefined) return -1
    if (bPart === undefined) return 1
    const aNum = /^\d+$/.test(aPart)
    const bNum = /^\d+$/.test(bPart)
    if (aNum && bNum) {
      if (Number(aPart) !== Number(bPart)) return Number(aPart) - Number(bPart)
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1
    } else if (aPart !== bPart) {
      return aPart < bPart ? -1 : 1
    }
  }
  return 0
}

/**
 * Every semver-looking tag, resolved to its commit, sorted ascending.
 * @returns {{tag: string, version: string, commit: string, date: string,
 *            major: number, minor: number, patch: number, prerelease: string|null}[]}
 */
function listTags() {
  const names = git(['tag', '--list']).split('\n').filter(Boolean)
  const byVersion = new Map()

  for (const name of names) {
    const match = name.match(TAG_PATTERN)
    if (!match) continue
    const [, major, minor, patch, prerelease = null] = match
    const version = `${Number(major)}.${Number(minor)}.${Number(patch)}${prerelease ? `-${prerelease}` : ''}`
    if (byVersion.has(version)) continue // duplicate tag spellings (v1.0.0 / 1.0.0): keep the first
    const commit = gitMaybe(['rev-parse', '--verify', '--quiet', `refs/tags/${name}^{commit}`])
    if (!commit) {
      warn(`tag ${name} does not point to a commit; skipped`)
      continue
    }
    byVersion.set(version, {
      tag: name,
      version,
      commit,
      date: commitDate(commit),
      major: Number(major),
      minor: Number(minor),
      patch: Number(patch),
      prerelease,
    })
  }

  return [...byVersion.values()].sort(compareVersions)
}

function findTag(tags, wanted) {
  const normalized = String(wanted).trim()
  const direct = tags.find((tag) => tag.tag === normalized || tag.version === normalized)
  if (direct) return direct
  const numeric = normalized.replace(/^v/, '')
  return tags.find((tag) => tag.version === numeric) ?? null
}

/* -------------------------------------------------------------------------- */
/* conventional commit parsing                                                */
/* -------------------------------------------------------------------------- */

/**
 * @param {string} subject
 * @returns {null | {type: string, scope: string|null, bang: boolean, subject: string}}
 */
function parseSubject(subject) {
  const match = subject.match(SUBJECT_PATTERN)
  if (!match) return null
  return {
    type: match[1].toLowerCase(),
    scope: match[2] ? match[2].trim() : null,
    bang: Boolean(match[3]),
    subject: match[4].trim(),
  }
}

/** First `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer in the body, single-line. */
function breakingNote(body) {
  if (!body) return null
  const match = body.match(/(?:^|\n)BREAKING[ -]CHANGE:\s*([\s\S]*?)(?:\n\s*\n|$)/i)
  const note = match?.[1]?.replace(/\s+/g, ' ').trim()
  return note || null
}

/** Release bookkeeping commits are omitted from generated notes. */
function isBookkeeping(parsed) {
  if (!parsed || parsed.type !== 'chore') return false
  if (parsed.scope === 'release' || parsed.scope === 'changelog') return true
  return /^release\s+v?\d+\.\d+\.\d+/i.test(parsed.subject)
}

/**
 * Group commits into `{breaking: [...], feat: [...], ...}`.
 * @returns {{groups: Map<string, string[]>, breakingCount: number, skipped: number}}
 */
function groupCommits(commits) {
  const groups = new Map()
  let skipped = 0
  let breakingCount = 0

  for (const commit of commits) {
    const parsed = parseSubject(commit.subject)
    if (isBookkeeping(parsed)) {
      skipped += 1
      continue
    }

    const note = breakingNote(commit.body)
    const isBreaking = Boolean((parsed && parsed.bang) || note)
    let text
    if (parsed) {
      const scope = parsed.scope ? `**${parsed.scope}:** ` : ''
      // Unknown conventional types keep their type prefix so context is not lost.
      const prefix = KNOWN_TYPES.has(parsed.type) ? '' : `${parsed.type}: `
      text = `${scope}${prefix}${parsed.subject} (\`${commit.shortHash}\`)`
    } else {
      text = `${commit.subject} (\`${commit.shortHash}\`)`
    }

    if (isBreaking) {
      breakingCount += 1
      if (note) text += ` — ${note}`
      if (!groups.has('breaking')) groups.set('breaking', [])
      groups.get('breaking').push(text)
      continue
    }

    const key = parsed && KNOWN_TYPES.has(parsed.type) ? parsed.type : 'other'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(text)
  }

  return { groups, breakingCount, skipped }
}

/** True when the commits contain at least one entry that will be rendered. */
function hasUserFacingEntries(commits) {
  return groupCommits(commits).groups.size > 0
}

/** Render grouped sections (without the version heading). */
function renderGroups(groups) {
  const blocks = []
  for (const key of SECTION_ORDER) {
    const entries = groups.get(key)
    if (!entries?.length) continue
    blocks.push(`### ${SECTION_TITLES[key]}\n\n${entries.map((entry) => `- ${entry}`).join('\n')}`)
  }
  return blocks.join('\n\n')
}

/** A `## <label> - <date>` section for CHANGELOG.md. */
function renderChangelogSection({ label, date, commits }) {
  const { groups } = groupCommits(commits)
  const heading = date ? `## ${label} - ${date}` : `## ${label}`
  const body = renderGroups(groups) || '_No user-facing changes._'
  return `${heading}\n\n${body}`
}

/** A GitHub release-notes body (headings start at `###`, optional compare footer). */
function renderReleaseNotes({ commits, compareUrl }) {
  const { groups } = groupCommits(commits)
  const body = renderGroups(groups) || 'No user-facing changes in this release.'
  return compareUrl ? `${body}\n\n**Full Changelog**: ${compareUrl}` : body
}

/* -------------------------------------------------------------------------- */
/* repository URL                                                             */
/* -------------------------------------------------------------------------- */

/** Normalize `git remote get-url origin` to a browsable https URL, or null. */
function repoUrl() {
  const raw = gitMaybe(['remote', 'get-url', 'origin'])
  if (!raw) return null
  let url = raw.trim().replace(/\.git$/, '').replace(/\/$/, '')
  const ssh = url.match(/^git@([^:]+):(.+)$/)
  if (ssh) url = `https://${ssh[1]}/${ssh[2]}`
  return /^https?:\/\//.test(url) ? url : null
}

/* -------------------------------------------------------------------------- */
/* modes                                                                      */
/* -------------------------------------------------------------------------- */

const CHANGELOG_HEADER = `# Changelog

All notable changes to \`dsh-motion\` are generated from git history by
[\`scripts/changelog.mjs\`](scripts/changelog.mjs) using
[Conventional Commits](https://www.conventionalcommits.org/).

The file is generated; do not edit it by hand. To regenerate it:

\`\`\`bash
node scripts/changelog.mjs --output CHANGELOG.md
\`\`\`

Each entry ends with the short commit hash. Merge commits and release
bookkeeping commits (\`chore(release): …\`, \`chore(changelog): …\`) are omitted.
Versioning policy: [VERSIONING.md](VERSIONING.md). Release process:
[docs/RELEASE.md](docs/RELEASE.md).`

/**
 * Full CHANGELOG.md. With `upcoming`, the commits since the latest tag are
 * rendered under that version instead of an "Unreleased" section. This is the
 * release-prep mode: it lets the release commit include its own section before
 * the tag exists (the tag is created on that commit afterwards).
 *
 * @param {{upcoming?: {version: string, date: string} | null}} [options]
 */
function buildFullChangelog({ upcoming = null } = {}) {
  const tags = listTags()
  const head = resolveRev('HEAD')
  if (tags.length === 0) {
    if (!upcoming) {
      fail('No semver tags found; cannot group git history into releases. Create a vX.Y.Z tag first.')
    }
    const body = renderChangelogSection({ label: upcoming.version, date: upcoming.date, commits: readCommits('HEAD') })
    return `${CHANGELOG_HEADER}\n\n${body}`
  }

  const reachable = tags.filter((tag) => isAncestor(tag.commit, head))
  if (reachable.length === 0) {
    const label = upcoming ? upcoming.version : 'Unreleased'
    const date = upcoming ? upcoming.date : null
    warn('no semver tag is reachable from HEAD; generating a single section')
    return `${CHANGELOG_HEADER}\n\n${renderChangelogSection({ label, date, commits: readCommits(`${head}`) })}`
  }
  if (reachable.length !== tags.length) {
    const skipped = tags.filter((tag) => !reachable.includes(tag)).map((tag) => tag.tag)
    warn(`skipping tags not reachable from HEAD: ${skipped.join(', ')}`)
  }

  const sections = []
  const latest = reachable[reachable.length - 1]
  const unreleased = readCommits(`${latest.commit}..HEAD`)
  if (upcoming) {
    sections.push(renderChangelogSection({ label: upcoming.version, date: upcoming.date, commits: unreleased }))
  } else if (hasUserFacingEntries(unreleased)) {
    sections.push(renderChangelogSection({ label: 'Unreleased', date: null, commits: unreleased }))
  }

  for (let index = reachable.length - 1; index >= 0; index--) {
    const tag = reachable[index]
    const previous = index > 0 ? reachable[index - 1] : null
    if (previous && !isAncestor(previous.commit, tag.commit)) {
      warn(`previous tag ${previous.tag} is not an ancestor of ${tag.tag}; range may include extra commits`)
    }
    const commits = readCommits(previous ? `${previous.commit}..${tag.commit}` : tag.commit)
    const section = renderChangelogSection({
      label: tag.version,
      date: tag.date,
      commits,
    })
    const unpublished = UNPUBLISHED_VERSIONS.get(tag.version)
    sections.push(unpublished ? `${section}\n\n> **Not published to npm.** ${unpublished}` : section)
  }

  return `${CHANGELOG_HEADER}\n\n${sections.join('\n\n')}`
}

/**
 * Release-prep changelog: full CHANGELOG.md with a section for a version that
 * is about to be tagged. Commit the output (normally as a PR), then create the
 * annotated tag on that commit; the release workflow regenerates the file from
 * the tag and fails if it differs.
 *
 * @param {string} wanted e.g. "v0.14.0" / "0.14.0"
 */
function buildReleaseChangelog(wanted) {
  const match = String(wanted ?? '').trim().match(TAG_PATTERN)
  if (!match) fail(`--release needs a semver version such as v0.14.0 (got "${wanted}")`)
  const [, major, minor, patch, prerelease = null] = match
  const version = `${Number(major)}.${Number(minor)}.${Number(patch)}${prerelease ? `-${prerelease}` : ''}`
  const existing = listTags().find((tag) => tag.version === version)
  if (existing) {
    fail(`version ${version} already has tag ${existing.tag}; use --version ${wanted} for a released version`)
  }
  const date = commitDate('HEAD')
  if (!date) fail('cannot read HEAD commit date')
  return buildFullChangelog({ upcoming: { version, date } })
}

function buildVersionSection(wanted) {
  const tags = listTags()
  if (tags.length === 0) fail('No semver tags found; nothing to generate yet.')
  const tag = findTag(tags, wanted)
  if (!tag) {
    const known = tags.map((entry) => entry.tag).join(', ')
    fail(
      `unknown version tag "${wanted}". Known tags: ${known}. ` +
        'For an untagged range use --from <ref> --to <ref>, or --unreleased.',
    )
  }

  const previous = tags.filter((candidate) => compareVersions(candidate, tag) < 0).pop() ?? null
  if (previous && !isAncestor(previous.commit, tag.commit)) {
    warn(`previous tag ${previous.tag} is not an ancestor of ${tag.tag}; range may include extra commits`)
  }
  const commits = readCommits(previous ? `${previous.commit}..${tag.commit}` : tag.commit)
  const remote = repoUrl()
  const compareUrl = previous && remote ? `${remote}/compare/${previous.tag}...${tag.tag}` : null

  return {
    main: renderChangelogSection({ label: tag.version, date: tag.date, commits }),
    notes: renderReleaseNotes({ commits, compareUrl }),
  }
}

function buildRangeSection(fromInput, toInput) {
  const from = fromInput
  const to = toInput
  const fromSha = resolveRev(from)
  const toSha = resolveRev(to)
  const commits = readCommits(`${fromSha}..${toSha}`)
  const remote = repoUrl()
  const label = `${from}..${to}`
  return {
    main: renderChangelogSection({ label, date: commitDate(toSha), commits }),
    notes: renderReleaseNotes({ commits, compareUrl: remote ? `${remote}/compare/${from}...${to}` : null }),
  }
}

function buildUnreleasedSection() {
  const tags = listTags()
  const head = resolveRev('HEAD')
  const reachable = tags.filter((tag) => isAncestor(tag.commit, head))
  const latest = reachable[reachable.length - 1] ?? null
  const commits = readCommits(latest ? `${latest.commit}..HEAD` : 'HEAD')
  const remote = repoUrl()
  return {
    main: renderChangelogSection({ label: 'Unreleased', date: null, commits }),
    notes: renderReleaseNotes({
      commits,
      compareUrl: latest && remote ? `${remote}/compare/${latest.tag}...HEAD` : null,
    }),
  }
}

/* -------------------------------------------------------------------------- */
/* CLI                                                                        */
/* -------------------------------------------------------------------------- */

const USAGE = `dsh-motion changelog / release-notes generator (Node built-ins only)

Usage:
  node scripts/changelog.mjs [options]

Modes (choose at most one; default: full changelog):
  --version <v>        Section and release notes for one released version tag
                       (e.g. --version v0.13.5 or --version 0.13.5)
  --from <ref>         Section for an arbitrary git range <from>..<to>
  --to <ref>           (must be used together)
  --unreleased         Section for the commits since the latest reachable tag
  --release <v>        Full CHANGELOG.md with a section for the upcoming
                       version (release prep; the tag must not exist yet)

Output:
  --output <file>      Write the changelog/section to <file> instead of stdout
  --notes <file>       Write GitHub release notes to <file> (requires --version,
                       --from/--to, or --unreleased)
  -h, --help           Show this help

Options may also be written as --flag=value.

Examples:
  node scripts/changelog.mjs --output CHANGELOG.md
  node scripts/changelog.mjs --version v0.13.5 --notes /tmp/release-notes.md
  node scripts/changelog.mjs --from v0.13.0 --to HEAD --notes /tmp/notes.md
  node scripts/changelog.mjs --release v0.14.0 --output CHANGELOG.md
  node scripts/changelog.mjs --unreleased

Commit format: Conventional Commits (feat, fix, docs, refactor, perf, test,
build, ci, chore, revert; scope optional; "!" or a BREAKING CHANGE: footer marks
a breaking change). Merge commits and release bookkeeping commits
(chore(release): …, chore(changelog): …) are omitted. Release notes are always
generated from git history — do not hand-write them.
`

function parseArgs(argv) {
  const cli = {
    version: null,
    output: null,
    notes: null,
    from: null,
    to: null,
    unreleased: false,
    release: null,
    help: false,
  }
  const valueFlags = { version: 'version', output: 'output', notes: 'notes', from: 'from', to: 'to', release: 'release' }

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '-h' || arg === '--help') {
      cli.help = true
      continue
    }
    if (arg === '--unreleased') {
      cli.unreleased = true
      continue
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=')
      const name = equals >= 0 ? arg.slice(2, equals) : arg.slice(2)
      const target = valueFlags[name]
      if (!target) fail(`unknown option --${name} (try --help)`)
      const value = equals >= 0 ? arg.slice(equals + 1) : argv[++index]
      if (value === undefined || value === '' || value.startsWith('--')) fail(`option --${name} needs a value`)
      cli[target] = value
      continue
    }
    fail(`unexpected argument "${arg}" (try --help)`)
  }

  return cli
}

function validate(cli) {
  const modeCount = [Boolean(cli.version), Boolean(cli.from || cli.to), cli.unreleased, Boolean(cli.release)].filter(Boolean).length
  if (modeCount > 1) fail('use only one of --version, --from/--to, --unreleased, or --release')
  if (Boolean(cli.from) !== Boolean(cli.to)) fail('--from and --to must be used together')
  if (cli.notes && (modeCount === 0 || cli.release)) {
    fail('--notes requires a single-range mode: --version <v>, --from/--to, or --unreleased')
  }
}

function writeFile(file, content) {
  const target = resolve(process.cwd(), file)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${content.replace(/\s+$/, '')}\n`, 'utf8')
  process.stderr.write(`changelog: wrote ${target}\n`)
}

function main(argv) {
  const cli = parseArgs(argv)
  if (cli.help) {
    process.stdout.write(USAGE)
    return
  }
  validate(cli)

  // Release prep: full changelog with the upcoming version section.
  if (cli.release) {
    const content = buildReleaseChangelog(cli.release)
    if (cli.output) {
      writeFile(cli.output, content)
    } else {
      process.stdout.write(`${content}\n`)
    }
    return
  }

  // Full changelog mode: no single-range selector.
  if (!cli.version && !cli.from && !cli.to && !cli.unreleased) {
    const content = buildFullChangelog()
    if (cli.output) {
      writeFile(cli.output, content)
    } else {
      process.stdout.write(`${content}\n`)
    }
    return
  }

  const result = cli.version
    ? buildVersionSection(cli.version)
    : cli.unreleased
      ? buildUnreleasedSection()
      : buildRangeSection(cli.from, cli.to)

  if (cli.notes) writeFile(cli.notes, result.notes)
  if (cli.output) writeFile(cli.output, result.main)
  if (!cli.notes && !cli.output) process.stdout.write(`${result.main}\n`)
}

/** True when this file is executed directly (`node scripts/changelog.mjs`). */
const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`changelog: ${error?.message ?? error}\n`)
    process.exitCode = 1
  }
}

export {
  buildFullChangelog,
  buildRangeSection,
  buildReleaseChangelog,
  buildUnreleasedSection,
  buildVersionSection,
  compareVersions,
  groupCommits,
  listTags,
  parseSubject,
  renderReleaseNotes,
}
