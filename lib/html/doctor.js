/**
 * v4 环境预检：Node / ffmpeg / ffprobe / Chrome / 字体 / Lemo 索引 / v2 渲染层。
 *
 * v4 管线是「agent 写 HTML/Canvas scene → Chrome 逐帧截图 → ffmpeg 编码」，
 * **不依赖 Python / venv / manimgx**（PLAN §2/§5）。本模块也不 import 任何 Python 相关模块。
 *
 * 只读检查，不启动渲染。Chrome 用 v2 的查找器（MOTION_CHROME / Playwright cache / 系统安装）。
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { findChrome, chromeLookupHint } from '../../v2/src/render/browser.mjs'
import { LEMO_INDEX_FILE, libraryStats } from './library.js'

const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const MIN_NODE_MAJOR = 22

const V2_MODULES = [
  'v2/src/render/browser.mjs',
  'v2/src/render/html.mjs',
  'v2/src/render/assemble.mjs',
  'v2/src/render/probe.mjs',
  'v2/library/lemo/index.json',
]

/** 跑一个子进程并收集输出（短命令，超时即杀）。 */
function runCommand(bin, args, { timeoutMs = 15_000 } = {}) {
  return new Promise((resolvePromise) => {
    let child
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise(result)
    }
    let stdout = ''
    let stderr = ''
    let timer
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      finish({ ok: false, error: error.message, stdout: '', stderr: '' })
      return
    }
    timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
      finish({ ok: false, timedOut: true, stdout, stderr })
    }, timeoutMs)
    child.stdout?.on('data', (chunk) => {
      stdout = (stdout + chunk.toString('utf8')).slice(-20_000)
    })
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-20_000)
    })
    child.once('error', (error) => finish({ ok: false, error: error.message, stdout, stderr }))
    child.once('close', (code) => finish({ ok: code === 0, code, stdout, stderr }))
  })
}

function checkNode() {
  const major = Number((process.version.match(/^v(\d+)/) ?? [])[1] ?? 0)
  return {
    ok: major >= MIN_NODE_MAJOR,
    version: process.version,
    required: `>=${MIN_NODE_MAJOR}`,
    ...(major >= MIN_NODE_MAJOR ? {} : { hint: `Node 需要 >= ${MIN_NODE_MAJOR}（当前 ${process.version}）` }),
  }
}

async function checkFfmpeg(bin, label) {
  const result = await runCommand(bin, ['-version'], { timeoutMs: 15_000 })
  if (!result.ok) {
    return {
      ok: false,
      bin,
      error: result.error ?? (result.timedOut ? '超时' : `退出码 ${result.code}`),
      hint: `请安装 ${label}，或用环境变量 ${label === 'ffmpeg' ? 'MOTION_FFMPEG' : 'MOTION_FFPROBE'} 指定可执行文件。`,
    }
  }
  const firstLine = result.stdout.split('\n')[0] ?? ''
  const version = (firstLine.match(/version\s+(\S+)/i) ?? [])[1] ?? null
  return { ok: true, bin, version, banner: firstLine.trim() || null }
}

function checkChrome() {
  const chrome = findChrome()
  if (!chrome) {
    return { ok: false, path: null, version: null, hint: chromeLookupHint() }
  }
  return {
    ok: true,
    path: chrome,
    version: null,
    async verify() {
      const result = await runCommand(chrome, ['--version'], { timeoutMs: 12_000 })
      const text = `${result.stdout}\n${result.stderr}`.trim()
      const version = (text.match(/(\d+\.\d+\.\d+\.\d+)/) ?? [])[1] ?? null
      return { ok: result.ok, version, output: text.split('\n')[0] || null }
    },
  }
}

/* -------------------------------------------------------------------------- */
/* 字体                                                                        */
/* -------------------------------------------------------------------------- */

const CJK_FONT_PATTERN = /pingfang|hiragino|songti|heiti|kaiti|stsong|stkaiti|stheiti|noto[\s_-]*(?:sans|serif)?[\s_-]*cjk|notosanscjk|source[\s_-]*han|sourcehan|arial[\s_-]*unicode|msyh|microsoft[\s_-]*yahei|simsun|simhei|fangsong|dengxian|dfkai|mingliu|wqy|wenquanyi|苹方|宋体|黑体|楷体/i
const LATIN_FONT_PATTERN = /helvetica|arial|georgia|times|courier|sfns|sf-pro|dejavu|liberation|inter|roboto|montserrat|noto[\s_-]*sans(?![a-z]*cjk)/i
const FONT_EXT = /\.(?:ttf|otf|ttc|woff2?|dfont)$/i

function fontDirs() {
  const dirs = []
  if (process.platform === 'darwin') {
    dirs.push(
      '/System/Library/Fonts',
      '/System/Library/Fonts/Supplemental',
      '/Library/Fonts',
      join(homedir(), 'Library/Fonts'),
    )
  } else if (process.platform === 'win32') {
    dirs.push(
      join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts'),
      join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'Windows', 'Fonts'),
    )
  } else {
    dirs.push(
      '/usr/share/fonts',
      '/usr/local/share/fonts',
      join(homedir(), '.fonts'),
      join(homedir(), '.local/share/fonts'),
    )
  }
  return dirs.filter((dir) => {
    try {
      return existsSync(dir) && statSync(dir).isDirectory()
    } catch {
      return false
    }
  })
}

function scanFontFiles(dir, depth, state) {
  if (state.visited > 4000) return
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (state.visited > 4000) return
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (depth > 0) scanFontFiles(full, depth - 1, state)
      continue
    }
    if (!FONT_EXT.test(entry.name)) continue
    state.visited += 1
    const name = entry.name.toLowerCase()
    if (CJK_FONT_PATTERN.test(name)) state.cjk.add(entry.name.replace(FONT_EXT, ''))
    else if (LATIN_FONT_PATTERN.test(name)) state.latin.add(entry.name.replace(FONT_EXT, ''))
  }
}

async function checkFonts({ fcList = true } = {}) {
  const state = { cjk: new Set(), latin: new Set(), visited: 0 }
  const dirs = fontDirs()
  for (const dir of dirs) scanFontFiles(dir, 3, state)

  let fcListOk = false
  if (fcList && process.platform !== 'win32') {
    const result = await runCommand('fc-list', [':lang=zh', 'family'], { timeoutMs: 8_000 })
    if (result.ok && result.stdout.trim()) {
      fcListOk = true
      for (const line of result.stdout.split('\n').slice(0, 200)) {
        const family = line.split(',')[0]?.trim()
        if (family) state.cjk.add(family)
      }
    }
  }

  const cjk = [...state.cjk].sort()
  const latin = [...state.latin].sort()
  return {
    ok: cjk.length > 0,
    scannedDirs: dirs,
    fcList: fcListOk,
    cjkFonts: cjk.slice(0, 30),
    latinFonts: latin.slice(0, 15),
    cjkCount: cjk.length,
    ...(cjk.length > 0
      ? {}
      : { hint: '未发现中日韩字体：scene 中文可能变成豆腐块。安装 Noto Sans CJK / 苹方等，或在 scene 里只用系统拉丁字体。' }),
  }
}

/* -------------------------------------------------------------------------- */
/* doctor                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * 运行全部环境检查。
 *
 * @param {{workspace?:string, skipChromeVersion?:boolean, skipFonts?:boolean,
 *          ffmpeg?:string, ffprobe?:string}} [options]
 * @returns {Promise<object>}
 */
export async function doctor(options = {}) {
  const startedAt = Date.now()
  const warnings = []
  const hints = []

  const node = checkNode()
  if (!node.ok) hints.push(node.hint)

  const ffmpeg = await checkFfmpeg(options.ffmpeg ?? process.env.MOTION_FFMPEG ?? 'ffmpeg', 'ffmpeg')
  if (!ffmpeg.ok) hints.push(ffmpeg.hint)
  const ffprobe = await checkFfmpeg(options.ffprobe ?? process.env.MOTION_FFPROBE ?? 'ffprobe', 'ffprobe')
  if (!ffprobe.ok) hints.push(ffprobe.hint)

  let chrome = checkChrome()
  if (chrome.ok && options.skipChromeVersion !== true && typeof chrome.verify === 'function') {
    const verified = await chrome.verify()
    chrome = { ...chrome, version: verified.version, versionOk: verified.ok }
    if (!verified.ok) warnings.push('Chrome 文件存在但 `--version` 执行失败；渲染前请手动验证。')
    delete chrome.verify
  } else {
    delete chrome.verify
  }
  if (!chrome.ok) hints.push(chrome.hint)

  const fonts = options.skipFonts === true
    ? { ok: false, skipped: true, cjkFonts: [], latinFonts: [], hint: '已跳过字体检查' }
    : await checkFonts()
  if (!fonts.ok && options.skipFonts !== true) {
    warnings.push(fonts.hint)
  }

  let library
  try {
    const stats = libraryStats()
    library = { ok: stats.total > 0, index: LEMO_INDEX_FILE, ...stats }
  } catch (error) {
    library = { ok: false, index: LEMO_INDEX_FILE, error: error.message, hint: 'v2/library/lemo/index.json 缺失或损坏。' }
    hints.push(library.hint)
  }

  const missingV2 = V2_MODULES.filter((rel) => !existsSync(join(PACKAGE_ROOT, rel)))
  const v2 = {
    ok: missingV2.length === 0,
    missing: missingV2,
    ...(missingV2.length ? { hint: `缺少 v2 渲染模块/索引：${missingV2.join(', ')}` } : {}),
  }
  if (!v2.ok) hints.push(v2.hint)

  const skills = countSkills()
  const python = {
    required: false,
    ok: true,
    note: 'v4 的 HTML/Canvas 管线不需要 Python/venv/manimgx。',
  }

  const ready = {
    node: node.ok,
    ffmpeg: ffmpeg.ok,
    ffprobe: ffprobe.ok,
    chrome: chrome.ok,
    fonts: fonts.ok,
    library: library.ok,
    v2: v2.ok,
  }
  const ok = ready.node && ready.ffmpeg && ready.ffprobe && ready.chrome && ready.library && ready.v2

  return {
    ok,
    ready,
    checks: { node, ffmpeg, ffprobe, chrome, fonts, library, v2, skills, python },
    warnings,
    hints: [...new Set(hints.filter(Boolean))],
    platform: `${process.platform}/${process.arch}`,
    elapsedMs: Date.now() - startedAt,
  }
}

function countSkills() {
  const dir = join(PACKAGE_ROOT, 'skills')
  if (!existsSync(dir)) return { count: 0, names: [] }
  const names = []
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (existsSync(join(dir, entry.name, 'SKILL.md'))) names.push(entry.name)
    }
  } catch {
    return { count: 0, names: [] }
  }
  return { count: names.length, names: names.sort() }
}

/** 给 CLI/测试用的极简摘要（doctor 太长时）。 */
export function summarizeDoctor(result) {
  return {
    ok: result.ok,
    ready: result.ready,
    warnings: result.warnings,
    hints: result.hints,
    elapsedMs: result.elapsedMs,
  }
}
