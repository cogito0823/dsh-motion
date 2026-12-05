// Lemo style library: 99 indexed styles, 3 locally cached demos.
// A style is a *runnable demo*, never a v2 hand-written scene.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { lemoCacheRoot, lemoCachedStyleDir } from './cache.mjs'

const ID = 'library/lemo/index.json'

/** @param {string} [root] @param {{cacheRoot?: string}} [options] */
export function loadLemoLibrary(root = 'v2', options = {}) {
  const base = resolve(root)
  const cacheRoot = lemoCacheRoot(options.cacheRoot)
  const file = join(base, ID)
  if (!existsSync(file)) throw new Error(`Lemo 索引不存在：${file}`)
  const data = JSON.parse(readFileSync(file, 'utf8'))
  if (data.schema !== 1 || !Array.isArray(data.items)) throw new Error('Lemo 索引格式错误')
  const items = data.items.map((item) => {
    const demoDir = join(lemoCachedStyleDir(item.slug, { cacheRoot }), 'demo')
    return { ...item, demoDir, cached: existsSync(join(demoDir, 'index.html')) }
  })
  return {
    schema: 1,
    source: data.source,
    license: data.license,
    items,
    cached: items.filter((item) => item.cached),
  }
}

const TOKEN = /[a-z0-9\u3400-\u9fff]+/gi
function tokens(text) {
  return new Set(String(text ?? '').toLowerCase().match(TOKEN) ?? [])
}

/** @param {string} query @param {{root?: string, limit?: number, cacheRoot?: string}} [options] */
export function searchLemo(query, { root = 'v2', limit = 8, cacheRoot } = {}) {
  const library = loadLemoLibrary(root, { cacheRoot })
  const q = tokens(query)
  if (!q.size) return { ...library, query, results: [], needsInput: true }
  const results = library.items.map((item) => {
    const hay = tokens([item.name, item.nameZh, item.category, item.demoTitle, item.slug, item.id].join(' '))
    const hits = [...q].filter((token) => hay.has(token) || [...hay].some((value) => value.includes(token)))
    const score = hits.length / q.size + (item.cached ? 0.05 : 0)
    return { ...item, score: Math.round(score * 1000) / 1000, reasons: hits.map((hit) => `match:${hit}`) }
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return { ...library, query, results: results.slice(0, limit), needsInput: results.length === 0 }
}

/** @param {string} slug @param {{root?: string, cacheRoot?: string}} [options] */
export function resolveLemo(slug, { root = 'v2', cacheRoot } = {}) {
  const library = loadLemoLibrary(root, { cacheRoot })
  const id = String(slug).startsWith('lemo/') ? String(slug) : `lemo/${slug}`
  const item = library.items.find((entry) => entry.id === id || entry.slug === slug)
  if (!item) throw new Error(`库内没有 Lemo 风格：${id}`)
  if (!item.cached) {
    throw new Error(`Lemo 风格 ${item.id} 只有索引，demo 未缓存。先运行：node v2/bin/video.mjs fetch ${item.slug}`)
  }
  return item
}
