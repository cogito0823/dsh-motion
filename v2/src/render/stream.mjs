// Direct frame stream: Chrome captures JPEG in memory -> ffmpeg image2pipe -> MP4.
// No PNG intermediates, no per-scene clips, no concat.
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { startStaticServer } from './html.mjs'
import { openBrowser } from './browser.mjs'
import { probeMp4 } from './probe.mjs'
import { ffmpegBin } from './assemble.mjs'

function encodeRelPath(relPath) {
  return String(relPath).split('/').filter(Boolean).map(encodeURIComponent).join('/')
}

function waitDrain(stream) {
  return new Promise((resolve, reject) => {
    const onDrain = () => { cleanup(); resolve() }
    const onError = (error) => { cleanup(); reject(error) }
    const cleanup = () => {
      stream.off('drain', onDrain)
      stream.off('error', onError)
    }
    stream.once('drain', onDrain)
    stream.once('error', onError)
  })
}

/**
 * JPEG 帧序列 → H.264 MP4 的 ffmpeg stdin 管道。
 * @param {string} outMp4
 * @param {{fps:number, crf:number, onStderr?:(chunk:Buffer)=>void}} options
 * @returns {{ff:import('node:child_process').ChildProcess, write:(buffer:Buffer)=>Promise<void>,
 *            end:()=>Promise<void>, abort:()=>void}}
 */
function createJpegPipe(outMp4, { fps, crf, onStderr }) {
  mkdirSync(dirname(outMp4), { recursive: true })
  // 必须走 assemble.mjs 的 ffmpegBin()：MOTION_FFMPEG 覆盖要覆盖逐帧直出这条路径，
  // 否则装了自定义 ffmpeg 的环境会悄悄回退到 PATH 里的 ffmpeg。
  const bin = ffmpegBin()
  const ff = spawn(bin, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(fps),
    '-i', '-',
    '-c:v', 'libx264',
    // 不显式传 -preset：主路径是抓帧主导，调 preset 不提速（实测墙钟差 <1%），
    // 同 CRF 下更快的 preset 通常还会增大文件。
    '-crf', String(crf),
    '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outMp4,
  ], { stdio: ['pipe', 'ignore', 'pipe'] })

  let stderr = ''
  let failure = null
  ff.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-8000)
    if (onStderr) onStderr(chunk)
  })
  ff.on('error', (error) => { failure = error })
  ff.on('close', (code) => {
    if (code !== 0 && !failure) failure = new Error(`ffmpeg（${bin}）退出码 ${code}\n${stderr.slice(-2000)}`)
  })

  return {
    ff,
    write: async (buffer) => {
      if (failure) throw failure
      if (!buffer?.length) throw new Error('captureBuffer 返回了空帧')
      if (ff.stdin.destroyed) throw failure ?? new Error('ffmpeg stdin 已关闭')
      if (!ff.stdin.write(buffer)) await waitDrain(ff.stdin)
    },
    end: async () => {
      if (failure) throw failure
      await new Promise((resolve, reject) => {
        const onClose = (code) => {
          cleanup()
          if (code === 0) resolve()
          else reject(failure ?? new Error(`ffmpeg（${bin}）退出码 ${code}\n${stderr.slice(-2000)}`))
        }
        const onError = (error) => { cleanup(); reject(error) }
        const cleanup = () => {
          ff.off('close', onClose)
          ff.off('error', onError)
        }
        ff.once('close', onClose)
        ff.once('error', onError)
        ff.stdin.end()
      })
    },
    abort: () => {
      try { ff.stdin.destroy() } catch { /* ignore */ }
      try { ff.kill('SIGTERM') } catch { /* ignore */ }
    },
  }
}

/**
 * Render all scenes into one MP4 through an in-memory JPEG -> ffmpeg stream.
 * @param {string} projectDir
 * @param {Array<{id:string,source:string,frames:number,duration:number}>} scenes
 */
export async function renderStreaming(projectDir, scenes, options = {}) {
  const fps = Number(options.fps ?? 30)
  const width = Number(options.width ?? 1920)
  const height = Number(options.height ?? 1080)
  // 编码参数只影响体积/画质，不提速：编码与抓帧重叠、余量很大
  // （1080p 编码 200+ fps vs 抓帧约 10–14 fps）。交付用 quality>=90 / CRF 18；
  // 草稿/短样本可用 quality 80–85（约省 8–14%）与 CRF 20–22（体积约 −25~−43%）。
  const crf = Number(options.crf ?? 18)
  const quality = Number(options.quality ?? 94)
  const maxFrames = options.frames == null ? null : Number(options.frames)
  const outMp4 = options.out
  if (!outMp4) throw new Error('renderStreaming 缺少 out')
  if (!Number.isInteger(fps) || fps <= 0) throw new Error(`fps 非法：${fps}`)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`尺寸非法：${width}x${height}`)
  }
  if (width % 2 || height % 2) throw new Error(`尺寸必须偶数：${width}x${height}`)

  const planned = scenes.reduce((sum, scene) => sum + Math.max(0, Number(scene.frames) || 0), 0)
  let remaining = maxFrames == null ? planned : Math.min(planned, maxFrames)
  if (remaining <= 0) throw new Error(`没有可渲染帧（frames=${maxFrames}）`)

  const startedAt = Date.now()
  let server = null
  let browser = null
  let pipe = null
  let rendered = 0
  try {
    server = await startStaticServer(projectDir)
    browser = await openBrowser({ chrome: options.chrome, width, height, allowedOrigins: [server.url] })
    pipe = createJpegPipe(outMp4, { fps, crf })
    if (options.onProgress) {
      options.onProgress({ phase: 'start', fps, width, height, plannedFrames: remaining, chrome: browser.chrome })
    }

    for (const scene of scenes) {
      if (remaining <= 0) break
      const frames = Math.min(Math.max(0, Number(scene.frames) || 0), remaining)
      if (frames === 0) continue
      const url = `${server.url}/${encodeRelPath(scene.source)}`
      await browser.goto(url)
      if (options.onProgress) options.onProgress({ phase: 'scene-start', scene: scene.id, frames })
      for (let i = 0; i < frames; i += 1) {
        await browser.setTime(i / fps)
        const jpeg = await browser.captureBuffer({ format: 'jpeg', quality })
        await pipe.write(jpeg)
        rendered += 1
        remaining -= 1
        if (options.onProgress) {
          options.onProgress({ phase: 'frame', scene: scene.id, frame: i + 1, frames, globalFrame: rendered })
        }
      }
    }

    if (rendered === 0) throw new Error('没有渲染任何帧')
    if (options.onProgress) options.onProgress({ phase: 'finalize', frames: rendered })
    await pipe.end()
    pipe = null
    const probe = await probeMp4(outMp4)
    return {
      ok: true,
      mp4: outMp4,
      frames: rendered,
      plannedFrames: planned,
      duration: rendered / fps,
      fps,
      width,
      height,
      probe,
      chrome: browser.chrome,
      elapsedMs: Date.now() - startedAt,
      mode: 'generated',
      warnings: [],
      clips: [],
    }
  } catch (error) {
    if (pipe) pipe.abort()
    try { if (outMp4) rmSync(outMp4, { force: true }) } catch { /* ignore */ }
    throw error
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server) await server.close().catch(() => {})
  }
}

/** 测试用：直接拿到 JPEG→ffmpeg 管道，验证 MOTION_FFMPEG 覆盖真实生效（不启动 Chrome）。 */
export { createJpegPipe as _createJpegPipe }
