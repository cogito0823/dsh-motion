#!/usr/bin/env node
/**
 * dsh-motion · npm 发布后校验（零依赖，Node 22+ 内置 fetch）。
 *
 * 轮询 registry，直到下面四项全部满足（或超时失败）：
 *   1. `<registry>/dsh-motion/<version>` 可获取，且 version 与请求一致；
 *   2. description 与本地 package.json 完全一致（npm 不做规范化，传播后即可比较）；
 *   3. `dist-tags.latest` 指向该版本；
 *   4. `dist.fileCount > 0`（确实打包了文件）。
 *
 * 用法：
 *   node scripts/verify-publish.mjs <version> [--timeout=180] [--interval=5] [--registry=<url>]
 *
 * 环境变量（命令行优先）：
 *   VERIFY_PUBLISH_TIMEOUT   最长等待秒数（默认 180）
 *   VERIFY_PUBLISH_INTERVAL  轮询间隔秒数（默认 5）
 *   VERIFY_PUBLISH_REGISTRY  registry 地址（默认 https://registry.npmjs.org）
 *
 * 退出码：0 校验通过；1 超时或校验失败。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
const DEFAULT_TIMEOUT_S = 180
const DEFAULT_INTERVAL_S = 5
const REQUEST_TIMEOUT_MS = 15_000

function parsePositive(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

function parseArgs(argv) {
  const args = {
    version: null,
    timeoutS: parsePositive(process.env.VERIFY_PUBLISH_TIMEOUT, DEFAULT_TIMEOUT_S),
    intervalS: parsePositive(process.env.VERIFY_PUBLISH_INTERVAL, DEFAULT_INTERVAL_S),
    registry: process.env.VERIFY_PUBLISH_REGISTRY || DEFAULT_REGISTRY,
    help: false,
  }
  const positional = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      args.help = true
    } else if (arg === '--timeout' && argv[index + 1]) {
      args.timeoutS = parsePositive(argv[index + 1], args.timeoutS)
      index += 1
    } else if (arg.startsWith('--timeout=')) {
      args.timeoutS = parsePositive(arg.slice('--timeout='.length), args.timeoutS)
    } else if (arg === '--interval' && argv[index + 1]) {
      args.intervalS = parsePositive(argv[index + 1], args.intervalS)
      index += 1
    } else if (arg.startsWith('--interval=')) {
      args.intervalS = parsePositive(arg.slice('--interval='.length), args.intervalS)
    } else if (arg === '--registry' && argv[index + 1]) {
      args.registry = argv[index + 1]
      index += 1
    } else if (arg.startsWith('--registry=')) {
      args.registry = arg.slice('--registry='.length)
    } else if (arg.startsWith('-')) {
      // 未知参数直接报错，避免拼写错误被静默忽略。
      return { ...args, error: `未知参数：${arg}` }
    } else {
      positional.push(arg)
    }
  }
  if (positional.length > 1) return { ...args, error: `只接受一个 version 参数，收到：${positional.join(' ')}` }
  args.version = positional[0] ?? null
  return args
}

function usage() {
  return [
    'Usage: node scripts/verify-publish.mjs <version> [options]',
    '',
    'Options:',
    '  --timeout=<seconds>   最长轮询时间（默认 180）',
    '  --interval=<seconds>  轮询间隔（默认 5）',
    '  --registry=<url>      npm registry（默认 https://registry.npmjs.org）',
    '  -h, --help           显示帮助',
  ].join('\n')
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'dsh-motion-verify-publish',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (response.status === 404) return { status: 404 }
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    return { status: response.status, error: `HTTP ${response.status}${body ? `: ${body.slice(0, 160)}` : ''}` }
  }
  let data
  try {
    data = await response.json()
  } catch (error) {
    return { status: response.status, error: `响应不是 JSON：${error.message}` }
  }
  return { status: response.status, data }
}

function normalizeRegistry(registry) {
  return registry.replace(/\/+$/, '')
}

/**
 * 校验一次 registry 状态。
 * @returns {Promise<{ok:boolean, fatal:boolean, pending:boolean, problems:string[], details:string[], registry:string}>}
 */
async function verifyOnce({ registry, version, expectedName, expectedDescription }) {
  const base = normalizeRegistry(registry)
  const versionUrl = `${base}/${encodeURIComponent(expectedName)}/${encodeURIComponent(version)}`
  const distTagsUrl = `${base}/-/package/${encodeURIComponent(expectedName)}/dist-tags`

  let versionResponse
  try {
    versionResponse = await fetchJson(versionUrl)
  } catch (error) {
    return { ok: false, fatal: false, pending: true, problems: [`registry 请求失败：${error.message}`], details: [], registry: base }
  }

  if (versionResponse.status === 404) {
    return { ok: false, fatal: false, pending: true, problems: [`${version} 尚未发布（404）`], details: [], registry: base }
  }
  if (versionResponse.error) {
    return { ok: false, fatal: false, pending: true, problems: [versionResponse.error], details: [], registry: base }
  }

  const data = versionResponse.data ?? {}
  const problems = []
  const details = []

  if (data.name !== expectedName) problems.push(`name 是 ${JSON.stringify(data.name)}，期望 ${expectedName}`)
  else details.push(`name ${data.name}`)

  if (data.version !== version) problems.push(`version 是 ${JSON.stringify(data.version)}，期望 ${version}`)
  else details.push(`version ${data.version}`)

  if (data.description !== expectedDescription) {
    problems.push(`description 与本地 package.json 不一致（registry ${String(data.description ?? '').length} 字符，本地 ${expectedDescription.length} 字符）`)
  } else {
    details.push(`description 完全一致（${expectedDescription.length} 字符）`)
  }

  const fileCount = data.dist?.fileCount
  if (typeof fileCount !== 'number' || !Number.isFinite(fileCount) || fileCount <= 0) {
    problems.push(`dist.fileCount 无效：${JSON.stringify(fileCount)}`)
  } else {
    details.push(`dist.fileCount ${fileCount}`)
  }

  // version 文档一旦存在，上面这些字段就不可变：不一致直接失败，不必等到超时。
  if (problems.length > 0) return { ok: false, fatal: true, pending: false, problems, details, registry: base }

  // dist-tags 可能比 version 文档晚更新，允许轮询等待。
  let tagsResponse
  try {
    tagsResponse = await fetchJson(distTagsUrl)
  } catch (error) {
    return { ok: false, fatal: false, pending: true, problems: [`dist-tags 请求失败：${error.message}`], details, registry: base }
  }
  if (tagsResponse.error) {
    return { ok: false, fatal: false, pending: true, problems: [tagsResponse.error], details, registry: base }
  }
  if (tagsResponse.status === 404 || !tagsResponse.data) {
    return { ok: false, fatal: false, pending: true, problems: ['dist-tags 尚未更新（404）'], details, registry: base }
  }

  const latest = tagsResponse.data.latest
  if (latest !== version) {
    return {
      ok: false,
      fatal: false,
      pending: true,
      problems: [`dist-tags.latest 是 ${JSON.stringify(latest)}，期望 ${version}`],
      details,
      registry: base,
    }
  }
  details.push(`dist-tags.latest ${latest}`)
  return { ok: true, fatal: false, pending: false, problems: [], details, registry: base }
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

function report(attempt, log = console) {
  for (const detail of attempt.details) log.log(`  ✓ ${detail}`)
  for (const problem of attempt.problems) log.error(`  ✗ ${problem}`)
}

/**
 * 轮询 registry 直到发布校验通过或超时。
 * @param {object} options
 * @param {string} options.version
 * @param {string} [options.registry]
 * @param {number} [options.timeoutS]
 * @param {number} [options.intervalS]
 * @param {string} [options.expectedName]
 * @param {string} [options.expectedDescription]
 * @param {Console} [options.log]
 */
export async function verifyPublish({
  version,
  registry = DEFAULT_REGISTRY,
  timeoutS = DEFAULT_TIMEOUT_S,
  intervalS = DEFAULT_INTERVAL_S,
  expectedName,
  expectedDescription,
  log = console,
}) {
  if (typeof version !== 'string' || version.trim() === '') {
    throw new Error('缺少 version 参数')
  }
  if (typeof expectedName !== 'string' || expectedName.trim() === '') {
    throw new Error('缺少 expectedName')
  }
  if (typeof expectedDescription !== 'string' || expectedDescription.trim() === '') {
    throw new Error('缺少 expectedDescription')
  }

  const startedAt = Date.now()
  const deadline = startedAt + timeoutS * 1000
  const intervalMs = Math.max(250, Math.round(intervalS * 1000))
  let attempts = 0
  let last = null

  while (Date.now() <= deadline) {
    attempts += 1
    last = await verifyOnce({ registry, version, expectedName, expectedDescription })
    if (last.ok) break
    if (last.fatal) break
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    await sleep(Math.min(intervalMs, remaining))
  }

  const elapsedMs = Date.now() - startedAt
  const elapsed = `${(elapsedMs / 1000).toFixed(1)}s`
  const result = {
    ok: Boolean(last?.ok),
    attempts,
    elapsedMs,
    problems: last?.problems ?? [],
    details: last?.details ?? [],
    registry: normalizeRegistry(registry),
  }

  if (result.ok) {
    log.log(`[verify-publish] ${expectedName}@${version} is live on ${result.registry}`)
    report(last, log)
    log.log(`[verify-publish] PASS（${attempts} 次尝试，${elapsed}）`)
  } else {
    log.error(`[verify-publish] FAIL: ${expectedName}@${version} 未通过校验（${attempts} 次尝试，${elapsed}）`)
    report(last ?? { details: [], problems: ['没有执行任何校验'] }, log)
  }
  return result
}

/** 读取本地 package.json 里的 name 与 description（作为校验基准）。 */
export function readLocalPackage(root = SCRIPT_ROOT) {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  return { name: pkg.name, version: pkg.version, description: pkg.description }
}

export async function runCli(argv = process.argv.slice(2), root = SCRIPT_ROOT) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log(usage())
    return 0
  }
  if (args.error) {
    console.error(`[verify-publish] ${args.error}`)
    console.error(usage())
    return 1
  }
  if (!args.version) {
    console.error('[verify-publish] 缺少 <version> 参数')
    console.error(usage())
    return 1
  }

  let pkg
  try {
    pkg = readLocalPackage(root)
  } catch (error) {
    console.error(`[verify-publish] 无法读取本地 package.json：${error.message}`)
    return 1
  }

  const result = await verifyPublish({
    version: args.version,
    registry: args.registry,
    timeoutS: args.timeoutS,
    intervalS: args.intervalS,
    expectedName: pkg.name,
    expectedDescription: pkg.description,
  })
  return result.ok ? 0 : 1
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
  runCli()
    .then((code) => {
      process.exitCode = code
    })
    .catch((error) => {
      console.error(`[verify-publish] FAIL: ${error.message}`)
      process.exitCode = 1
    })
}
