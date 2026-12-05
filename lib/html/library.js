/**
 * Lemo 风格参考检索（只读索引，不下载/不播放 demo）。
 *
 * 数据源：`v2/library/lemo/index.json`（99 个风格：名称/中文名/分类/demo 标题/来源）。
 * v4 的定位（docs/plugin/PLAN.md）：Lemo 只提供**风格与运动语法参考**，
 * agent 读 STYLE.md/tokens 后自己写全新 scene；插件不把 demo 当成品。
 *
 * 所以这里返回的是“索引 + 参考入口 URL”，不是可渲染的 demo 路径。
 * 已缓存到本机（v2 cache）的 STYLE.md 会给 localStylePath，方便 agent 直接读。
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MotionError } from './errors.js'

export const LEMO_INDEX_FILE = fileURLToPath(new URL('../../v2/library/lemo/index.json', import.meta.url))

const LEMO_RAW_BASE = 'https://raw.githubusercontent.com/lemomo-ai/lemo-opuscar/main/styles'
const TOKEN = /[a-z0-9\u3400-\u9fff]+/gi
const DEFAULT_LIMIT = 8
const MAX_LIMIT = 20

/** 默认缓存根与 v2 保持一致：~/.cache/dsh-motion/lemo/<slug>/{STYLE.md,demo/}。 */
export function lemoCacheRoot(explicit) {
  return explicit ?? process.env.DSH_MOTION_LEMO_CACHE ?? join(homedir(), '.cache', 'dsh-motion', 'lemo')
}

let cache = { file: null, mtimeMs: -1, data: null }

function readIndex(indexPath) {
  const file = indexPath ? fileURLToPath(new URL(indexPath, import.meta.url)) : LEMO_INDEX_FILE
  let stat
  try {
    stat = statSync(file)
  } catch (error) {
    throw new MotionError('library.missing', `Lemo 索引不存在：${file}`, { cause: error })
  }
  if (cache.file === file && cache.mtimeMs === stat.mtimeMs) return cache.data
  let data
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new MotionError('library.missing', `Lemo 索引不是合法 JSON：${file}（${error.message}）`, { cause: error })
  }
  const items = Array.isArray(data.items) ? data.items : (Array.isArray(data.styles) ? data.styles : null)
  if (data.schema !== 1 || !Array.isArray(items)) {
    throw new MotionError('library.missing', `Lemo 索引格式错误（需要 schema:1 + items[]）：${file}`)
  }
  const normalized = { ...data, items, categories: countCategories(items) }
  cache = { file, mtimeMs: stat.mtimeMs, data: normalized }
  return normalized
}

function countCategories(items) {
  const counts = new Map()
  for (const item of items) {
    const category = item?.category ?? 'uncategorized'
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

function tokens(text) {
  return new Set(String(text ?? '').toLowerCase().match(TOKEN) ?? [])
}

const CJK_CHAR = /[\u3400-\u9fff]/
const LATIN_STOPWORDS = new Set(['a', 'an', 'the', 'of', 'and', 'to', 'in', 'on', 'for', 'with', 'is', 'it'])

/**
 * 查询分词：单字母拉丁词丢弃（会命中几乎所有条目），停用词丢弃；
 * 匹配规则：CJK 词允许子串（中文名常是短语），拉丁词 >=4 字母才允许子串，
 * 短词（2–3 字母）只认整词，避免 "not" 命中 "keynote" 这类噪声。
 */
function queryTokens(text) {
  const raw = /** @type {string[]} */ (String(text ?? '').toLowerCase().match(TOKEN) ?? [])
  return raw.filter((token) => {
    if (CJK_CHAR.test(token)) return true
    if (LATIN_STOPWORDS.has(token)) return false
    return token.length >= 2
  })
}

function matchesToken(hay, token) {
  if (hay.has(token)) return true
  if (CJK_CHAR.test(token)) return [...hay].some((value) => value.includes(token))
  if (token.length < 4) return false
  return [...hay].some((value) => value.includes(token))
}

/** 一个索引项 → 面向 agent 的风格参考卡（不含 demo 内容）。 */
function toStyleReference(item, cacheRoot) {
  const folder = item.folder ?? item.slug
  const localRoot = join(cacheRoot, item.slug)
  const localStylePath = join(localRoot, 'STYLE.md')
  const localStyleJson = join(localRoot, 'style.json')
  const demoCached = existsSync(join(localRoot, 'demo', 'index.html'))
  return {
    id: item.id ?? `lemo/${item.slug}`,
    slug: item.slug,
    name: item.name,
    nameZh: item.nameZh ?? null,
    category: item.category ?? null,
    demoTitle: item.demoTitle ?? null,
    license: item.license ?? null,
    usage: 'style-reference-only',
    reference: {
      styleSource: `${LEMO_RAW_BASE}/${folder}/STYLE.md`,
      tokensSource: `${LEMO_RAW_BASE}/${folder}/style.json`,
      sourcePage: item.source ?? null,
      localStylePath: existsSync(localStylePath) ? localStylePath : null,
      localTokensPath: existsSync(localStyleJson) ? localStyleJson : null,
      demoEntry: item.demoEntry ?? null,
      demoCached,
    },
  }
}

/**
 * 检索 Lemo 风格参考。空 query 返回 needsInput + 分类概览（不默认选任何一个）。
 *
 * @param {string} query
 * @param {{limit?:number, cacheRoot?:string, indexPath?:string}} [options]
 * @returns {{
 *   ok:true, query:string, needsInput:boolean, total:number, limit:number,
 *   source:{type?:string,name?:string,url?:string,license?:object},
 *   categories:Array<{name:string,count:number}>,
 *   results:Array<object>, hint?:string
 * }}
 */
export function searchLibrary(query, options = {}) {
  const library = readIndex(options.indexPath)
  const cacheRoot = lemoCacheRoot(options.cacheRoot)
  const limit = clampLimit(options.limit)
  const source = {
    type: library.source?.type ?? 'lemo',
    name: library.source?.name ?? 'Lemo-Opuscar',
    url: library.source?.url ?? null,
    license: library.license ?? null,
  }
  const q = queryTokens(query)
  if (q.length === 0) {
    return {
      ok: true,
      query: String(query ?? ''),
      needsInput: true,
      total: library.items.length,
      limit,
      source,
      categories: library.categories,
      results: [],
      hint: '给 motion_library 一个风格关键词（如 "blueprint"、"art deco"、"title"、"中文名"）来选 1–3 个风格参考；不要默认挑一个。',
    }
  }

  const results = library.items
    .map((item) => {
      const hay = tokens([item.name, item.nameZh, item.category, item.demoTitle, item.slug, item.id].join(' '))
      const hits = q.filter((token) => matchesToken(hay, token))
      const reference = toStyleReference(item, cacheRoot)
      const cachedBoost = reference.reference.localStylePath ? 0.05 : 0
      const score = Math.round((hits.length / q.length + cachedBoost) * 1000) / 1000
      const reasons = hits.map((hit) => `match:${hit}`)
      if (reference.reference.localStylePath) reasons.push('cached:STYLE.md')
      return { ...reference, score, reasons }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))

  return {
    ok: true,
    query: String(query),
    needsInput: results.length === 0,
    total: library.items.length,
    limit,
    source,
    categories: library.categories,
    results: results.slice(0, limit),
    ...(results.length === 0
      ? { hint: `没有风格命中 "${query}"。换更宽的词（分类/英文名/中文名），或用空 query 看 categories。` }
      : {}),
  }
}

/**
 * 按 id / slug 取一个风格参考卡。
 * @param {string} idOrSlug
 * @param {{cacheRoot?:string, indexPath?:string}} [options]
 */
export function getLibraryStyle(idOrSlug, options = {}) {
  const library = readIndex(options.indexPath)
  const raw = String(idOrSlug ?? '').trim()
  const wanted = raw.startsWith('lemo/') ? raw : `lemo/${raw}`
  const item = library.items.find((entry) => entry.id === wanted || entry.slug === raw)
  if (!item) {
    throw new MotionError('library.missing', `Lemo 索引里没有风格：${idOrSlug}`, {
      hint: '先用 motion_library 搜索（query 可为分类/名称关键词）。',
    })
  }
  return toStyleReference(item, lemoCacheRoot(options.cacheRoot))
}

/** 索引规模与来源（doctor 用）。 */
export function libraryStats(options = {}) {
  const library = readIndex(options.indexPath)
  return {
    total: library.items.length,
    categories: library.categories.length,
    cachedDocs: library.items.filter((item) => existsSync(join(lemoCacheRoot(options.cacheRoot), item.slug, 'STYLE.md'))).length,
    source: library.source?.name ?? null,
    license: library.license?.id ?? null,
  }
}

function clampLimit(value) {
  const number = Number(value ?? DEFAULT_LIMIT)
  if (!Number.isFinite(number)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(number)))
}
