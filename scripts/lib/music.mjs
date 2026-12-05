/**
 * 自动配乐：从 Openverse（CC0，免 key）检索 → 过滤 → 打分 → 下载快照。
 *
 * 插件不维护任何曲目清单：
 *   - 发现：运行时查 Openverse，服务端只提供元数据；
 *   - 落位：选中后把文件 + 许可 + sha256 写进项目 audio/bgm/selection.json；
 *   - 复用：下次直接读快照；跨项目从用户级 library 复用；
 *   - 兜底：全部失败时由调用方生成合成垫（scripts/bed.mjs）。
 *
 * 只收 CC0：免署名、可商用、可再分发；CC BY 需要 credits，不在自动路径里。
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'

export const OPENVERSE_AUDIO = 'https://api.openverse.org/v1/audio/'
export const SELECTION_FILE = 'audio/bgm/selection.json'
export const TRACK_FILE = 'audio/bgm/track'
const MAX_BYTES = 25 * 1024 * 1024
const MIN_SCORE = 4

/** 情绪词：中文/英文都从 brief 里捞。 */
export const MOODS = [
  { key: 'calm', query: 'calm', zh: ['平静', '安静', '舒缓', '温柔', '宁静', '治愈'], en: ['calm', 'gentle', 'ambient', 'relax', 'soft', 'soothing'] },
  { key: 'tension', query: 'suspense', zh: ['紧张', '悬疑', '神秘', '危险', '压迫'], en: ['tension', 'suspense', 'mysterious', 'dark', 'thriller'] },
  { key: 'uplift', query: 'uplifting', zh: ['轻快', '积极', '希望', '明亮', '活力'], en: ['uplift', 'happy', 'bright', 'inspiring', 'energetic'] },
  { key: 'tech', query: 'electronic', zh: ['科技', '未来', '数据', '数码', '赛博'], en: ['technology', 'digital', 'future', 'electronic', 'sci-fi'] },
  { key: 'documentary', query: 'cinematic', zh: ['历史', '纪录', '叙事', '严肃', '科普'], en: ['documentary', 'cinematic', 'orchestral', 'piano'] },
  { key: 'minimal', query: 'minimal', zh: ['极简', '简洁', '克制'], en: ['minimal', 'clean', 'sparse'] },
]

/** 这些标签说明它是环境声/素材，不是配乐。 */
const REJECT_TAGS = [
  'field-recording', 'fieldrecording', 'nature', 'rain', 'ocean', 'sea', 'waves', 'street',
  'city', 'traffic', 'car', 'cars', 'bird', 'birds', 'crowd', 'people', 'wind', 'water',
  'forest', 'jungle', 'doorbell', 'breathing', 'footsteps', 'noise', 'room-tone', 'ambience',
  'sound-effect', 'sfx', 'foley',
]

const MUSIC_TAGS = [
  'music', 'piano', 'guitar', 'beat', 'beats', 'synth', 'synthesizer', 'cinematic', 'loop',
  'melody', 'chord', 'soundtrack', 'orchestral', 'strings', 'drone', 'electronic', 'lofi', 'hiphop',
]

function isHttpUrl(value) {
  try {
    const url = new URL(String(value))
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function round(value) {
  return Math.round(value * 1000) / 1000
}

export function hashOf(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

/** 从 brief 推断情绪，返回按命中数排序的 mood key。 */
export function detectMoods(brief = {}, override) {
  if (override) {
    const key = String(override).trim().toLowerCase()
    if (MOODS.some((mood) => mood.key === key)) return [key]
    return [key]
  }
  const text = [
    ...(Array.isArray(brief.tone) ? brief.tone : []),
    brief.subject,
    brief.styleText,
    brief.contentType,
    ...(Array.isArray(brief.mustInclude) ? brief.mustInclude : []),
  ].filter(Boolean).join(' ').toLowerCase()

  const scored = MOODS.map((mood) => {
    const hits = [...mood.zh, ...mood.en].filter((word) => text.includes(word.toLowerCase())).length
    return { key: mood.key, hits }
  }).filter((item) => item.hits > 0)
  scored.sort((a, b) => b.hits - a.hits)
  if (scored.length) return scored.map((item) => item.key)
  return ['documentary', 'calm']
}

/** mood key → Openverse 查询词（单关键词，多词会显著减少结果）。 */
export function queryForMood(key) {
  const mood = MOODS.find((item) => item.key === key)
  return mood?.query ?? key
}

export function searchUrl(query, { pageSize = 20 } = {}) {
  const params = new URLSearchParams({
    q: query,
    license: 'cc0',
    source: 'freesound',
    page_size: String(pageSize),
    mature: 'false',
  })
  return `${OPENVERSE_AUDIO}?${params.toString()}`
}

function curlJson(url, timeoutMs) {
  const result = spawnSync('curl', [
    '-sS', '-L', '--max-time', String(Math.ceil(timeoutMs / 1000)),
    '-H', 'accept: application/json', url,
  ], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error((result.stderr || '').trim() || `curl 退出码 ${result.status}`)
  return JSON.parse(result.stdout)
}

/**
 * Node 的 fetch 在某些代理/沙箱环境里会被取消（Request was cancelled）；
 * 注入 fetchImpl（测试）时不走 curl，避免单测误联网。
 */
async function fetchJson(url, { fetchImpl = globalThis.fetch, timeoutMs = 12_000, allowCurl = true } = {}) {
  if (typeof fetchImpl === 'function') {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        headers: { 'user-agent': 'dsh-motion/0.12 (+https://github.com/cogito0823/dsh-motion)' },
      })
      if (!response.ok) throw new Error(`Openverse ${response.status}`)
      return await response.json()
    } catch (error) {
      if (!allowCurl) throw error
    } finally {
      clearTimeout(timer)
    }
  } else if (!allowCurl) {
    throw new Error('当前 Node 没有 fetch（需要 Node ≥ 18）')
  }
  return curlJson(url, timeoutMs)
}

export function normalizeTrack(raw) {
  if (!isPlainObject(raw) || !raw.id || !raw.url) return null
  const tags = (Array.isArray(raw.tags) ? raw.tags : [])
    .map((tag) => (typeof tag === 'string' ? tag : tag?.name))
    .filter(Boolean)
    .map((tag) => tag.toLowerCase().trim())
  return {
    id: String(raw.id),
    title: String(raw.title ?? '').trim(),
    creator: String(raw.creator ?? '').trim(),
    license: String(raw.license ?? '').trim(),
    licenseUrl: String(raw.license_url ?? '').trim(),
    attribution: String(raw.attribution ?? '').trim(),
    url: String(raw.url),
    landingUrl: String(raw.foreign_landing_url ?? '').trim(),
    duration: Number(raw.duration) || 0,
    filesize: Number(raw.filesize) || 0,
    filetype: String(raw.filetype ?? '').toLowerCase(),
    source: String(raw.source ?? raw.provider ?? '').toLowerCase(),
    tags,
  }
}

/** 硬过滤：不要环境声、不要超长/超大、不要不可直接下载的格式。 */
export function isUsableTrack(track, { duration = 0 } = {}) {
  if (!track?.url) return false
  if (!['mp3', 'ogg', 'wav', 'flac'].includes(track.filetype)) return false
  if (track.duration < 15_000 || track.duration > 300_000) return false
  if (track.filesize > MAX_BYTES) return false
  if (track.source && track.source !== 'freesound') return false
  if (track.license !== 'cc0') return false
  const tagSet = new Set(track.tags)
  if (track.tags.some((tag) => REJECT_TAGS.includes(tag))) return false
  // 名字里带 "loop" 的优先，但不做硬性要求。
  if (duration > 0 && track.duration < Math.min(duration, 20) * 1000) return false
  return tagSet.size > 0
}

/** 打分：情绪命中 > 长度 > 音乐性标签 > 循环标记；同分用项目哈希打散。 */
export function scoreTrack(track, { moods = [], duration = 0, seed = '' } = {}) {
  const tagText = track.tags.join(' ')
  const title = `${track.title} ${tagText}`.toLowerCase()
  let score = 0
  const detail = []

  for (const moodKey of moods) {
    const mood = MOODS.find((item) => item.key === moodKey)
    const words = mood ? [...mood.zh, ...mood.en] : [moodKey]
    const hit = words.find((word) => title.includes(word.toLowerCase()))
    if (hit) {
      score += 2
      detail.push(`mood:${moodKey}`)
      break
    }
  }

  const musicHits = MUSIC_TAGS.filter((tag) => tagText.includes(tag))
  score += Math.min(3, musicHits.length)
  if (musicHits.length) detail.push(`music:${musicHits.slice(0, 2).join(',')}`)

  if (tagText.includes('loop')) {
    score += 2
    detail.push('loop')
  }
  if (/instrumental|no-vocal|no vocal/.test(tagText)) {
    score += 1
    detail.push('instrumental')
  }
  if (/\b(vocal|voice|singing|choir)\b/.test(tagText)) {
    score -= 2
    detail.push('vocal-')
  }

  const seconds = track.duration / 1000
  if (duration > 0) {
    if (seconds >= duration) {
      score += 3
      detail.push('length')
    } else {
      score += round(Math.max(0, (seconds / duration) * 3))
      detail.push('short')
    }
  } else {
    score += 1
  }

  // 平局打散：同一项目稳定，不同项目不同。
  const tie = parseInt(hashOf(`${seed}:${track.id}`).slice(0, 8), 16) / 0xffffffff
  score += tie * 0.01
  return { score: round(score), detail }
}

export function pickTrack(tracks, ctx = {}) {
  const usable = tracks.filter((track) => isUsableTrack(track, ctx))
  const scored = usable.map((track) => ({ track, ...scoreTrack(track, ctx) }))
  scored.sort((a, b) => b.score - a.score || a.track.id.localeCompare(b.track.id))
  return {
    best: scored[0] ?? null,
    candidates: scored.slice(0, 5),
    considered: tracks.length,
    usable: usable.length,
  }
}

/**
 * 串行查多个情绪词，按 id 去重；任意一个失败不致命。
 *
 * @param {string[]} queries
 * @param {{fetchImpl?: typeof fetch, allowCurl?: boolean, pageSize?: number,
 *          timeoutMs?: number, log?: (line: string) => void}} [options]
 */
export async function searchTracks(queries, { fetchImpl = globalThis.fetch, allowCurl = fetchImpl === globalThis.fetch, pageSize = 20, timeoutMs = 12_000, log } = {}) {
  const seen = new Map()
  const warnings = []
  for (const query of queries) {
    try {
      const payload = await fetchJson(searchUrl(query, { pageSize }), { fetchImpl, timeoutMs, allowCurl })
      for (const raw of payload?.results ?? []) {
        const track = normalizeTrack(raw)
        if (track && !seen.has(track.id)) seen.set(track.id, track)
      }
    } catch (error) {
      warnings.push(`查询 "${query}" 失败：${error.message}`)
      if (log) log(`warn   ${warnings.at(-1)}`)
    }
  }
  return { tracks: [...seen.values()], warnings }
}

function safeExt(track) {
  if (track.filetype === 'wav') return '.wav'
  if (track.filetype === 'ogg') return '.ogg'
  if (track.filetype === 'flac') return '.flac'
  return '.mp3'
}

export async function downloadTrack(track, dest, { fetchImpl = globalThis.fetch, timeoutMs = 30_000, allowCurl = true } = {}) {
  if (!isHttpUrl(track?.url)) throw new Error(`非法下载地址：${track?.url}`)
  mkdirSync(dirname(dest), { recursive: true })
  const tmp = `${dest}.partial`
  let buffer = null
  if (typeof fetchImpl === 'function') {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(track.url, { signal: controller.signal })
      if (!response.ok) throw new Error(`下载失败 ${response.status}`)
      const declared = Number(response.headers?.get?.('content-length')) || 0
      if (declared > MAX_BYTES) throw new Error(`文件过大：${Math.round(declared / 1024 / 1024)}MB`)
      buffer = Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (!allowCurl) throw error
    } finally {
      clearTimeout(timer)
    }
  } else if (!allowCurl) {
    throw new Error('当前 Node 没有 fetch')
  }

  if (!buffer) {
    const result = spawnSync('curl', [
      '-sS', '-L', '--max-time', String(Math.ceil(timeoutMs / 1000)), '-o', tmp, track.url,
    ], { encoding: 'utf8', maxBuffer: 1024 * 1024 })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error((result.stderr || '').trim() || `curl 退出码 ${result.status}`)
    buffer = readFileSync(tmp)
    rmSync(tmp, { force: true })
  }

  if (!buffer.length) throw new Error('下载到空文件')
  if (buffer.length > MAX_BYTES) throw new Error(`文件过大：${Math.round(buffer.length / 1024 / 1024)}MB`)
  const file = tmp
  writeFileSync(file, buffer)
  renameSync(file, dest)
  return { file: dest, bytes: buffer.length, sha256: hashOf(buffer) }
}

/* ------------------------------------------------------------------ *
 * 项目快照 / 用户级 library
 * ------------------------------------------------------------------ */

export function selectionPath(projectDir) {
  return join(resolve(projectDir), SELECTION_FILE)
}

export function readSelection(projectDir) {
  const file = selectionPath(projectDir)
  if (!existsSync(file)) return null
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    return isPlainObject(data) ? data : null
  } catch {
    return null
  }
}

function projectRelative(projectDir, file) {
  return resolve(file).slice(resolve(projectDir).length + 1).split('\\').join('/')
}

function writeSelection(projectDir, data) {
  const file = selectionPath(projectDir)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
  return file
}

/** 快照仍然有效：文件在、sha256 对得上。 */
export function verifySelection(projectDir, selection) {
  if (!selection?.file || !selection?.sha256) return false
  const abs = resolve(projectDir, selection.file)
  if (!existsSync(abs)) return false
  try {
    if (statSync(abs).size === 0) return false
    return hashOf(readFileSync(abs)) === selection.sha256
  } catch {
    return false
  }
}

export function libraryPath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'cache', 'dsh-motion', 'music', 'library.json')
}

export function readLibrary() {
  const file = libraryPath()
  if (!existsSync(file)) return { version: 1, tracks: [] }
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    return isPlainObject(data) && Array.isArray(data.tracks) ? data : { version: 1, tracks: [] }
  } catch {
    return { version: 1, tracks: [] }
  }
}

export function writeLibrary(library) {
  const file = libraryPath()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ version: 1, tracks: library.tracks.slice(0, 50) }, null, 2)}\n`)
}

/* ------------------------------------------------------------------ *
 * 主入口
 * ------------------------------------------------------------------ */

/**
 * 自动选曲并落到项目：快照 → 用户库 → 在线检索。
 * 返回 ok:false 时由调用方回退合成垫。
 *
 * @param {{projectDir:string, brief?:object, duration:number, moods?:string[], noNetwork?:boolean,
 *          fetchImpl?: typeof fetch, log?:(line:string)=>void, seed?:string}} options
 */
export async function resolveAutoMusic(options) {
  const projectDir = resolve(options.projectDir)
  const duration = Number(options.duration) || 0
  const warnings = []
  const moods = detectMoods(options.brief ?? {}, options.moods)
  const seed = options.seed ?? `${projectDir}:${options.brief?.subject ?? ''}:${duration}`

  const snapshot = readSelection(projectDir)
  if (snapshot && verifySelection(projectDir, snapshot)) {
    return { ok: true, source: 'snapshot', moods, selection: snapshot, file: snapshot.file, warnings }
  }
  if (snapshot && !verifySelection(projectDir, snapshot)) {
    warnings.push('已有 selection.json 但文件缺失/sha256 不匹配，重新挑选')
  }

  const ctx = { moods, duration, seed }
  const library = readLibrary()
  const libraryTracks = []
  for (const entry of library.tracks) {
    if (!entry?.file || !existsSync(entry.file)) continue
    // url 指向缓存文件本身：复用时不联网；sourceUrl 保留原始出处。
    libraryTracks.push({
      ...normalizeTrack({ ...entry, url: entry.file }),
      sourceUrl: entry.sourceUrl || entry.url || '',
    })
  }
  const fromLibrary = pickTrack(libraryTracks.filter(Boolean), ctx)
  if (fromLibrary.best && fromLibrary.best.score >= MIN_SCORE) {
    const track = fromLibrary.best.track
    const ext = extname(track.url) || '.mp3'
    const dest = join(projectDir, `${TRACK_FILE}${ext}`)
    try {
      copyFileSync(track.url, dest)
      const sha256 = hashOf(readFileSync(dest))
      const selection = {
        version: 1,
        provider: 'library',
        id: track.id,
        title: track.title,
        creator: track.creator,
        license: track.license,
        licenseUrl: track.licenseUrl,
        attribution: track.attribution,
        sourceUrl: track.sourceUrl || track.url,
        landingUrl: track.landingUrl,
        duration: track.duration,
        file: projectRelative(projectDir, dest),
        sha256,
        query: null,
        score: fromLibrary.best.score,
        detail: fromLibrary.best.detail,
        pickedAt: new Date().toISOString(),
      }
      writeSelection(projectDir, selection)
      return { ok: true, source: 'library', moods, selection, file: selection.file, warnings }
    } catch (error) {
      warnings.push(`用户库复用失败：${error.message}`)
    }
  }

  if (options.noNetwork) {
    return { ok: false, source: 'none', moods, warnings: [...warnings, '已禁用网络，跳过在线检索'] }
  }

  const queries = [...new Set(moods.map(queryForMood))].slice(0, 2)
  const { tracks, warnings: searchWarnings } = await searchTracks(queries, {
    fetchImpl: options.fetchImpl,
    allowCurl: options.fetchImpl ? false : true,
    log: options.log,
  })
  warnings.push(...searchWarnings)
  const picked = pickTrack(tracks, ctx)
  if (!picked.best || picked.best.score < MIN_SCORE) {
    return {
      ok: false,
      source: 'none',
      moods,
      warnings: [
        ...warnings,
        picked.usable
          ? `候选分数不足（最高 ${picked.best?.score ?? 0} < ${MIN_SCORE}）`
          : '没有通过过滤的候选（环境声/时长/格式都不合适）',
      ],
      candidates: picked.candidates,
    }
  }

  const track = picked.best.track
  try {
    // 先落到项目内（一定可写），用户库只是尽力而为的跨项目缓存。
    const dest = join(projectDir, `${TRACK_FILE}${safeExt(track)}`)
    const downloaded = await downloadTrack(track, dest, {
      fetchImpl: options.fetchImpl,
      allowCurl: options.fetchImpl ? false : true,
    })
    const selection = {
      version: 1,
      provider: 'openverse',
      id: track.id,
      title: track.title,
      creator: track.creator,
      license: track.license,
      licenseUrl: track.licenseUrl,
      attribution: track.attribution,
      sourceUrl: track.url,
      landingUrl: track.landingUrl,
      duration: track.duration,
      file: projectRelative(projectDir, dest),
      sha256: downloaded.sha256,
      query: queries,
      score: picked.best.score,
      detail: picked.best.detail,
      pickedAt: new Date().toISOString(),
    }
    writeSelection(projectDir, selection)

    // 用户级 library 是可选增强：沙箱/权限不允许时只告警，不影响交付。
    try {
      const cacheFile = join(dirname(libraryPath()), 'files', `${track.id}${safeExt(track)}`)
      mkdirSync(dirname(cacheFile), { recursive: true })
      copyFileSync(dest, cacheFile)
      const entry = {
        ...track,
        file: cacheFile,
        sha256: downloaded.sha256,
        addedAt: selection.pickedAt,
      }
      const next = library.tracks.filter((item) => item.id !== track.id)
      next.unshift(entry)
      writeLibrary({ tracks: next })
    } catch (error) {
      warnings.push(`用户库写入失败（本次照常交付）：${error.message}`)
    }

    return { ok: true, source: 'openverse', moods, selection, file: selection.file, warnings, candidates: picked.candidates }
  } catch (error) {
    return {
      ok: false,
      source: 'none',
      moods,
      warnings: [...warnings, `下载失败：${error.message}`],
      candidates: picked.candidates,
    }
  }
}
