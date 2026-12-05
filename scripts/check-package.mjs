#!/usr/bin/env node
/**
 * dsh-motion · package metadata checker（零依赖，只用 Node 内置模块）。
 *
 * 检查 npm 发布前容易踩的元数据/打包问题：
 *   - package.json 的 name / version（semver）/ license；
 *   - description 不超过 255 字符（npm 会在 255 处截断）；
 *   - 发布必需文件存在：README、README.zh、LICENSE、NOTICE、ARCHITECTURE、
 *     locale/*.json、cordis.patch.yml、lib/index.js、skills；
 *   - locale JSON 可解析且结构与 meta.title/description 完整；
 *   - `npm pack --dry-run --json` 不包含 __pycache__ / .pyc 等本地垃圾文件，
 *     不包含 dev-only scripts（它们依赖未打包的 test/ 与 examples/），
 *     打包体积不超过预算，且打包清单包含关键文件。
 *
 * 注意：pack 时带 `--ignore-scripts`，避免触发 prepack（check + test + smoke 在 CI 里
 * 已经单独跑过；这里只校验打包清单）。
 *
 * 用法：
 *   node scripts/check-package.mjs
 *   node scripts/check-package.mjs --root <dir>   # 手动测试/检查其他目录
 *
 * 退出码：0 全部通过；1 有失败项。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXPECTED_NAME = 'dsh-motion'
const DESCRIPTION_MAX = 255 // npm 在 255 字符处截断 description
// 解压体积预算：文档、脚本、locale、skills、渲染层与 Lemo 索引。
const PACK_BUDGET_BYTES = 1_500_000
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const SPDX_RE = /^[A-Za-z0-9.+-]+$/

const REQUIRED_FILES = [
  ['README.md', '英文 README'],
  ['docs/README.zh.md', '中文 README（翻译）'],
  ['LICENSE', 'license 文本'],
  ['NOTICE.md', '第三方许可/署名'],
  ['ARCHITECTURE.md', '架构文档'],
  ['cordis.patch.yml', 'DSH bundle patch 配置'],
  ['lib/index.js', '插件入口'],
  ['locale/en.json', '英文 locale'],
  ['locale/zh.json', '中文 locale'],
  ['skills', 'skills 目录'],
]

const REQUIRED_PACK_FILES = [
  'README.md',
  'docs/README.zh.md',
  'LICENSE',
  'NOTICE.md',
  'ARCHITECTURE.md',
  'cordis.patch.yml',
  'lib/index.js',
  'locale/en.json',
  'locale/zh.json',
  'package.json',
]

/** @type {[RegExp, string][]} */
const FORBIDDEN_PACK_PATTERNS = [
  [/__pycache__/, '__pycache__'],
  [/(^|\/)scripts\/(?:check-docs|check-examples|check-package|smoke|verify-publish|changelog)\.mjs$/, 'dev-only scripts'],
  [/\.pyc$/, '.pyc'],
  [/(^|\/)node_modules\//, 'node_modules'],
  [/(^|\/)\.venv/, '.venv'],
  [/(^|\/)\.dsh-motion\//, '.dsh-motion'],
  [/(^|\/)dsh-motion-projects\//, 'dsh-motion-projects'],
  [/\.tgz$/, '.tgz'],
]

/** Windows 下 npm 是 npm.cmd，spawnSync 需要带上扩展名。 */
function npmCommand() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm'
}

function readJson(absFile) {
  return JSON.parse(readFileSync(absFile, 'utf8'))
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * 对 package.json 元数据做静态检查。返回 [{ok, label, detail}]。
 */
function checkMetadata(root) {
  const results = []
  const add = (ok, label, detail = '') => results.push({ ok, label, detail })

  const pkgPath = join(root, 'package.json')
  if (!existsSync(pkgPath)) {
    add(false, 'package.json 存在', '找不到 package.json')
    return { results, pkg: null }
  }

  let pkg
  try {
    pkg = readJson(pkgPath)
  } catch (error) {
    add(false, 'package.json 可解析', error.message)
    return { results, pkg: null }
  }
  add(true, 'package.json 可解析')

  const name = pkg.name
  if (!isNonEmptyString(name)) {
    add(false, 'name 字段', 'name 必须是非空字符串')
  } else if (name !== EXPECTED_NAME) {
    add(false, 'package name', `必须是 ${EXPECTED_NAME}，实际 ${name}`)
  } else {
    add(true, 'package name', name)
  }

  const version = pkg.version
  if (!isNonEmptyString(version)) {
    add(false, 'version 字段', 'version 必须是非空字符串')
  } else if (!SEMVER_RE.test(version)) {
    add(false, 'version semver', `${version} 不是合法 semver`)
  } else {
    add(true, 'version semver', version)
  }

  const description = pkg.description
  if (!isNonEmptyString(description)) {
    add(false, 'description 字段', 'description 必须是非空字符串')
  } else if (description !== description.trim()) {
    add(false, 'description 长度', 'description 不能有首尾空白')
  } else if (description.length > DESCRIPTION_MAX) {
    add(false, 'description 长度', `${description.length} > ${DESCRIPTION_MAX}（npm 会截断）`)
  } else {
    add(true, 'description 长度', `${description.length} <= ${DESCRIPTION_MAX}`)
  }

  const license = pkg.license
  if (!isNonEmptyString(license)) {
    add(false, 'license 字段', 'license 必须是非空字符串')
  } else if (!SPDX_RE.test(license)) {
    add(false, 'license 字段', `${license} 不是合法 SPDX 标识`)
  } else {
    add(true, 'license 字段', license)
  }

  return { results, pkg }
}

/** 检查发布必需文件 / 目录。 */
function checkRequiredFiles(root) {
  const results = []
  for (const [rel, label] of REQUIRED_FILES) {
    const abs = join(root, rel)
    if (!existsSync(abs)) {
      results.push({ ok: false, label: `必需文件 ${rel}`, detail: `不存在（${label}）` })
      continue
    }
    let stat
    try {
      stat = statSync(abs)
    } catch (error) {
      results.push({ ok: false, label: `必需文件 ${rel}`, detail: error.message })
      continue
    }
    if (stat.isDirectory()) {
      results.push({ ok: true, label: `必需目录 ${rel}`, detail: label })
    } else if (stat.size === 0) {
      results.push({ ok: false, label: `必需文件 ${rel}`, detail: '是空文件' })
    } else {
      results.push({ ok: true, label: `必需文件 ${rel}`, detail: `${stat.size} bytes` })
    }
  }

  const skillsDir = join(root, 'skills')
  if (existsSync(skillsDir) && statSync(skillsDir).isDirectory()) {
    let skillFiles = []
    try {
      skillFiles = readdirSync(skillsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(skillsDir, entry.name, 'SKILL.md'))
        .filter((file) => existsSync(file))
    } catch {
      skillFiles = []
    }
    if (skillFiles.length === 0) {
      results.push({ ok: false, label: 'skills 目录', detail: '至少需要一个 skills/<name>/SKILL.md' })
    } else {
      results.push({ ok: true, label: 'skills 目录', detail: `${skillFiles.length} 个 SKILL.md` })
    }
  }
  return results
}

/** 检查 locale/*.json 可解析、meta.title/description 完整。 */
function checkLocales(root) {
  const results = []
  const locales = new Map()
  for (const name of ['en', 'zh']) {
    const rel = `locale/${name}.json`
    const abs = join(root, rel)
    if (!existsSync(abs)) {
      results.push({ ok: false, label: `locale ${rel}`, detail: '文件不存在' })
      continue
    }
    let data
    try {
      data = readJson(abs)
    } catch (error) {
      results.push({ ok: false, label: `locale ${rel}`, detail: `JSON 解析失败：${error.message}` })
      continue
    }
    locales.set(name, data)
    const title = data?.meta?.title
    const description = data?.meta?.description
    const problems = []
    if (!isNonEmptyString(title)) problems.push('meta.title 缺失')
    if (!isNonEmptyString(description)) problems.push('meta.description 缺失')
    if (problems.length > 0) {
      results.push({ ok: false, label: `locale ${rel}`, detail: problems.join('；') })
    } else {
      results.push({ ok: true, label: `locale ${rel}`, detail: `meta.title/description 完整（${Object.keys(data).length} 个顶层键）` })
    }
  }

  if (locales.size === 2) {
    const keys = (data) => JSON.stringify(Object.keys(data ?? {}).sort())
    if (keys(locales.get('en')) !== keys(locales.get('zh'))) {
      results.push({ ok: false, label: 'locale 结构一致', detail: 'en.json 与 zh.json 顶层键不一致' })
    } else {
      results.push({ ok: true, label: 'locale 结构一致', detail: 'en/zh 顶层键一致' })
    }
  }
  return results
}

/**
 * 跑 `npm pack --dry-run --json --ignore-scripts` 并检查打包清单。
 * 通过 npm script 调用时优先用 npm_execpath（跨平台、不依赖 PATH）；
 * 直接 `node scripts/check-package.mjs` 时回退到 npm 命令。
 */
function checkPackedFiles(root, expectedPkg = null) {
  const results = []
  const add = (ok, label, detail = '') => results.push({ ok, label, detail })
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts']
  const npmCli = process.env.npm_execpath
  const command = npmCli ? process.execPath : npmCommand()
  const commandArgs = npmCli ? [npmCli, ...args] : args
  const useShell = !npmCli && process.platform === 'win32'
  const run = spawnSync(command, commandArgs, {
    cwd: root,
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
    env: process.env,
    // 直接 spawn npm.cmd 在 Windows/Node 20+ 会 EINVAL，需要 shell。
    shell: useShell,
  })

  if (run.error) {
    add(false, 'npm pack --dry-run', `无法执行 npm：${run.error.message}`)
    return results
  }
  if (run.status !== 0) {
    const stderr = (run.stderr ?? '').trim().split('\n').slice(-4).join(' | ')
    add(false, 'npm pack --dry-run', `退出码 ${run.status}${stderr ? `：${stderr}` : ''}`)
    return results
  }

  const stdout = run.stdout ?? ''
  const start = stdout.indexOf('[')
  if (start < 0) {
    add(false, 'npm pack --dry-run', `输出不是 JSON：${stdout.trim().slice(0, 200)}`)
    return results
  }

  let packed
  try {
    packed = JSON.parse(stdout.slice(start))
  } catch (error) {
    add(false, 'npm pack --dry-run', `JSON 解析失败：${error.message}`)
    return results
  }
  if (!Array.isArray(packed) || packed.length === 0 || !Array.isArray(packed[0]?.files)) {
    add(false, 'npm pack --dry-run', '输出结构异常（缺少 files 列表）')
    return results
  }

  const manifest = packed[0]
  const files = manifest.files.map((file) => String(file.path))
  add(true, 'npm pack --dry-run', `${files.length} 个文件，tarball ${manifest.filename ?? '未知'}`)

  const packedBytes = Number(manifest.unpackedSize ?? 0)
  if (!Number.isFinite(packedBytes) || packedBytes <= 0) {
    add(false, '打包体积', '打包清单缺少 unpackedSize')
  } else if (packedBytes > PACK_BUDGET_BYTES) {
    add(false, '打包体积', `${Math.round(packedBytes / 1024)} KiB > 预算 ${Math.round(PACK_BUDGET_BYTES / 1024)} KiB`)
  } else {
    add(true, '打包体积', `${Math.round(packedBytes / 1024)} KiB <= 预算 ${Math.round(PACK_BUDGET_BYTES / 1024)} KiB`)
  }

  for (const [re, label] of FORBIDDEN_PACK_PATTERNS) {
    const hits = files.filter((file) => re.test(file))
    if (hits.length > 0) {
      add(false, `打包内容不含 ${label}`, `命中 ${hits.length} 项：${hits.slice(0, 3).join(', ')}${hits.length > 3 ? ' …' : ''}`)
    } else {
      add(true, `打包内容不含 ${label}`)
    }
  }

  const set = new Set(files)
  const missing = REQUIRED_PACK_FILES.filter((file) => !set.has(file))
  if (missing.length > 0) add(false, '打包清单含关键文件', `缺少：${missing.join(', ')}`)
  else add(true, '打包清单含关键文件', `${REQUIRED_PACK_FILES.length} 个关键文件齐全`)

  const expectedName = expectedPkg?.name ?? EXPECTED_NAME
  if (manifest.name !== expectedName) add(false, '打包 name', `期望 ${expectedName}，实际 ${manifest.name}`)
  else add(true, '打包 name', manifest.name)
  if (!isNonEmptyString(manifest.version)) {
    add(false, '打包 version', '缺少 version')
  } else if (expectedPkg && manifest.version !== expectedPkg.version) {
    add(false, '打包 version', `期望 ${expectedPkg.version}，实际 ${manifest.version}`)
  } else {
    add(true, '打包 version', manifest.version)
  }

  return results
}

/**
 * 检查一个包根目录的发布元数据/打包内容。
 * @param {string} [root]
 * @returns {{results:Array<{ok:boolean,label:string,detail:string}>, failures:string[], passed:number}}
 */
export function checkPackage(root = SCRIPT_ROOT) {
  const metadata = checkMetadata(root)
  const results = [
    ...metadata.results,
    ...checkRequiredFiles(root),
    ...checkLocales(root),
    ...checkPackedFiles(root, metadata.pkg),
  ]
  const failures = results.filter((result) => !result.ok).map((result) => result.label)
  return { results, failures, passed: results.length - failures.length }
}

/** 打印结果（CI 日志用）。 */
export function printPackageResult(report, log = console) {
  for (const result of report.results) {
    const mark = result.ok ? '✓' : '✗'
    const detail = result.detail ? `  ${result.detail}` : ''
    const line = `  ${mark} ${result.label}${detail}`
    if (result.ok) log.log(line)
    else log.error(line)
  }
  if (report.failures.length === 0) {
    log.log(`[package-check] PASS: ${report.passed}/${report.results.length} checks`)
  } else {
    log.error(`[package-check] FAIL: ${report.failures.length}/${report.results.length} checks failed`)
  }
}

function parseArgs(argv) {
  const args = { root: SCRIPT_ROOT }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root' && argv[index + 1]) {
      args.root = resolve(argv[index + 1])
      index += 1
    } else if (arg.startsWith('--root=')) {
      args.root = resolve(arg.slice('--root='.length))
    } else if (arg === '--help' || arg === '-h') {
      return { ...args, help: true }
    }
  }
  return args
}

export function runCli(argv = process.argv.slice(2), defaultRoot = SCRIPT_ROOT) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log('Usage: node scripts/check-package.mjs [--root <dir>]')
    return 0
  }
  const report = checkPackage(args.root ?? defaultRoot)
  printPackageResult(report)
  return report.failures.length === 0 ? 0 : 1
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) process.exitCode = runCli()
