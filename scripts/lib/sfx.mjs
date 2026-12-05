/**
 * 音效 stem 渲染：把 cue 表翻成一条 ffmpeg filter graph，输出整片长度的 WAV。
 *
 * 只负责“音效层”，不碰旁白和音乐床：
 *   - 旁白在 <project>/audio/<provider>/timing.json；
 *   - 音乐床由 mix_audio.py 统一压电平/ducking；
 *   - 这里产出的 stem 不 duck，命中点原样保留。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { ffmpegBin, ffprobeDuration, run } from './audio.mjs'
import { parseAudioSpec, placeCues, resolveCues, summarizePlaced } from './cues.mjs'

export const SFX_DIR = join('audio', 'sfx')
export const SFX_STEM = join(SFX_DIR, 'stem.wav')
export const SFX_CUES = join(SFX_DIR, 'cues.json')

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 读 scenes.json 的 audio 段。数组写法（没有 audio）返回 raw:null。
 * @param {string} projectDir
 * @returns {{file:string, raw:object|null, spec:object|null}}
 */
export function readProjectAudio(projectDir) {
  const file = join(projectDir, 'scenes.json')
  if (!existsSync(file)) throw new Error(`项目缺少 scenes.json：${file}`)
  let json
  try {
    json = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`scenes.json 不是合法 JSON：${file}（${error.message}）`, { cause: error })
  }
  if (Array.isArray(json)) return { file, raw: null, spec: null }
  if (!isPlainObject(json)) throw new Error(`scenes.json 结构不合法：${file}`)
  if (json.audio === undefined || json.audio === null) return { file, raw: null, spec: null }
  return { file, raw: json.audio, spec: parseAudioSpec(json.audio) }
}

/** 相对项目根的路径，用于 JSON 输出（不泄漏绝对路径）。 */
function projectRelative(projectDir, file) {
  const rel = relative(projectDir, file)
  return rel.split('\\').join('/')
}

/**
 * 渲染音效 stem。
 *
 * @param {{
 *   projectDir:string, audio?:object|null, scenes:Array<object>, duration:number,
 *   out?:string, bpm?:number, quantize?:unknown, allowEmpty?:boolean,
 * }} options
 * @returns {{ok:boolean, silent:boolean, stem:string, cuesPath:string, duration:number,
 *   count:number, bpm:number|null, quantize:number|null, step:number|null,
 *   cues:Array<object>, warnings:string[]}}
 */
export function renderSfxStem(options) {
  const projectDir = resolve(options.projectDir)
  const duration = Number(options.duration)
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`sfx: duration 非法：${options.duration}`)

  let spec = options.audio === undefined ? readProjectAudio(projectDir).spec : options.audio
  if (spec === null || spec === undefined) {
    if (!options.allowEmpty) throw new Error('sfx: scenes.json 没有 audio 段（先写 bgm/cues）')
    spec = { bpm: null, quantize: null, offset: 0, bgm: null, cues: [], warnings: [] }
  }
  if (options.bpm !== undefined) spec = { ...spec, bpm: Number(options.bpm) }
  if (options.quantize !== undefined) {
    const normalized = parseAudioSpec({ ...spec, quantize: options.quantize, bpm: spec.bpm }).quantize
    spec = { ...spec, quantize: normalized }
  }

  // 先确认每个素材都存在：缺文件是要立即报错的配置问题，不是“跳过”。
  const sources = new Map()
  for (const cue of spec.cues) {
    const abs = isAbsolute(cue.src) ? cue.src : resolve(projectDir, cue.src)
    if (!existsSync(abs)) {
      throw new Error(`sfx: 找不到音效文件 ${cue.src}（解析为 ${abs}）`)
    }
    sources.set(cue.src, abs)
  }

  const { cues, warnings, grid } = resolveCues(spec, { scenes: options.scenes ?? [], duration })
  const { placed, warnings: placeWarnings } = placeCues(cues, {
    duration,
    durationOf: (src) => ffprobeDuration(sources.get(src)),
  })

  const out = resolve(options.out ?? join(projectDir, SFX_STEM))
  mkdirSync(dirname(out), { recursive: true })
  renderStemWav({
    placed: placed.map((cue) => ({ ...cue, abs: sources.get(cue.src) })),
    duration,
    out,
  })

  const cuesPath = join(dirname(out), 'cues.json')
  const summary = {
    ok: true,
    silent: placed.length === 0,
    stem: projectRelative(projectDir, out),
    cuesPath: projectRelative(projectDir, cuesPath),
    duration: Math.round(duration * 1e6) / 1e6,
    count: placed.length,
    bpm: grid.bpm,
    quantize: grid.quantize,
    step: grid.step,
    bgm: spec.bgm ? { ...spec.bgm } : null,
    cues: summarizePlaced(placed),
    warnings: [...warnings, ...placeWarnings],
  }
  writeFileSync(cuesPath, `${JSON.stringify(summary, null, 2)}\n`)
  return summary
}

/**
 * 一条 ffmpeg 命令：anullsrc 定长 + N 个音效输入 → adelay 各自落位 → amix。
 * @param {{placed:Array<object>, duration:number, out:string}} options
 */
export function renderStemWav({ placed, duration, out }) {
  const args = [
    '-hide_banner', '-v', 'error', '-y',
    '-f', 'lavfi', '-t', String(duration), '-i', 'anullsrc=r=48000:cl=stereo',
  ]
  for (const cue of placed) {
    args.push('-i', cue.abs ?? cue.src)
  }

  const chains = placed.map((cue, index) => {
    const parts = ['aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo']
    if (cue.trim > 0 || cue.length > 0) {
      parts.push(`atrim=start=${cue.trim}:duration=${cue.length}`)
    }
    parts.push('asetpts=PTS-STARTPTS')
    parts.push(`volume=${cue.gainDb}dB`)
    if (cue.fadeIn > 0) parts.push(`afade=t=in:st=0:d=${cue.fadeIn}`)
    if (cue.fadeOut > 0) {
      const fadeStart = Math.max(0, cue.length - cue.fadeOut)
      parts.push(`afade=t=out:st=${fadeStart}:d=${cue.fadeOut}`)
    }
    parts.push(`adelay=${Math.round(cue.start * 1000)}:all=1`)
    return `[${index + 1}:a]${parts.join(',')}[s${index}]`
  })

  if (placed.length > 0) {
    const mixInputs = ['[0:a]', ...placed.map((_, index) => `[s${index}]`)].join('')
    chains.push(`${mixInputs}amix=inputs=${placed.length + 1}:normalize=0:duration=first[mix]`)
  }

  const filter = placed.length > 0 ? chains.join(';') : null
  if (filter) args.push('-filter_complex', filter, '-map', '[mix]')
  else args.push('-map', '0:a')

  args.push(
    '-t', String(duration),
    '-ar', '48000',
    '-ac', '2',
    '-c:a', 'pcm_s24le',
    out,
  )

  run(ffmpegBin(), args, { timeout: 10 * 60 * 1000 })
  if (!existsSync(out)) throw new Error(`sfx: ffmpeg 没有写出 stem：${out}`)
}
