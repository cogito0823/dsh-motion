/**
 * 音效 cue 表的纯逻辑：解析 / 校验 / 卡点量化 / 落位。
 *
 * 这一层不做任何 I/O，也不调 ffmpeg；渲染器只负责把这里的输出翻成 filter graph。
 * 时间基准：`at` 支持绝对秒、"scene:秒"、"scene:end"，量化单位是“拍”。
 *
 * 设计约束（与 v4 的 frame-exact 时间线一致）：
 *   - 所有时间向下取 6 位小数，避免浮点误差在 filter graph 里放大；
 *   - 量化只作用在“命中点”（hit）上：align=end 的 riser，尾音落在拍点，起点可以早于 scene；
 *   - 不猜素材时长：align=end 的最终起点由渲染器用 ffprobe 补，纯函数只产出 anchor。
 */

export const DEFAULT_FADE_IN = 0.008
export const DEFAULT_FADE_OUT = 0.012
export const MAX_CUES = 200

const QUANTIZE_ALIASES = {
  off: null,
  none: null,
  beat: 1,
  'half-beat': 0.5,
  bar: 4,
  quarter: 0.25,
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * @param {string} path
 * @param {string} message
 * @returns {never}
 */
function fail(path, message) {
  const error = /** @type {Error & {code?: string}} */ (new Error(`${path}: ${message}`))
  error.code = 'audio.invalid'
  throw error
}

/**
 * 把 audio.quantize / cue.snap 归一成“拍”的倍数；null 表示不量化。
 * @param {unknown} value
 * @returns {number|null}
 */
export function normalizeQuantize(value) {
  if (value === undefined || value === null || value === false) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return fail('audio.quantize', `量化步长必须是正数（收到 ${value}）`)
    return value
  }
  const key = String(value).trim().toLowerCase()
  if (key in QUANTIZE_ALIASES) return QUANTIZE_ALIASES[key]
  const numeric = Number(key)
  if (Number.isFinite(numeric) && numeric > 0) return numeric
  fail(
    'audio.quantize',
    `不支持 ${JSON.stringify(value)}；可用 beat / half-beat / quarter / bar / off，或拍数（如 0.5、1、4）`,
  )
}

/**
 * 解析一个锚点。返回 { seconds, kind, scene?, offset? }。
 *
 *  2.5            → 绝对 2.5s
 * "scene:1.2"    → scene 起点 + 1.2s
 * "scene:end"    → scene 结束
 * "start" / "end" → 全片首尾
 *
 * @param {unknown} at
 * @param {{scenes:Array<{id:string,start:number,duration:number}>, duration:number}} ctx
 */
export function resolveAnchor(at, ctx) {
  const scenes = Array.isArray(ctx.scenes) ? ctx.scenes : []
  const duration = isFiniteNumber(ctx.duration) ? ctx.duration : 0

  if (isFiniteNumber(at)) {
    if (at < 0) fail('audio.cues[].at', `锚点不能是负数（收到 ${at}）`)
    return { seconds: round6(at), kind: 'absolute' }
  }
  if (typeof at !== 'string') fail('audio.cues[].at', 'at 必须是数字秒或 "scene:秒" 字符串')

  const text = at.trim()
  if (!text) fail('audio.cues[].at', 'at 不能为空')
  if (text === 'start') return { seconds: 0, kind: 'start' }
  if (text === 'end') return { seconds: round6(duration), kind: 'end' }

  const colon = text.indexOf(':')
  if (colon < 0) {
    const numeric = Number(text)
    if (Number.isFinite(numeric) && numeric >= 0) return { seconds: round6(numeric), kind: 'absolute' }
    fail('audio.cues[].at', `无法解析 ${JSON.stringify(at)}；用数字秒、"scene:秒" 或 "scene:end"`)
  }

  const id = text.slice(0, colon).trim()
  const rest = text.slice(colon + 1).trim()
  const scene = scenes.find((item) => item.id === id)
  if (!scene) {
    const known = scenes.map((item) => item.id).join(', ') || '（无）'
    fail('audio.cues[].at', `找不到 scene "${id}"（可用：${known}）`)
  }
  const sceneStart = isFiniteNumber(scene.start) ? scene.start : 0
  const sceneDuration = isFiniteNumber(scene.duration) ? scene.duration : 0

  if (rest === 'end') return { seconds: round6(sceneStart + sceneDuration), kind: 'scene-end', scene: id }
  const offset = Number(rest)
  if (!Number.isFinite(offset)) {
    fail('audio.cues[].at', `"${id}:${rest}" 的偏移不是数字（用 "scene:1.5" 或 "scene:end"）`)
  }
  if (offset < -1e-6) fail('audio.cues[].at', `scene 内偏移不能是负数（收到 ${rest}）`)
  return { seconds: round6(sceneStart + offset), kind: 'scene', scene: id, offset: round6(offset) }
}

/**
 * 把时间吸到最近的拍网格上。网格原点 = offset，步长 = 60/bpm × quantize 拍。
 * @param {number} seconds
 * @param {{quantize:number|null, bpm:number|null, offset:number}} grid
 */
export function quantizeTime(seconds, grid) {
  const { quantize, bpm, offset } = grid
  if (!quantize) return round6(seconds)
  if (!isFiniteNumber(bpm) || bpm <= 0) fail('audio.bpm', 'quantize 需要 bpm（拍/分钟）')
  const step = (60 / bpm) * quantize
  const origin = isFiniteNumber(offset) ? offset : 0
  const snapped = Math.round((seconds - origin) / step) * step + origin
  return round6(Math.max(0, snapped))
}

/** 拍网格的步长（秒）；没有量化时返回 null。 */
export function gridStep(grid) {
  if (!grid?.quantize) return null
  if (!isFiniteNumber(grid.bpm) || grid.bpm <= 0) fail('audio.bpm', 'quantize 需要 bpm（拍/分钟）')
  return round6((60 / grid.bpm) * grid.quantize)
}

function normalizeBgm(raw, warnings) {
  if (raw === undefined || raw === null) return null
  if (!isPlainObject(raw)) fail('audio.bgm', 'bgm 必须是对象')
  if (typeof raw.src !== 'string' || !raw.src.trim()) fail('audio.bgm.src', 'bgm 缺少 src')
  const legacyStart = isFiniteNumber(raw.start) && raw.start >= 0 ? round6(raw.start) : 0
  const seek = isFiniteNumber(raw.seek) && raw.seek >= 0 ? round6(raw.seek) : legacyStart
  const bgm = {
    src: raw.src.trim(),
    gainDb: isFiniteNumber(raw.gainDb) ? raw.gainDb : null,
    loop: raw.loop !== false,
    duck: raw.duck !== false,
    seek,
    delay: isFiniteNumber(raw.delay) && raw.delay >= 0 ? round6(raw.delay) : 0,
    duration: isFiniteNumber(raw.duration) && raw.duration > 0 ? round6(raw.duration) : null,
    // 兼容旧字段：start 现在等同曲内 seek，时间线延后请用 delay。
    start: seek,
    fadeIn: isFiniteNumber(raw.fadeIn) && raw.fadeIn >= 0 ? raw.fadeIn : 0.6,
    fadeOut: isFiniteNumber(raw.fadeOut) && raw.fadeOut >= 0 ? raw.fadeOut : 1.2,
  }
  if (raw.gainDb !== undefined && !isFiniteNumber(raw.gainDb)) {
    warnings.push('audio.bgm.gainDb 不是数字，已忽略（用 dB，例如 -20）')
  }
  return bgm
}

function normalizeRepeat(raw, path) {
  if (raw === undefined || raw === null) return null
  if (!isPlainObject(raw)) fail(path, 'repeat 必须是对象，例如 { every: 0.08, count: 12 }')
  const every = Number(raw.every)
  if (!Number.isFinite(every) || every <= 0) fail(`${path}.every`, 'repeat.every 必须是正数（秒）')
  const hasCount = raw.count !== undefined
  const hasUntil = raw.until !== undefined
  if (hasCount === hasUntil) fail(path, 'repeat 需要 count 或 until 之一（不能都给）')
  let count = null
  if (hasCount) {
    count = Number(raw.count)
    if (!Number.isInteger(count) || count < 1 || count > MAX_CUES) {
      fail(`${path}.count`, `repeat.count 必须是 1–${MAX_CUES} 的整数`)
    }
  }
  return {
    every: round6(every),
    count,
    until: hasUntil ? raw.until : null,
  }
}

function normalizeCue(raw, index, warnings) {
  const path = `audio.cues[${index}]`
  if (!isPlainObject(raw)) fail(path, 'cue 必须是对象')
  if (raw.at === undefined) fail(`${path}.at`, '缺少 at（数字秒或 "scene:秒"）')
  if (typeof raw.src !== 'string' || !raw.src.trim()) fail(`${path}.src`, '缺少 src（相对项目根的音效文件）')

  const align = raw.align === undefined ? 'start' : String(raw.align)
  if (!['start', 'end'].includes(align)) fail(`${path}.align`, `align 只能是 start 或 end（收到 ${JSON.stringify(raw.align)}）`)

  let gainDb = 0
  if (raw.gainDb !== undefined) {
    if (!isFiniteNumber(raw.gainDb)) fail(`${path}.gainDb`, 'gainDb 必须是数字（dB）')
    gainDb = raw.gainDb
  }

  for (const key of ['fadeIn', 'fadeOut', 'trim', 'duration']) {
    if (raw[key] !== undefined && (!isFiniteNumber(raw[key]) || raw[key] < 0)) {
      fail(`${path}.${key}`, `${key} 必须是非负数（秒）`)
    }
  }
  if (raw.fadeIn !== undefined && raw.fadeIn > 60) warnings.push(`${path}.fadeIn 超过 60s，确认不是笔误`)

  const cue = {
    at: raw.at,
    src: raw.src.trim(),
    align,
    gainDb,
    fadeIn: isFiniteNumber(raw.fadeIn) ? raw.fadeIn : DEFAULT_FADE_IN,
    fadeOut: isFiniteNumber(raw.fadeOut) ? raw.fadeOut : DEFAULT_FADE_OUT,
    trim: isFiniteNumber(raw.trim) ? round6(raw.trim) : 0,
    duration: isFiniteNumber(raw.duration) ? round6(raw.duration) : null,
    snap: raw.snap,
    repeat: normalizeRepeat(raw.repeat, `${path}.repeat`),
  }
  if (cue.fadeIn + cue.fadeOut > 0 && cue.duration !== null && cue.fadeIn + cue.fadeOut > cue.duration + 1e-6) {
    warnings.push(`${path} 的 fadeIn+fadeOut 超过素材时长，淡入淡出会互相吃掉`)
  }
  return cue
}

/**
 * 解析 scenes.json 里的 audio 段。
 * @param {unknown} raw
 * @returns {null|{bpm:number|null, quantize:number|null, offset:number, bgm:object|null,
 *   cues:Array<object>, warnings:string[]}}
 */
export function parseAudioSpec(raw) {
  if (raw === undefined || raw === null) return null
  if (!isPlainObject(raw)) fail('audio', 'audio 必须是对象')
  const warnings = []

  let bpm = null
  if (raw.bpm !== undefined && raw.bpm !== null) {
    if (!isFiniteNumber(raw.bpm) || raw.bpm <= 0) fail('audio.bpm', 'bpm 必须是正数（拍/分钟）')
    bpm = raw.bpm
  }
  const quantizeRaw = raw.quantize ?? raw.grid
  const quantize = normalizeQuantize(quantizeRaw)
  if (quantize && !bpm) fail('audio.bpm', 'quantize 需要同时给 bpm（否则拍长未知）')
  if (raw.offset !== undefined && !isFiniteNumber(raw.offset)) fail('audio.offset', 'offset 必须是数字（秒）')

  const cues = Array.isArray(raw.cues) ? raw.cues : []
  if (cues.length > MAX_CUES) fail('audio.cues', `cues 最多 ${MAX_CUES} 条（收到 ${cues.length}）`)
  if (raw.cues !== undefined && !Array.isArray(raw.cues)) fail('audio.cues', 'cues 必须是数组')

  return {
    bpm,
    quantize,
    offset: isFiniteNumber(raw.offset) ? raw.offset : 0,
    bgm: normalizeBgm(raw.bgm, warnings),
    cues: cues.map((cue, index) => normalizeCue(cue, index, warnings)),
    warnings,
  }
}

/**
 * 解析 + 量化，产出“命中点”列表（还没有素材时长）。
 * 重复段在这里展开，每条都带 repeatOf 指回原始 cue。
 *
 * @param {object} spec parseAudioSpec 的结果
 * @param {{scenes:Array<object>, duration:number}} ctx
 * @returns {{cues:Array<object>, warnings:string[], grid:{quantize:number|null, bpm:number|null, offset:number, step:number|null}}}
 */
export function resolveCues(spec, ctx) {
  if (!spec) return { cues: [], warnings: [], grid: { quantize: null, bpm: null, offset: 0, step: null } }
  const duration = isFiniteNumber(ctx.duration) ? ctx.duration : 0
  const grid = { quantize: spec.quantize, bpm: spec.bpm, offset: spec.offset }
  const step = gridStep(grid)
  const warnings = [...spec.warnings]
  const cues = []

  spec.cues.forEach((cue, index) => {
    const anchor = resolveAnchor(cue.at, { scenes: ctx.scenes, duration })
    const cueQuantize = cue.snap === undefined ? spec.quantize : normalizeQuantize(cue.snap)
    let hit = quantizeTime(anchor.seconds, { quantize: cueQuantize, bpm: spec.bpm, offset: spec.offset })
    if (hit > duration + 1e-6) {
      if (anchor.seconds <= duration + 1e-6) {
        // 片尾锚点被量化到最后一拍之外（半拍容差）：夹回片尾，别因为这个报错。
        warnings.push(`audio.cues[${index}] 命中点量化到 ${hit}s，超出成片，已夹到 ${round6(duration)}s`)
        hit = round6(duration)
      } else {
        fail(`audio.cues[${index}].at`, `命中点 ${hit}s 超出成片时长 ${round6(duration)}s`)
      }
    }

    const base = {
      index,
      src: cue.src,
      align: cue.align,
      gainDb: cue.gainDb,
      fadeIn: cue.fadeIn,
      fadeOut: cue.fadeOut,
      trim: cue.trim,
      duration: cue.duration,
      anchor: anchor.seconds,
      at: hit,
      snapped: Math.abs(hit - anchor.seconds) > 1e-6,
      anchorKind: anchor.kind,
      scene: anchor.scene ?? null,
    }

    if (!cue.repeat) {
      cues.push({ ...base, repeatOf: null })
      return
    }
    const { every, count, until } = cue.repeat
    let total = count
    if (total === null) {
      const untilAnchor = resolveAnchor(until, { scenes: ctx.scenes, duration })
      total = Math.floor((untilAnchor.seconds - hit) / every + 1e-9) + 1
      if (total < 1) total = 1
      if (total > MAX_CUES) fail(`audio.cues[${index}].repeat`, `展开后超过 ${MAX_CUES} 条，缩短 until 或加大 every`)
    }
    for (let i = 0; i < total; i++) {
      const at = round6(hit + every * i)
      if (at > duration + 1e-6) break
      cues.push({ ...base, at, snapped: base.snapped || i > 0, repeatOf: index })
    }
  })

  cues.sort((a, b) => a.at - b.at || a.index - b.index)
  return { cues, warnings, grid: { ...grid, step } }
}

/**
 * 结合素材时长把命中点落成 [start, start+length)。
 * align=end 的 cue 在函数内部用 durationOf 反推起点；起点落到 0 之前时改为裁头。
 *
 * @param {Array<object>} cues resolveCues().cues
 * @param {{duration:number, durationOf:(src:string)=>number|null}} ctx
 * @returns {{placed:Array<object>, warnings:string[]}}
 */
export function placeCues(cues, ctx) {
  const duration = isFiniteNumber(ctx.duration) ? ctx.duration : 0
  const warnings = []
  const placed = []
  const lengthCache = new Map()

  const sourceLength = (src) => {
    if (lengthCache.has(src)) return lengthCache.get(src)
    let value = null
    try {
      const probed = ctx.durationOf(src)
      value = isFiniteNumber(probed) && probed > 0 ? probed : null
    } catch {
      value = null
    }
    lengthCache.set(src, value)
    return value
  }

  for (const cue of cues) {
    const source = sourceLength(cue.src)
    if (source === null) {
      warnings.push(`读不出音频时长，跳过：${cue.src}`)
      continue
    }
    let trim = cue.trim
    let available = Math.max(0, source - trim)
    let length = cue.duration === null ? available : Math.min(cue.duration, available)
    if (length <= 1e-3) {
      warnings.push(`素材可用长度不足，跳过：${cue.src}`)
      continue
    }

    let start = cue.align === 'end' ? cue.at - length : cue.at
    if (start < -1e-6) {
      // riser 早于 0 秒：裁掉头部，而不是整条丢弃
      const cut = -start
      trim = round6(trim + cut)
      length = round6(length - cut)
      warnings.push(`"${cue.src}" 起点早于 0s，已裁掉头部 ${round6(cut)}s`)
      start = 0
      if (length <= 1e-3) {
        warnings.push(`"${cue.src}" 整条落在 0s 之前，已跳过`)
        continue
      }
    }
    if (start >= duration) {
      warnings.push(`"${cue.src}" 起点 ${round6(start)}s 超出成片，已跳过`)
      continue
    }
    if (start + length > duration) {
      warnings.push(`"${cue.src}" 尾部超出成片，已在 ${round6(duration)}s 截断`)
      length = round6(duration - start)
    }

    const fadeIn = Math.min(cue.fadeIn, length)
    const fadeOut = Math.min(cue.fadeOut, Math.max(0, length - fadeIn))
    placed.push({
      src: cue.src,
      start: round6(start),
      length: round6(length),
      trim: round6(trim),
      gainDb: cue.gainDb,
      fadeIn: round6(fadeIn),
      fadeOut: round6(fadeOut),
      align: cue.align,
      at: cue.at,
      anchor: cue.anchor,
      repeatOf: cue.repeatOf,
    })
  }

  placed.sort((a, b) => a.start - b.start || a.length - b.length)
  return { placed, warnings }
}

/** 供 JSON 输出用：去掉内部字段、保留可读时间。 */
export function summarizePlaced(placed) {
  return placed.map((cue) => ({
    src: cue.src,
    start: round6(cue.start),
    end: round6(cue.start + cue.length),
    gainDb: cue.gainDb,
    align: cue.align,
    anchor: cue.anchor,
    at: cue.at,
  }))
}
