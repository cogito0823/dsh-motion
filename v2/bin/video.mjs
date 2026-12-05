#!/usr/bin/env node
// Lemo style CLI: search index, fetch demo, render demo via the generic adapter.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { loadLemoLibrary, resolveLemo, searchLemo } from '../src/lemo-library.mjs'
import { lemoCacheRoot, lemoCachedStyleDir } from '../src/cache.mjs'
import { renderLemoDemo } from '../src/render/lemo-demo.mjs'

const ROOT = resolve(new URL('../..', import.meta.url).pathname)
const V2 = join(ROOT, 'v2')
const REPO = 'https://github.com/lemomo-ai/lemo-opuscar.git'

function json(value) { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`) }
function fail(message, code = 1) { process.stderr.write(`${message}\n`); process.exitCode = code; return code }

function parse(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') out.json = true
    else if (arg === '--help' || arg === '-h') out.help = true
    else if (arg.startsWith('--')) { out[arg.slice(2)] = argv[++i] }
    else out._.push(arg)
  }
  return out
}

/** @param {string} slug @param {{cacheRoot?: string}} [opts] */
function fetchDemo(slug, { cacheRoot } = {}) {
  const cache = lemoCacheRoot(cacheRoot)
  const lib = loadLemoLibrary(V2, { cacheRoot: cache })
  const item = lib.items.find((entry) => entry.slug === slug || entry.id === `lemo/${slug}`)
  if (!item) throw new Error(`索引里没有：${slug}`)
  const target = lemoCachedStyleDir(item.slug, { cacheRoot: cache })
  if (existsSync(join(target, 'demo/index.html'))) return { ...item, cacheRoot: cache, fetched: false }
  const temp = mkdtempSync(join(tmpdir(), 'lemo-fetch-'))
  try {
    const clone = spawnSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', REPO, temp], { encoding: 'utf8' })
    if (clone.status !== 0) throw new Error(`git clone 失败：${clone.stderr?.slice(-800)}`)
    const sparse = spawnSync('git', ['-C', temp, 'sparse-checkout', 'set', `styles/${item.slug}/demo`, 'core'], { encoding: 'utf8' })
    if (sparse.status !== 0) throw new Error(`sparse-checkout 失败：${sparse.stderr?.slice(-800)}`)
    mkdirSync(target, { recursive: true })
    cpSync(join(temp, 'styles', item.slug, 'demo'), join(target, 'demo'), { recursive: true })
    for (const name of ['style.json', 'STYLE.md', 'poster.jpg']) {
      const src = join(temp, 'styles', item.slug, name)
      if (existsSync(src)) cpSync(src, join(target, name))
    }
    const coreSrc = join(temp, 'core')
    if (existsSync(coreSrc)) cpSync(coreSrc, join(cache, 'core'), { recursive: true })
    return { ...item, cacheRoot: cache, fetched: true }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

async function main() {
  const args = parse(process.argv.slice(2))
  const command = args._[0]
  if (!command || args.help) {
    process.stdout.write(`Lemo 风格库\n\n命令：\n  list [--json]\n  search <query> [--limit N] [--json]\n  fetch <slug> [--json]\n  render <slug> [--duration N] [--fps N] [--frames N] [--out DIR] [--json]\n\n示例：\n  node v2/bin/video.mjs search "blueprint"\n  node v2/bin/video.mjs fetch blueprint\n  node v2/bin/video.mjs render blueprint --duration 8 --json\n`)
    return command ? 0 : 2
  }
  try {
    if (command === 'list') {
      const lib = loadLemoLibrary(V2, { cacheRoot: args.cache })
      const result = { schema: 1, count: lib.items.length, cached: lib.cached.length, items: lib.items }
      if (args.json) json(result)
      else for (const item of lib.items) console.log(`${item.cached ? '●' : '○'} ${item.id}  ${item.name} / ${item.nameZh}  [${item.category}]`)
      return 0
    }
    if (command === 'search') {
      const query = args._.slice(1).join(' ')
      const result = searchLemo(query, { root: V2, limit: Number(args.limit ?? 8), cacheRoot: args.cache })
      if (args.json) json({ schema: 1, query, results: result.results, needsInput: result.needsInput })
      else for (const item of result.results) console.log(`${item.cached ? '●' : '○'} ${item.id}  ${item.name} / ${item.nameZh}  ${item.reasons.join(', ')}`)
      return 0
    }
    if (command === 'fetch') {
      const slug = args._[1]
      if (!slug) throw new Error('用法：fetch <slug>')
      const item = fetchDemo(slug, { cacheRoot: args.cache })
      if (args.json) json(item)
      else console.log(`${item.fetched ? '已下载' : '已存在'} ${item.id} → ${item.demoDir ?? join(item.cacheRoot ?? lemoCacheRoot(args.cache), item.slug, 'demo')}`)
      return 0
    }
    if (command === 'render') {
      const slug = args._[1]
      if (!slug) throw new Error('用法：render <slug> [--duration 8]')
      const item = resolveLemo(slug, { root: V2, cacheRoot: args.cache })
      const outDir = resolve(args.out ?? join(V2, 'out/lemo', item.slug))
      const result = await renderLemoDemo(item.demoDir, {
        outDir,
        duration: args.duration == null ? 8 : Number(args.duration),
        fps: args.fps == null ? 30 : Number(args.fps),
        frames: args.frames == null ? undefined : Number(args.frames),
      })
      if (args.json) json(result)
      else console.log(`${item.id} → ${result.mp4}（${result.frames} 帧 / ${result.duration}s / ${result.fps}fps）`)
      return 0
    }
    throw new Error(`未知命令：${command}`)
  } catch (error) {
    if (args.json) json({ ok: false, error: { message: String(error.message ?? error) } })
    return fail(String(error.message ?? error))
  }
}

main().then((code) => { process.exitCode = code }).catch((error) => { process.exitCode = fail(String(error?.stack ?? error)) })
