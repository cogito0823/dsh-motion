/**
 * ffmpeg assembly helpers for the v2 render pipeline.
 *
 * Video contract (frozen in docs/v2): libx264, CRF 18, yuv420p, faststart.
 * Every clip encoded by `encodeFrames` uses identical parameters so the final
 * film can be concatenated with the concat demuxer in stream-copy mode.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** ffmpeg binary (override with MOTION_FFMPEG). */
export function ffmpegBin() {
  return process.env.MOTION_FFMPEG || 'ffmpeg'
}

/** ffprobe binary (override with MOTION_FFPROBE). */
export function ffprobeBin() {
  return process.env.MOTION_FFPROBE || 'ffprobe'
}

/**
 * Run a child process, collecting stdout/stderr (tail-limited).
 * @param {string} bin
 * @param {string[]} args
 * @param {{timeoutMs?:number, label?:string}} [opts]
 * @returns {Promise<{code:number|null, signal:string|null, stdout:string, stderr:string, timedOut:boolean}>}
 */
export function runProcess(bin, args, { timeoutMs = 30 * 60 * 1000, label = bin } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    let child
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      rejectPromise(new Error(`无法执行 ${label}：${error.message}`))
      return
    }
    const out = []
    const err = []
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.stdout?.on('data', (chunk) => {
      out.push(chunk)
      if (out.length > 512) out.shift()
    })
    child.stderr?.on('data', (chunk) => {
      err.push(chunk)
      if (err.length > 1024) err.shift()
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      rejectPromise(new Error(`无法执行 ${label}：${error.message}`))
    })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      resolvePromise({
        code,
        signal,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        timedOut,
      })
    })
  })
}

async function requireFfmpeg() {
  const bin = ffmpegBin()
  const result = await runProcess(bin, ['-version'], { timeoutMs: 15000 }).catch((error) => {
    throw new Error(`${error.message}\n请安装 ffmpeg，或设置 MOTION_FFMPEG=<可执行文件>。`)
  })
  if (result.code !== 0) {
    throw new Error(
      `ffmpeg 不可用（${bin} 退出码 ${result.code}）。请安装 ffmpeg，或设置 MOTION_FFMPEG。\n${result.stderr.slice(-1000)}`,
    )
  }
}

function fileBytes(path) {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

/** Escape a path for an ffmpeg concat list line (`file '...'`). */
export function concatLine(filePath) {
  return `file '${resolve(filePath).replace(/'/g, "'\\''")}'`
}

/**
 * Count PNG frames matching the default pattern in a directory.
 * @param {string} framesDir
 * @returns {number}
 */
export function countFrameFiles(framesDir) {
  if (!existsSync(framesDir)) return 0
  let count = 0
  for (const name of readdirSync(framesDir)) {
    if (/^frame-\d{6}\.png$/.test(name)) count += 1
  }
  return count
}

/**
 * Encode a directory of PNG frames into an H.264 MP4.
 *
 * @param {string} framesDir   directory containing frame-000001.png ...
 * @param {string} outMp4      output file path
 * @param {{fps?:number, crf?:number, preset?:string, pattern?:string, startNumber?:number}} [opts]
 * @returns {Promise<{ok:true, path:string, bytes:number, frames:number, fps:number, crf:number, command:string}>}
 */
export async function encodeFrames(framesDir, outMp4, opts = {}) {
  const fps = Number(opts.fps ?? 30)
  const crf = Number(opts.crf ?? 18)
  // preset 只是 v2 参考路径的编码档位。主渲染路径的编码与抓帧重叠、抓帧主导，
  // preset 不是提速旋钮（实测墙钟差 <1%），不要用它换速度。
  const preset = opts.preset ?? 'medium'
  const pattern = opts.pattern ?? 'frame-%06d.png'
  const startNumber = Number(opts.startNumber ?? 1)
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`encodeFrames: fps 非法：${opts.fps}`)
  if (!Number.isFinite(crf) || crf < 0 || crf > 51) throw new Error(`encodeFrames: crf 非法：${opts.crf}`)
  if (!existsSync(framesDir)) throw new Error(`encodeFrames: 帧目录不存在：${framesDir}`)
  const frames = countFrameFiles(framesDir)
  if (frames <= 0) throw new Error(`encodeFrames: 帧目录里没有 ${pattern} 帧文件：${framesDir}`)

  mkdirSync(dirname(resolve(outMp4)), { recursive: true })
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    '-framerate', String(fps),
    '-start_number', String(startNumber),
    '-i', join(framesDir, pattern),
    '-an',
    '-c:v', 'libx264',
    '-preset', preset,
    '-crf', String(crf),
    '-pix_fmt', 'yuv420p',
    '-r', String(fps),
    '-g', String(Math.max(1, Math.round(fps * 2))),
    '-movflags', '+faststart',
    outMp4,
  ]
  await requireFfmpeg()
  const result = await runProcess(ffmpegBin(), args, { label: 'ffmpeg (encodeFrames)' })
  if (result.code !== 0 || !existsSync(outMp4) || fileBytes(outMp4) === 0) {
    throw new Error(
      `ffmpeg 编码失败（退出码 ${result.code}）：${outMp4}\n${result.stderr.slice(-3000)}`,
    )
  }
  return {
    ok: true,
    path: outMp4,
    bytes: fileBytes(outMp4),
    frames,
    fps,
    crf,
    command: `${ffmpegBin()} ${args.join(' ')}`,
  }
}

/**
 * Concatenate scene clips into the final MP4.
 * Tries stream-copy first (all clips share encoder settings); falls back to a
 * filtered re-encode if copy produces nothing usable.
 *
 * @param {string[]} clips
 * @param {string} outMp4
 * @param {{fps?:number, crf?:number, preset?:string, reencode?:boolean}} [opts]
 * @returns {Promise<{ok:true, path:string, bytes:number, method:'copy'|'reencode', clips:string[], command:string}>}
 */
export async function concatClips(clips, outMp4, opts = {}) {
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new Error('concatClips: 至少需要 1 个 clip')
  }
  for (const clip of clips) {
    if (!existsSync(clip) || fileBytes(clip) === 0) throw new Error(`concatClips: clip 不存在或为空：${clip}`)
  }
  const fps = Number(opts.fps ?? 30)
  const crf = Number(opts.crf ?? 18)
  // preset 只是 v2 参考路径的编码档位。主渲染路径的编码与抓帧重叠、抓帧主导，
  // preset 不是提速旋钮（实测墙钟差 <1%），不要用它换速度。
  const preset = opts.preset ?? 'medium'
  mkdirSync(dirname(resolve(outMp4)), { recursive: true })
  await requireFfmpeg()

  const listPath = join(dirname(resolve(outMp4)), `.concat-${process.pid}-${Date.now()}.txt`)
  writeFileSync(listPath, clips.map((clip) => `${concatLine(clip)}\n`).join(''), 'utf8')

  const attempt = async (extraArgs) => {
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-f', 'concat',
      '-safe', '0',
      '-i', listPath,
      ...extraArgs,
      '-movflags', '+faststart',
      outMp4,
    ]
    const result = await runProcess(ffmpegBin(), args, { label: 'ffmpeg (concatClips)' })
    return { result, args }
  }

  try {
    if (opts.reencode) {
      const { result, args } = await attempt([
        '-an',
        '-c:v', 'libx264',
        '-preset', preset,
        '-crf', String(crf),
        '-pix_fmt', 'yuv420p',
        '-r', String(fps),
      ])
      if (result.code !== 0 || !existsSync(outMp4) || fileBytes(outMp4) === 0) {
        throw new Error(`ffmpeg concat（reencode）失败（退出码 ${result.code}）：\n${result.stderr.slice(-3000)}`)
      }
      return { ok: true, path: outMp4, bytes: fileBytes(outMp4), method: 'reencode', clips, command: args.join(' ') }
    }

    const copied = await attempt(['-an', '-c', 'copy'])
    const copyOk = copied.result.code === 0 && existsSync(outMp4) && fileBytes(outMp4) > 0
    if (copyOk) {
      return { ok: true, path: outMp4, bytes: fileBytes(outMp4), method: 'copy', clips, command: copied.args.join(' ') }
    }
    // Fall back to re-encode when stream copy fails (e.g. mismatched params).
    const { result, args } = await attempt([
      '-an',
      '-c:v', 'libx264',
      '-preset', preset,
      '-crf', String(crf),
      '-pix_fmt', 'yuv420p',
      '-r', String(fps),
    ])
    if (result.code !== 0 || !existsSync(outMp4) || fileBytes(outMp4) === 0) {
      throw new Error(
        `ffmpeg concat 失败：\n- copy 退出码 ${copied.result.code}：${copied.result.stderr.slice(-1200)}\n`
          + `- reencode 退出码 ${result.code}：${result.stderr.slice(-1800)}`,
      )
    }
    return { ok: true, path: outMp4, bytes: fileBytes(outMp4), method: 'reencode', clips, command: args.join(' ') }
  } finally {
    try {
      unlinkSync(listPath)
    } catch {
      /* ignore */
    }
  }
}
