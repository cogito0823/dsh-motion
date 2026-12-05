#!/usr/bin/env node
/**
 * dsh-motion · 覆盖率报告（零依赖，只用 Node 内置模块）。
 *
 * 用 Node 自带的 `--experimental-test-coverage` 跑三份测试文件，然后把覆盖率表里
 * "all files" 那一行的 line / branch / function 百分比解析出来，产出：
 *
 *   coverage.json  shields.io endpoint 徽章数据（默认 ./coverage.json，用 COVERAGE_JSON 覆盖）；
 *   coverage.txt   解析后的摘要 + 原始报告（默认 ./coverage.txt，用 COVERAGE_TXT 覆盖）。
 *
 * 阈值：
 *   COVERAGE_MIN 未设置时只报告不拦截（本地开发方便）；
 *   设置后（整数或小数，如 80 / 79.5）行覆盖率低于该值即 exit 1 并给出明确原因。
 *
 * 退出码：
 *   子测试进程失败时保留它的退出码（测试红 → CI 红）；
 *   测试通过但覆盖率不达标 / 报告无法解析 / 参数错误 → 1 或 2。
 *
 * 用法：
 *   node scripts/coverage-report.mjs
 *   COVERAGE_MIN=80 node scripts/coverage-report.mjs
 *   node scripts/coverage-report.mjs --help
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_JSON = 'coverage.json'
const DEFAULT_TXT = 'coverage.txt'
const TEST_FILES = [
  'test/plugin-html.test.mjs',
  'test/render-hardening.test.mjs',
  'test/audio.test.mjs',
  'test/music.test.mjs',
]
const COVERAGE_ARGS = ['--experimental-test-coverage', '--test', ...TEST_FILES]

// 徽章颜色分档：行覆盖率 >=90 亮绿、>=80 绿、>=70 黄绿、>=60 黄，其余橙。
// CI 的 COVERAGE_MIN=80 与第二档对齐：达标即绿色徽章。
const BADGE_TIERS = [
  [90, 'brightgreen'],
  [80, 'green'],
  [70, 'yellowgreen'],
  [60, 'yellow'],
  [0, 'orange'],
]

/**
 * Node 各版本的覆盖率表前缀不一致：Node 18/20 早期是 "# "，Node 22+ 是 "ℹ "，
 * 有的 reporter 还会用 "▶" / "❯"。这里先剥掉行首装饰符，再匹配 all files 行，
 * 避免把解析逻辑绑死在某一个 Node 版本的输出格式上。
 */
const SUMMARY_ROW_RE = /^[#ℹ▶❯>\s]*all\s+files\s*\|/u
const HEADER_ROW_RE = /^file\s*\|/u

function printHelp() {
  console.log(`dsh-motion coverage report

用法:
  node scripts/coverage-report.mjs [--help]

做什么:
  以子进程运行 node ${COVERAGE_ARGS.join(' ')}
  解析 Node 内置覆盖率表里 "all files" 一行的 line/branch/function 百分比，
  然后写出徽章 JSON 和文本报告。

环境变量:
  COVERAGE_MIN   行覆盖率下限（整数或小数，例如 80 或 79.5）。
                 未设置时只报告不拦截；低于下限时 exit 1。设为空字符串等同未设置。
  COVERAGE_JSON  徽章 JSON 输出路径，默认 ./coverage.json。
  COVERAGE_TXT   文本报告输出路径，默认 ./coverage.txt。
  MOTION_TTS_PYTHON / MOTION_REQUIRE_INTEGRATION 等测试相关变量原样传给子进程。

输出文件:
  coverage.json  {"schemaVersion":1,"label":"coverage","message":"<line>%","color":"..."}
                 颜色分档 >=90 brightgreen / >=80 green / >=70 yellowgreen /
                 >=60 yellow / 其余 orange
  coverage.txt   解析后的摘要 + 原始覆盖率报告
`)
}

function stripPresentation(line) {
  return String(line).replace(/^[#ℹ▶❯>\s]+/u, '')
}

function parsePercent(cell) {
  if (typeof cell !== 'string') return null
  const match = cell.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  const value = Number.parseFloat(match[0])
  return Number.isFinite(value) ? value : null
}

/**
 * 把 Node 覆盖率表解析成 { line, branch, funcs }（百分数，如 80.97）。
 * 找不到 "all files" 行时返回 null，由调用方决定是报错还是降级。
 */
function parseCoverageSummary(output) {
  const lines = String(output).split(/\r?\n/)

  // 表格可能出现多次（例如有子进程也开了 coverage），以最后一次为准。
  let rowIndex = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (SUMMARY_ROW_RE.test(lines[index])) rowIndex = index
  }
  if (rowIndex < 0) return null

  const row = lines[rowIndex]
  const cells = row.split('|').map((cell) => cell.trim())
  const parsed = { line: null, branch: null, funcs: null, raw: row.trim() }

  // 优先用表头定位列，这样 Node 以后调整列顺序也不会解析错。
  let header = null
  for (let index = rowIndex - 1; index >= 0 && index >= rowIndex - 8; index -= 1) {
    const candidate = stripPresentation(lines[index])
    if (HEADER_ROW_RE.test(candidate) && /line\s*%|branch\s*%|func/i.test(candidate)) {
      header = candidate.split('|').map((cell) => cell.trim())
      break
    }
  }

  const assign = (title, value) => {
    const column = title.toLowerCase()
    if (/^line/.test(column)) parsed.line = value
    else if (/^branch/.test(column)) parsed.branch = value
    else if (/^(func|function)/.test(column)) parsed.funcs = value
  }

  if (header) {
    for (let index = 0; index < header.length; index += 1) {
      const value = parsePercent(cells[index])
      if (value !== null) assign(header[index], value)
    }
  }

  // 没有表头（或表头被裁掉）时退回固定列序：file | line % | branch % | funcs %。
  if (parsed.line === null) {
    const numeric = cells.slice(1).map(parsePercent).filter((value) => value !== null)
    if (numeric.length >= 3) {
      [parsed.line, parsed.branch, parsed.funcs] = numeric
    } else if (numeric.length > 0) {
      parsed.line = numeric[0]
    }
  }

  return parsed.line === null ? null : parsed
}

function formatPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'n/a'
  return `${Number(value.toFixed(2))}%`
}

function badgeColor(linePercent) {
  for (const [minimum, color] of BADGE_TIERS) {
    if (linePercent >= minimum) return color
  }
  return 'orange'
}

function badgeJson(linePercent) {
  return {
    schemaVersion: 1,
    label: 'coverage',
    message: `${Number(linePercent.toFixed(2))}%`,
    color: badgeColor(linePercent),
  }
}

function resolveOutput(raw, fallback) {
  return resolve(process.cwd(), raw && raw.trim() !== '' ? raw : fallback)
}

function writeArtifact(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** 跑子进程：输出一边流到当前 stdout/stderr，一边完整捕获用来解析。 */
function runCoverageTests() {
  return new Promise((resolvePromise, rejectPromise) => {
    console.log(`[coverage] $ node ${COVERAGE_ARGS.join(' ')}`)
    const child = spawn(process.execPath, COVERAGE_ARGS, {
      cwd: ROOT,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    const stdoutChunks = []
    const stderrChunks = []
    child.stdout.on('data', (chunk) => {
      process.stdout.write(chunk)
      stdoutChunks.push(chunk)
    })
    child.stderr.on('data', (chunk) => {
      process.stderr.write(chunk)
      stderrChunks.push(chunk)
    })
    child.on('error', (error) => {
      rejectPromise(new Error(`无法启动覆盖率测试子进程：${error.message}`))
    })
    child.on('close', (code, signal) => {
      resolvePromise({
        code: typeof code === 'number' ? code : 1,
        signal,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      })
    })
  })
}

function parseMinimum(raw) {
  if (raw === undefined || raw.trim() === '') return null
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    console.error(`[coverage] COVERAGE_MIN 无效："${raw}"（应为 0–100 之间的数字，例如 80 或 79.5）`)
    process.exit(1)
  }
  return value
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    printHelp()
    return 0
  }
  const unknown = args.filter((arg) => !arg.startsWith('-'))
  const unknownFlags = args.filter((arg) => arg.startsWith('-') && !['-h', '--help'].includes(arg))
  if (unknown.length > 0 || unknownFlags.length > 0) {
    console.error(`[coverage] 不认识的参数：${[...unknown, ...unknownFlags].join(' ')}`)
    console.error('[coverage] 用 --help 查看用法。')
    return 2
  }

  const minimum = parseMinimum(process.env.COVERAGE_MIN)
  const jsonPath = resolveOutput(process.env.COVERAGE_JSON, DEFAULT_JSON)
  const txtPath = resolveOutput(process.env.COVERAGE_TXT, DEFAULT_TXT)

  let child
  try {
    child = await runCoverageTests()
  } catch (error) {
    console.error(`[coverage] ${error.message}`)
    return 1
  }

  if (child.signal) {
    console.error(`[coverage] 测试子进程被信号 ${child.signal} 终止。`)
  }

  const combined = child.stdout + (child.stderr ? `\n${child.stderr}` : '')
  const summary = parseCoverageSummary(child.stdout) ?? parseCoverageSummary(combined)

  if (!summary) {
    const message = '[coverage] 无法从测试输出里解析出 "all files" 覆盖率行；不写徽章 JSON。'
    console.error(message)
    const rawReport = [
      '# dsh-motion coverage report',
      '',
      `command: node ${COVERAGE_ARGS.join(' ')}`,
      `node: ${process.version}`,
      '',
      message,
      '',
      '--- raw output ---',
      combined,
      '',
    ].join('\n')
    try {
      writeArtifact(txtPath, rawReport)
      console.error(`[coverage] 原始报告已写入 ${txtPath}`)
    } catch (error) {
      console.error(`[coverage] 写 ${txtPath} 失败：${error.message}`)
    }
    return child.code !== 0 ? child.code : 1
  }

  const badge = badgeJson(summary.line)
  writeArtifact(jsonPath, `${JSON.stringify(badge, null, 2)}\n`)

  const thresholdLine = minimum === null
    ? 'COVERAGE_MIN 未设置（report-only，不拦截）'
    : `行覆盖率下限 ${formatPercent(minimum)} → ${summary.line >= minimum ? 'PASS' : 'FAIL'}`
  const summaryText = [
    `行覆盖率 (line):     ${formatPercent(summary.line)}`,
    `分支覆盖率 (branch): ${formatPercent(summary.branch)}`,
    `函数覆盖率 (func):   ${formatPercent(summary.funcs)}`,
    `徽章 (shields.io):  message=${badge.message} color=${badge.color}`,
    thresholdLine,
  ].join('\n')

  const rawReport = [
    '# dsh-motion coverage report',
    '',
    `command: node ${COVERAGE_ARGS.join(' ')}`,
    `node: ${process.version}`,
    `parsed from: ${summary.raw}`,
    '',
    summaryText,
    '',
    '--- raw output ---',
    combined,
    '',
  ].join('\n')
  writeArtifact(txtPath, rawReport)

  console.log('')
  console.log('[coverage] ── summary ──────────────────────────────')
  console.log(`[coverage] line   : ${formatPercent(summary.line)}`)
  console.log(`[coverage] branch : ${formatPercent(summary.branch)}`)
  console.log(`[coverage] funcs  : ${formatPercent(summary.funcs)}`)
  console.log(`[coverage] badge  : ${jsonPath} (${badge.message} / ${badge.color})`)
  console.log(`[coverage] report : ${txtPath}`)
  console.log(`[coverage] ${thresholdLine}`)
  console.log('[coverage] ─────────────────────────────────────────')

  if (child.code !== 0) {
    console.log(`[coverage] 测试子进程退出码 ${child.code}；保留该退出码，CI 判红。`)
    return child.code
  }
  if (minimum !== null && summary.line < minimum) {
    console.error(
      `[coverage] FAIL：行覆盖率 ${formatPercent(summary.line)} 低于 COVERAGE_MIN=${formatPercent(minimum)}。`,
    )
    return 1
  }
  return 0
}

process.exitCode = await main()
