/**
 * MP4 probing + blank-frame detection for the v2 review step.
 *
 * Uses ffprobe for container/stream facts and ffmpeg's `signalstats` filter for
 * a deterministic "is there anything on screen?" measurement (covers both dark
 * and paper-light empty frames, unlike blackdetect-only approaches).
 */
import { existsSync, statSync } from 'node:fs'
import { ffmpegBin, ffprobeBin, runProcess } from './assemble.mjs'

const DEFAULT_SAMPLE_FPS = 4
const DEFAULT_RANGE_THRESHOLD = 10
const DEFAULT_DARK_LUMA = 3
const DEFAULT_BRIGHT_LUMA = 252
const WIDE_RANGE = 24

function parseRate(rate) {
  if (!rate || typeof rate !== 'string') return null
  const match = rate.match(/^(\d+)\/(\d+)$/)
  if (!match) return null
  const num = Number(match[1])
  const den = Number(match[2])
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0 || num === 0) return null
  return num / den
}

function roundRate(value) {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null
}

function requireFile(file) {
  if (!file || !existsSync(file) || statSync(file).size === 0) {
    throw new Error(`文件不存在或为空：${file}`)
  }
}

async function ffprobeJson(args, { label = 'ffprobe' } = {}) {
  const result = await runProcess(ffprobeBin(), args, { timeoutMs: 120000, label })
  if (result.code !== 0) {
    throw new Error(`${label} 失败（退出码 ${result.code}）：${result.stderr.slice(-2000)}`)
  }
  try {
    return JSON.parse(result.stdout)
  } catch (error) {
    throw new Error(`${label} 输出不是合法 JSON：${error.message}`, { cause: error })
  }
}

/**
 * Count frames via packet count (used when the container has no nb_frames).
 * @param {string} file
 * @returns {Promise<number|null>}
 */
async function countPackets(file) {
  const data = await ffprobeJson([
    '-v', 'error',
    '-select_streams', 'v:0',
    '-count_packets',
    '-show_entries', 'stream=nb_read_packets',
    '-print_format', 'json',
    file,
  ])
  const packets = Number(data?.streams?.[0]?.nb_read_packets)
  return Number.isFinite(packets) && packets > 0 ? packets : null
}

/**
 * Probe an MP4 for duration / fps / frame count / CFR.
 *
 * @param {string} file
 * @returns {Promise<{
 *   ok:true, file:string, duration:number, fps:number, avgFps:number,
 *   frames:number, cfr:boolean, vfr:boolean, width:number|null, height:number|null,
 *   codec:string|null, pixFmt:string|null, bitrate:number|null,
 *   frameSource:'container'|'packets'|'derived', fpsSource:string,
 *   audio:{present:boolean, codec:string|null, sampleRate:number|null,
 *          channels:number|null, duration:number|null, drift:number|null}
 * }>}
 */
export async function probeMp4(file) {
  requireFile(file)
  const data = await ffprobeJson([
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    file,
  ])
  const stream = (data.streams ?? []).find((s) => s.codec_type === 'video')
  if (!stream) throw new Error(`没有视频流：${file}`)
  const audioStream = (data.streams ?? []).find((s) => s.codec_type === 'audio') ?? null

  const containerDuration = Number(data.format?.duration ?? stream.duration)
  let duration = Number.isFinite(containerDuration) && containerDuration > 0 ? containerDuration : NaN
  const rFps = parseRate(stream.r_frame_rate)
  const avgFps = parseRate(stream.avg_frame_rate)
  let fps = rFps ?? avgFps
  let fpsSource = rFps ? 'r_frame_rate' : 'avg_frame_rate'
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`无法解析帧率：${file}`)

  let frames = Number(stream.nb_frames)
  /** @type {'container'|'packets'|'derived'} */
  let frameSource = 'container'
  if (!Number.isFinite(frames) || frames <= 0) {
    frames = await countPackets(file)
    frameSource = 'packets'
  }
  if (!Number.isFinite(frames) || frames <= 0) {
    if (!Number.isFinite(duration)) {
      throw new Error(`无法确定时长与帧数：${file}`)
    }
    frames = Math.round(duration * fps)
    frameSource = 'derived'
  }

  // Some containers store duration only via frame count; recover it when missing.
  if (!Number.isFinite(duration)) {
    duration = frames / fps
  }

  // CFR: nominal and average frame rates agree, and frame count matches
  // round(duration * fps) within one frame (mp4 muxers round to the nearest frame).
  const rateAgrees = Number.isFinite(avgFps) && Math.abs(avgFps - fps) <= Math.max(1e-3, fps * 1e-3)
  const expectedFrames = Math.round(duration * fps)
  const countAgrees = Math.abs(frames - expectedFrames) <= 1
  const cfr = rateAgrees && countAgrees
  const vfr = !cfr

  const audioDuration = Number(audioStream?.duration)
  const audio = audioStream
    ? {
        present: true,
        codec: audioStream.codec_name ?? null,
        sampleRate: Number(audioStream.sample_rate) || null,
        channels: Number(audioStream.channels) || null,
        duration: Number.isFinite(audioDuration) ? Math.round(audioDuration * 1e6) / 1e6 : null,
        drift: Number.isFinite(audioDuration) ? Math.round((audioDuration - duration) * 1e6) / 1e6 : null,
      }
    : { present: false, codec: null, sampleRate: null, channels: null, duration: null, drift: null }

  return {
    ok: true,
    file,
    duration: Math.round(duration * 1e6) / 1e6,
    fps: roundRate(fps),
    avgFps: roundRate(avgFps),
    frames,
    cfr,
    vfr,
    width: Number.isFinite(Number(stream.width)) ? Number(stream.width) : null,
    height: Number.isFinite(Number(stream.height)) ? Number(stream.height) : null,
    codec: stream.codec_name ?? null,
    pixFmt: stream.pix_fmt ?? null,
    bitrate: Number(data.format?.bit_rate) || null,
    frameSource,
    fpsSource,
    audio,
  }
}

/**
 * Parse `signalstats,metadata=print` output into per-frame stats.
 * @param {string} text
 * @returns {Array<{index:number, time:number, ymin:number, ymax:number, yavg:number}>}
 */
export function parseSignalStats(text) {
  const samples = []
  let current = null
  for (const line of text.split('\n')) {
    const frameMatch = line.match(/^frame:(\d+)\s+pts:\S+\s+pts_time:([^\s]+)/)
    if (frameMatch) {
      if (current) samples.push(current)
      current = { index: samples.length, time: Number(frameMatch[2]), ymin: NaN, ymax: NaN, yavg: NaN }
      continue
    }
    if (!current) continue
    const statMatch = line.match(/^lavfi\.signalstats\.(YMIN|YMAX|YAVG)=([^\s]+)/)
    if (statMatch) {
      const key = statMatch[1].toLowerCase()
      current[key] = Number(statMatch[2])
    }
  }
  if (current) samples.push(current)
  return samples.filter((s) => Number.isFinite(s.ymin) && Number.isFinite(s.ymax) && Number.isFinite(s.yavg))
}

/** Is this frame visually empty (flat luma: no contrast)? */
export function isBlankSample(sample, opts = {}) {
  const rangeThreshold = opts.rangeThreshold ?? DEFAULT_RANGE_THRESHOLD
  const range = sample.ymax - sample.ymin
  if (range <= rangeThreshold) return true
  const dark = sample.yavg <= (opts.darkLuma ?? DEFAULT_DARK_LUMA)
  const bright = sample.yavg >= (opts.brightLuma ?? DEFAULT_BRIGHT_LUMA)
  return (dark || bright) && range <= (opts.wideRange ?? WIDE_RANGE)
}

/**
 * Detect blank (empty) frames over the whole film.
 *
 * @param {string} file
 * @param {{sampleFps?:number, rangeThreshold?:number, darkLuma?:number,
 *          brightLuma?:number, wideRange?:number, maxSamples?:number}} [opts]
 * @returns {Promise<{
 *   ok:true, file:string, sampleFps:number, sampledFrames:number,
 *   blankCount:number, blankTimes:number[],
 *   blankFrames:Array<{index:number,time:number,ymin:number,ymax:number,yavg:number,range:number}>,
 *   firstFrameBlank:boolean, blankRatio:number,
 *   thresholds:{rangeThreshold:number,darkLuma:number,brightLuma:number,wideRange:number}
 * }>}
 */
export async function detectBlank(file, opts = {}) {
  requireFile(file)
  const sampleFps = Number(opts.sampleFps ?? DEFAULT_SAMPLE_FPS)
  if (!Number.isFinite(sampleFps) || sampleFps <= 0) throw new Error(`detectBlank: sampleFps 非法：${opts.sampleFps}`)
  const thresholds = {
    rangeThreshold: opts.rangeThreshold ?? DEFAULT_RANGE_THRESHOLD,
    darkLuma: opts.darkLuma ?? DEFAULT_DARK_LUMA,
    brightLuma: opts.brightLuma ?? DEFAULT_BRIGHT_LUMA,
    wideRange: opts.wideRange ?? WIDE_RANGE,
  }
  const maxSamples = Number(opts.maxSamples ?? 4000)
  const vf = `fps=${sampleFps},signalstats,metadata=print:file=-`
  const result = await runProcess(
    ffmpegBin(),
    ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-an', '-vf', vf, '-frames:v', String(maxSamples), '-f', 'null', '-'],
    { timeoutMs: 10 * 60 * 1000, label: 'ffmpeg (detectBlank)' },
  )
  if (result.code !== 0) {
    throw new Error(`ffmpeg 空镜检测失败（退出码 ${result.code}）：${result.stderr.slice(-2000)}`)
  }
  const samples = parseSignalStats(result.stdout)
  const blankFrames = []
  for (const sample of samples) {
    if (isBlankSample(sample, thresholds)) {
      blankFrames.push({
        index: sample.index,
        time: Math.round(sample.time * 1e6) / 1e6,
        ymin: sample.ymin,
        ymax: sample.ymax,
        yavg: sample.yavg,
        range: sample.ymax - sample.ymin,
      })
    }
  }
  const first = samples[0]
  const firstFrameBlank = first ? isBlankSample(first, thresholds) : true
  return {
    ok: true,
    file,
    sampleFps,
    sampledFrames: samples.length,
    blankCount: blankFrames.length,
    blankTimes: blankFrames.map((f) => f.time),
    blankFrames,
    firstFrameBlank,
    blankRatio: samples.length ? blankFrames.length / samples.length : 0,
    thresholds,
  }
}
