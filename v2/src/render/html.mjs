/**
 * HTML project → MP4 renderer for v2.
 *
 * Consumes a compiled project produced by `v2/src/compile.mjs`:
 *   project/plan.json     RenderPlan (mode / fps / aspect / duration / scenes)
 *   project/scenes.json   [{id, role, source, start, duration}]  (source 相对 projectDir)
 *   project/index.html    template mode entry (whole film on one page)
 *   project/scenes/<id>/index.html   generated mode, one page per scene
 *
 * Page contract: `window.__ready === true` after init, `window.render(t)` is a
 * pure function of **scene-local** seconds t ∈ [0, scene.duration).
 *
 * Pipeline: static HTTP server → headless Chrome CDP → one screenshot per frame
 * → per-scene H.264 encode → concat → probe.
 */
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'

import { findChrome, openBrowser } from './browser.mjs'
import { concatClips, encodeFrames } from './assemble.mjs'
import { probeMp4 } from './probe.mjs'

/** Frozen-ish pixel mapping for the three schema aspects. */
export const ASPECT_SIZES = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
}

/**
 * Pixel size for a schema aspect.
 * @param {string} aspect
 * @returns {{width:number,height:number}|null}
 */
export function resolutionForAspect(aspect) {
  return ASPECT_SIZES[aspect] ?? null
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
}

/**
 * MIME type by extension (defaults to octet-stream).
 * @param {string} filePath
 * @returns {string}
 */
export function mimeFor(filePath) {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Serve a project directory over http://127.0.0.1:<random port>.
 * Needed so pages can load relative css/js/font assets and use fetch/modules.
 *
 * @param {string} rootDir
 * @param {{host?:string, port?:number}} [opts]
 * @returns {Promise<{url:string, port:number, root:string, close:()=>Promise<void>}>}
 */
export async function startStaticServer(rootDir, opts = {}) {
  const root = resolve(rootDir)
  if (!existsSync(root)) throw new Error(`静态服务根目录不存在：${root}`)
  const host = opts.host ?? '127.0.0.1'
  const sockets = new Set()

  const server = createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('405 method not allowed')
        return
      }
      const url = new URL(req.url ?? '/', 'http://localhost')
      let pathname
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('400 bad url')
        return
      }
      let target = resolve(root, `.${pathname}`)
      if (target !== root && !target.startsWith(root + sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('403 forbidden')
        return
      }
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html')
      if (!existsSync(target) || !statSync(target).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(`404 not found: ${pathname}`)
        return
      }
      const data = await readFile(target)
      res.writeHead(200, {
        'Content-Type': mimeFor(target),
        'Content-Length': String(data.byteLength),
        'Cache-Control': 'no-store',
      })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(`500 ${error.message}`)
    }
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  await new Promise((resolvePromise, rejectPromise) => {
    const onError = (error) => {
      server.off('error', onError)
      rejectPromise(new Error(`静态服务启动失败：${error.message}`))
    }
    server.on('error', onError)
    server.listen(opts.port ?? 0, host, () => {
      server.off('error', onError)
      resolvePromise()
    })
  })

  const address = server.address()
  return {
    url: `http://${host}:${address.port}`,
    port: address.port,
    root,
    close: async () => {
      const done = new Promise((resolvePromise) => server.close(() => resolvePromise()))
      for (const socket of sockets) socket.destroy()
      await done
    },
  }
}

function readJsonFile(filePath, label) {
  if (!existsSync(filePath)) return null
  let text
  try {
    text = readFileSync(filePath, 'utf8')
  } catch (error) {
    throw new Error(`无法读取 ${label}：${filePath}（${error.message}）`)
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${filePath}（${error.message}）`)
  }
}

/**
 * Read `plan.json` / `scenes.json` from a compiled project.
 * Both are optional here; `planRenderJobs` decides whether the result is usable.
 *
 * @param {string} projectDir
 * @returns {{plan:object|null, scenes:object[]|null, warnings:string[]}}
 */
export function readProjectFiles(projectDir) {
  const root = resolve(projectDir)
  const warnings = []
  const plan = readJsonFile(join(root, 'plan.json'), 'plan.json')
  const rawScenes = readJsonFile(join(root, 'scenes.json'), 'scenes.json')
  let scenes = null
  if (rawScenes) {
    if (Array.isArray(rawScenes)) scenes = rawScenes
    else if (Array.isArray(rawScenes.scenes)) scenes = rawScenes.scenes
    else if (Array.isArray(rawScenes.items)) scenes = rawScenes.items
    else throw new Error(`scenes.json 结构不合法（需要数组或 {scenes:[...]}）：${join(root, 'scenes.json')}`)
  }
  return { plan, scenes, warnings }
}

function safeFileId(id) {
  const cleaned = String(id ?? 'scene').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return cleaned || 'scene'
}

function toPosixRel(root, filePath) {
  return relative(root, filePath).split(sep).join('/')
}

/**
 * Decide the render jobs for a project without touching Chrome.
 * Pure-ish (reads nothing, only joins paths) so tests can exercise the logic.
 *
 * `maxFrames` implements the CLI `--frames N` short-sample flag: the total frame
 * budget is consumed scene-by-scene in order; the last scene may be partial.
 *
 * @param {{projectDir:string, plan:object|null, scenes:object[]|null,
 *          fps?:number, maxFrames?:number}} input
 * @returns {{
 *   ok:boolean, mode:'template'|'generated', fps:number, duration:number,
 *   width:number, height:number, aspect:string,
 *   jobs:Array<{id:string,role:string|null,source:string,pagePath:string,pageRel:string,
 *               start:number,duration:number,frames:number,plannedFrames:number,
 *               partial:boolean,template:boolean}>,
 *   totalFrames:number, renderedFrames:number, warnings:string[]
 * }}
 */
export function planRenderJobs({ projectDir, plan, scenes, fps: fpsOverride, maxFrames } = {}) {
  const root = resolve(projectDir)
  const warnings = []
  const fps = Number(fpsOverride ?? plan?.fps ?? 30)
  if (!Number.isInteger(fps) || fps <= 0 || fps > 120) {
    throw new Error(`fps 非法：${fpsOverride ?? plan?.fps}（需要 1–120 的整数）`)
  }
  const aspect = plan?.aspect ?? '16:9'
  const fallbackSize = resolutionForAspect(aspect)
  if (!fallbackSize) warnings.push(`未知 aspect "${aspect}"，分辨率回退 1920x1080`)
  const width = fallbackSize?.width ?? 1920
  const height = fallbackSize?.height ?? 1080

  const hasIndex = existsSync(join(root, 'index.html'))
  let mode = plan?.mode ?? null
  if (mode !== 'template' && mode !== 'generated') {
    if (scenes && scenes.length > 0) {
      mode = scenes.length === 1 && hasIndex && !scenes[0].source?.startsWith('scenes/') ? 'template' : 'generated'
      warnings.push(`plan.json 缺失 mode，按文件布局推断为 ${mode}`)
    } else if (hasIndex) {
      mode = 'template'
      warnings.push('plan.json 与 scenes.json 缺失，按 project/index.html 推断为 template')
    } else {
      throw new Error(
        `无法识别渲染项目：${root}\n`
          + '需要 project/plan.json（RenderPlan）与 project/scenes.json，或 template 的 project/index.html。',
      )
    }
  }

  const jobs = []
  if (mode === 'template') {
    const entry = scenes?.[0] ?? null
    const source = typeof entry?.source === 'string' ? entry.source : 'index.html'
    const pagePath = resolve(root, source)
    const duration = Number(plan?.duration ?? entry?.duration)
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error(`无法确定 template 时长：${root}（需要 plan.json.duration > 0）`)
    }
    if (!Number.isFinite(Number(entry?.duration)) && entry) {
      warnings.push('scenes.json[0].duration 缺失，使用 plan.duration')
    } else if (entry && Math.abs(Number(entry.duration) - duration) > 1e-6) {
      warnings.push(`template 时长不一致：plan.duration=${duration}，scenes[0].duration=${entry.duration}`)
    }
    jobs.push({
      id: safeFileId(plan?.id ?? 'film'),
      role: entry?.role ?? null,
      source,
      pagePath,
      pageRel: toPosixRel(root, pagePath),
      start: 0,
      duration,
      frames: Math.round(duration * fps),
      plannedFrames: Math.round(duration * fps),
      partial: false,
      template: true,
    })
  } else {
    const sceneList = scenes?.length ? scenes : (plan?.scenes ?? [])
    if (!sceneList.length) throw new Error(`generated 项目没有 scenes：${root}（缺少 scenes.json / plan.scenes）`)
    let cursor = 0
    for (const [index, scene] of sceneList.entries()) {
      const id = String(scene?.id ?? `scene-${index + 1}`)
      const duration = Number(scene?.duration)
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error(`scene "${id}" 的 duration 非法：${scene?.duration}`)
      }
      const source = typeof scene.source === 'string' && scene.source
        ? scene.source
        : join('scenes', id, 'index.html')
      const pagePath = resolve(root, source)
      const start = Number.isFinite(Number(scene.start)) ? Number(scene.start) : cursor
      if (Number.isFinite(Number(scene.start)) && Math.abs(Number(scene.start) - cursor) > 0.5 / fps) {
        warnings.push(`scene "${id}" start=${scene.start} 与前序累计 ${cursor} 不一致（按累计时长渲染）`)
      }
      const frames = Math.round((cursor + duration) * fps) - Math.round(cursor * fps)
      jobs.push({
        id: safeFileId(id),
        role: scene.role ?? null,
        source: source.split(sep).join('/'),
        pagePath,
        pageRel: toPosixRel(root, pagePath),
        start: cursor,
        duration,
        frames: Math.max(0, frames),
        plannedFrames: Math.max(0, frames),
        partial: false,
        template: false,
      })
      cursor += duration
    }
    const planDuration = Number(plan?.duration)
    if (Number.isFinite(planDuration) && Math.abs(planDuration - cursor) > (1.5 / fps)) {
      warnings.push(`scenes 总时长 ${cursor.toFixed(4)}s 与 plan.duration ${planDuration}s 不一致（差 ${(cursor - planDuration).toFixed(4)}s）`)
    }
  }

  const totalFrames = jobs.reduce((sum, job) => sum + job.frames, 0)
  let budget = maxFrames === undefined || maxFrames === null ? null : Number(maxFrames)
  if (budget !== null && (!Number.isInteger(budget) || budget <= 0)) {
    throw new Error(`--frames 需要正整数，收到：${maxFrames}`)
  }
  let renderedFrames = 0
  if (budget !== null) {
    for (const job of jobs) {
      const take = Math.min(job.frames, Math.max(0, budget - renderedFrames))
      job.frames = take
      job.partial = take > 0 && take < job.plannedFrames
      renderedFrames += take
    }
  } else {
    renderedFrames = totalFrames
  }
  const duration = mode === 'template'
    ? jobs[0].duration
    : jobs.reduce((sum, job) => sum + job.duration, 0)

  return {
    ok: true,
    mode,
    fps,
    duration,
    width,
    height,
    aspect,
    jobs,
    totalFrames,
    renderedFrames,
    warnings,
  }
}

function encodeUrlPath(relPath) {
  return relPath.split('/').filter(Boolean).map(encodeURIComponent).join('/')
}

function cleanPreviousOutputs(outDir) {
  const framesDir = join(outDir, 'frames')
  rmSync(framesDir, { recursive: true, force: true })
  if (!existsSync(outDir)) return
  for (const name of readdirSync(outDir)) {
    if (/^scene-.*\.mp4$/.test(name) || name === 'final.mp4') {
      try {
        unlinkSync(join(outDir, name))
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Render a compiled project to MP4.
 *
 * @param {string} projectDir
 * @param {{
 *   outDir?:string, fps?:number, width?:number, height?:number, frames?:number,
 *   crf?:number, chrome?:string, keepFrames?:boolean,
 *   onProgress?:(event:object)=>void
 * }} [opts]
 * @returns {Promise<{
 *   ok:true, projectDir:string, mode:string, outDir:string, framesDir:string,
 *   mp4:string, clips:Array<{id:string,path:string,frames:number,duration:number}>,
 *   fps:number, width:number, height:number, aspect:string,
 *   frames:number, plannedFrames:number, duration:number,
 *   probe:object, warnings:string[], chrome:string, elapsedMs:number
 * }>}
 */
export async function renderHtmlProject(projectDir, opts = {}) {
  const startedAt = Date.now()
  const root = resolve(projectDir)
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`渲染项目不存在：${root}`)
  }
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {}

  const { plan, scenes } = readProjectFiles(root)
  const planInfo = planRenderJobs({ projectDir: root, plan, scenes, fps: opts.fps, maxFrames: opts.frames })
  let { fps, width, height, aspect } = planInfo
  if (opts.width !== undefined) width = Number(opts.width)
  if (opts.height !== undefined) height = Number(opts.height)
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`渲染尺寸非法：${width}x${height}`)
  }
  if (width % 2 !== 0 || height % 2 !== 0) {
    throw new Error(`渲染尺寸必须为偶数（yuv420p）：${width}x${height}`)
  }

  const renderable = planInfo.jobs.filter((job) => job.frames > 0)
  if (renderable.length === 0) {
    throw new Error(`没有可渲染的帧（--frames=${opts.frames ?? '未设置'}）`)
  }
  for (const job of renderable) {
    if (!existsSync(job.pagePath)) {
      throw new Error(
        `缺少 scene 页面：${job.pagePath}\n`
          + `scenes.json 的 source 或 generated 约定 project/scenes/<id>/index.html 不存在。`,
      )
    }
  }

  const outDir = resolve(opts.outDir ?? join(root, 'out'))
  mkdirSync(outDir, { recursive: true })
  cleanPreviousOutputs(outDir)
  const framesDir = join(outDir, 'frames')
  mkdirSync(framesDir, { recursive: true })

  const keepFrames = opts.keepFrames !== false
  const crf = Number(opts.crf ?? 18)

  let browser = null
  let server = null
  const clips = []
  try {
    server = await startStaticServer(root)
    browser = await openBrowser({ chrome: opts.chrome, width, height })
    onProgress({ phase: 'start', mode: planInfo.mode, fps, width, height, frames: planInfo.renderedFrames, chrome: browser.chrome })

    let globalFrame = 0
    for (const job of renderable) {
      onProgress({ phase: 'scene-start', scene: job.id, frames: job.frames, partial: job.partial })
      const sceneFrameDir = join(framesDir, job.id)
      mkdirSync(sceneFrameDir, { recursive: true })
      const url = `${server.url}/${encodeUrlPath(job.pageRel)}`
      await browser.goto(url)
      for (let i = 0; i < job.frames; i += 1) {
        const t = i / fps
        await browser.setTime(t)
        await browser.capture(join(sceneFrameDir, `frame-${String(i + 1).padStart(6, '0')}.png`))
        globalFrame += 1
        onProgress({ phase: 'frame', scene: job.id, frame: i + 1, frames: job.frames, globalFrame })
      }
      onProgress({ phase: 'encode', scene: job.id, frames: job.frames })
      const clipPath = join(outDir, `scene-${job.id}.mp4`)
      await encodeFrames(sceneFrameDir, clipPath, { fps, crf })
      clips.push({ id: job.id, path: clipPath, frames: job.frames, duration: job.frames / fps })
      if (!keepFrames) rmSync(sceneFrameDir, { recursive: true, force: true })
    }

    const mp4 = join(outDir, 'final.mp4')
    onProgress({ phase: 'concat', clips: clips.length })
    await concatClips(clips.map((clip) => clip.path), mp4, { fps, crf })
    const probe = await probeMp4(mp4)
    onProgress({ phase: 'done', mp4, duration: probe.duration, frames: probe.frames })
    return {
      ok: true,
      projectDir: root,
      mode: planInfo.mode,
      outDir,
      framesDir,
      mp4,
      clips,
      fps,
      width,
      height,
      aspect,
      frames: planInfo.renderedFrames,
      plannedFrames: planInfo.totalFrames,
      duration: probe.duration,
      probe,
      warnings: planInfo.warnings,
      chrome: browser.chrome,
      elapsedMs: Date.now() - startedAt,
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server) await server.close().catch(() => {})
  }
}

/**
 * True when a render-capable Chrome is available (for tests / CLI preflight).
 * @returns {boolean}
 */
export function isChromeAvailable() {
  return findChrome() !== null
}
