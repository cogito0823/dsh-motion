/**
 * scene 工程 → 帧 / MP4。
 *
 * 复用 v2 冻结的渲染层（只读 import，不改 v2）：
 *   v2/src/render/browser.mjs   Chrome 查找 + 自包含 CDP 客户端
 *   v2/src/render/html.mjs      静态服务 + 逐 scene 逐帧截图 + 编码 + 拼接 + probe
 *   v2/src/render/assemble.mjs  ffmpeg 封装（libx264 CRF18 / yuv420p / faststart）
 *   v2/src/render/probe.mjs     ffprobe + signalstats 空镜检测
 *
 * 页面契约：window.__ready === true；window.render(t) 为 scene 局部时间 t 的纯函数。
 * 时间参数格式（DECISIONS D-008）：
 *   "2.5"        全片时间（秒），自动落到所在 scene
 *   "title:2.5"  scene 局部时间
 *   "end" / "title:end"  最后一个可渲染帧
 */
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { findChrome, openBrowser } from '../../v2/src/render/browser.mjs'
import { startStaticServer } from '../../v2/src/render/html.mjs'
import { renderStreaming } from '../../v2/src/render/stream.mjs'
import { detectBlank, probeMp4 } from '../../v2/src/render/probe.mjs'
import { MotionError } from './errors.js'
import { validateProject } from './project.js'
import { assertAuditClean, auditProject } from './audit.js'

/** 是否找得到可用的 Chrome/Chromium（不启动）。 */
export function isChromeAvailable() {
  return findChrome() !== null
}

function safeFileId(id) {
  const cleaned = String(id ?? 'scene').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return cleaned || 'scene'
}

function encodeRelPath(relPath) {
  return relPath.split('/').filter(Boolean).map(encodeURIComponent).join('/')
}

function pageRel(dir, pagePath) {
  return relative(dir, pagePath).split(sep).join('/')
}

function lastFrameTime(scene, fps) {
  return scene.frames > 0 ? Math.max(0, (scene.frames - 1) / fps) : 0
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * 解析一个时间参数成 {scene, t}。
 * @param {object} project validated project
 * @param {string|number} spec
 */
function resolveTimeSpec(project, spec) {
  const sceneIds = project.scenes.map((scene) => scene.id).join(', ')
  if (typeof spec === 'number' && Number.isFinite(spec)) {
    return resolveGlobalTime(project, spec)
  }
  const text = String(spec ?? '').trim()
  if (!text) throw new MotionError('render.failed', 'times 里有空值')

  const colon = text.indexOf(':')
  if (colon > 0) {
    const sceneId = text.slice(0, colon)
    const value = text.slice(colon + 1).trim()
    const scene = project.scenes.find((item) => item.id === sceneId)
    if (!scene) {
      throw new MotionError('render.failed', `times 指定的 scene 不存在："${sceneId}"（可用：${sceneIds}）`)
    }
    return resolveSceneLocalTime(project, scene, value)
  }
  return resolveGlobalTime(project, text)
}

function resolveSceneLocalTime(project, scene, value) {
  if (value === 'end') return { scene, t: lastFrameTime(scene, project.fps), globalTime: scene.start + lastFrameTime(scene, project.fps) }
  const seconds = Number(value)
  if (!Number.isFinite(seconds)) {
    throw new MotionError('render.failed', `times 里的时间非法："${value}"（需要秒数或 end）`)
  }
  const t = clamp(seconds, 0, Math.max(0, scene.duration - 1 / project.fps))
  return { scene, t, globalTime: scene.start + t }
}

function resolveGlobalTime(project, value) {
  if (String(value).trim() === 'end') {
    const scene = project.scenes[project.scenes.length - 1]
    const t = lastFrameTime(scene, project.fps)
    return { scene, t, globalTime: scene.start + t }
  }
  const seconds = Number(value)
  if (!Number.isFinite(seconds)) {
    throw new MotionError('render.failed', `times 里的时间非法："${value}"（需要秒数或 end）`)
  }
  const clamped = clamp(seconds, 0, Math.max(0, project.duration - 1 / project.fps))
  const scene = project.scenes.find((item) => clamped >= item.start - 1e-9
    && clamped < item.start + item.duration - 1e-9)
    ?? project.scenes[project.scenes.length - 1]
  const local = clamp(clamped - scene.start, 0, Math.max(0, scene.duration - 1 / project.fps))
  return { scene, t: local, globalTime: clamped }
}

function normalizeTimeRequests(project, times) {
  const specs = Array.isArray(times) && times.length > 0
    ? times
    : project.scenes.map((scene) => ({
      scene,
      t: lastFrameTime(scene, project.fps) / 2,
      globalTime: scene.start + lastFrameTime(scene, project.fps) / 2,
    }))
  const requests = []
  const seen = new Set()
  for (const spec of specs) {
    const resolved = spec && spec.scene ? spec : resolveTimeSpec(project, spec)
    const key = `${resolved.scene.id}@${resolved.t.toFixed(6)}`
    if (seen.has(key)) continue
    seen.add(key)
    requests.push({ sceneId: resolved.scene.id, source: resolved.scene.source, pagePath: resolved.scene.sourcePath, t: resolved.t, globalTime: resolved.globalTime })
  }
  return requests
}

function framesOutDir(project, options) {
  const raw = options.outDir ?? options.out
  if (!raw) return join(project.dir, 'out', 'frames')
  const text = String(raw)
  return isAbsolute(text) ? text : resolve(project.dir, text)
}

function requirePositiveInteger(value, label) {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) {
    throw new MotionError('render.failed', `${label} 必须是正整数（收到 ${value}）`)
  }
  return number
}

function requireChrome(chrome) {
  if (chrome && existsSync(chrome)) return chrome
  const found = findChrome()
  if (found) return found
  throw new MotionError('render.failed', '找不到 Chrome/Chromium，无法逐帧截图。', {
    hint: '安装 Google Chrome，或用环境变量 MOTION_CHROME=/path/to/chrome 指定；Playwright headless shell 缓存也可用。',
  })
}

/**
 * v4 SCHEMA 的 Plan 没有 `mode` 字段；v2 planRenderJobs 会因此提示
 * “plan.json 缺失 mode，按文件布局推断为 generated”。这是预期行为，不是项目问题，
 * 过滤掉以免每个符合契约的项目都背一条噪声 warning（DECISIONS D-019）。
 */
const V2_EXPECTED_WARNINGS = [
  /plan\.json 缺失 mode[，,]\s*按文件布局推断为/,
]

function filterV2Warnings(warnings = []) {
  return warnings.filter((warning) => !V2_EXPECTED_WARNINGS.some((pattern) => pattern.test(warning)))
}

/**
 * 对 scene 工程抽帧（PNG），同时返回静态审计结果。
 *
 * @param {string|object} project 项目名/路径/已校验项目
 * @param {{times?:Array<string|number>, out?:string, outDir?:string,
 *          width?:number, height?:number, chrome?:string, workspace?:string}} [options]
 * @returns {Promise<{
 *   ok:true, project:string, dir:string, frames:string[], captures:Array<object>,
 *   width:number, height:number, fps:number, audit:object, issues:Array<object>,
 *   warnings:string[], elapsedMs:number
 * }>}
 */
export async function renderFrames(project, options = {}) {
  const startedAt = Date.now()
  const validated = validateProject(project, { workspace: options.workspace })
  const width = requirePositiveInteger(options.width ?? validated.width, 'width')
  const height = requirePositiveInteger(options.height ?? validated.height, 'height')
  const audit = auditProject(validated)
  const requests = normalizeTimeRequests(validated, options.times)
  if (requests.length === 0) {
    throw new MotionError('render.failed', '没有可渲染的抽帧时间点（times 为空）')
  }

  const outputDir = framesOutDir(validated, options)
  mkdirSync(outputDir, { recursive: true })

  const chrome = requireChrome(options.chrome)
  let server = null
  let browser = null
  const frames = []
  const captures = []
  const counters = new Map()
  const cleaned = new Set()
  try {
    server = await startStaticServer(validated.dir)
    browser = await openBrowser({ chrome, width, height, allowedOrigins: [server.url] })
    let currentPage = null
    for (const request of requests) {
      const sceneDir = join(outputDir, safeFileId(request.sceneId))
      if (!cleaned.has(request.sceneId)) {
        rmSync(sceneDir, { recursive: true, force: true })
        cleaned.add(request.sceneId)
      }
      mkdirSync(sceneDir, { recursive: true })
      if (currentPage !== request.pagePath) {
        await browser.goto(`${server.url}/${encodeRelPath(pageRel(validated.dir, request.pagePath))}`)
        currentPage = request.pagePath
      }
      await browser.setTime(request.t)
      const index = (counters.get(request.sceneId) ?? 0) + 1
      counters.set(request.sceneId, index)
      const outPath = join(sceneDir, `frame-${String(index).padStart(6, '0')}.png`)
      await browser.capture(outPath)
      frames.push(outPath)
      captures.push({
        path: outPath,
        scene: request.sceneId,
        source: request.source,
        t: Math.round(request.t * 1e6) / 1e6,
        globalTime: Math.round(request.globalTime * 1e6) / 1e6,
      })
    }
  } catch (error) {
    const auditIssues = audit.errorCount > 0 ? audit.issues : undefined
    if (error instanceof MotionError) {
      if (auditIssues && error.issues.length === 0) error.issues = auditIssues
      throw error
    }
    throw new MotionError('render.failed', `抽帧失败：${error.message}`, { cause: error, issues: auditIssues })
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server) await server.close().catch(() => {})
  }

  return {
    ok: true,
    project: validated.name,
    dir: validated.dir,
    frames,
    captures,
    width,
    height,
    fps: validated.fps,
    audit,
    issues: audit.issues,
    warnings: validated.warnings,
    elapsedMs: Date.now() - startedAt,
  }
}

function resolveOutTargets(project, out) {
  if (!out) {
    const outDir = join(project.dir, 'out')
    return { outDir, outMp4: join(outDir, 'final.mp4'), targetName: 'final.mp4' }
  }
  const text = String(out)
  const resolved = isAbsolute(text) ? text : resolve(project.dir, text)
  if (/\.mp4$/i.test(resolved)) {
    return { outDir: dirname(resolved), outMp4: resolved, targetName: basename(resolved) }
  }
  return { outDir: resolved, outMp4: join(resolved, 'final.mp4'), targetName: 'final.mp4' }
}

/**
 * 渲染整片 MP4。
 *
 * @param {string|object} project
 * @param {{out?:string, frames?:number, width?:number, height?:number, fps?:number,
 *          crf?:number, quality?:number, chrome?:string, keepFrames?:boolean, workspace?:string,
 *          onProgress?:(event:object)=>void}} [options]
 * @returns {Promise<{
 *   ok:true, project:string, dir:string, mp4:string, outDir:string, mode:string,
 *   frames:number, framesDir?:string, plannedFrames:number, totalFrames:number,
 *   fps:number, width:number, height:number, duration:number,
 *   probe:object, clips:Array<object>, audit:object, issues:Array<object>,
 *   warnings:string[], chrome:string, elapsedMs:number
 * }>}
 */
export async function renderProject(project, options = {}) {
  const startedAt = Date.now()
  const validated = validateProject(project, { workspace: options.workspace })
  const audit = assertAuditClean(validated)
  const width = requirePositiveInteger(options.width ?? validated.width, 'width')
  const height = requirePositiveInteger(options.height ?? validated.height, 'height')
  if (width % 2 !== 0 || height % 2 !== 0) {
    throw new MotionError('render.failed', `渲染尺寸必须为偶数（yuv420p）：${width}x${height}`)
  }
  const fps = requirePositiveInteger(options.fps ?? validated.fps, 'fps')
  if (fps > 120) throw new MotionError('render.failed', `fps 上限 120（收到 ${fps}）`)
  const frames = options.frames === undefined || options.frames === null
    ? undefined
    : requirePositiveInteger(options.frames, 'frames')
  const chrome = requireChrome(options.chrome)
  const { outDir, outMp4, targetName } = resolveOutTargets(validated, options.out)
  const crf = Number(options.crf ?? 18)
  if (!Number.isFinite(crf) || crf < 0 || crf > 51) {
    throw new MotionError('render.failed', `crf 必须在 0–51（收到 ${options.crf}）`)
  }

  let result
  try {
    // Direct render: Chrome JPEG -> ffmpeg image2pipe -> single MP4.
    // No PNG intermediates, no per-scene clips, no concat.
    result = await renderStreaming(validated.dir, validated.scenes, {
      out: outMp4,
      fps,
      width,
      height,
      frames,
      crf,
      chrome,
      quality: options.quality,
      onProgress: options.onProgress,
    })
  } catch (error) {
    if (error instanceof MotionError) throw error
    throw new MotionError('render.failed', `渲染失败：${error.message}`, { cause: error })
  }

  if (targetName !== 'final.mp4' && existsSync(result.mp4) && result.mp4 !== outMp4) {
    mkdirSync(dirname(outMp4), { recursive: true })
    renameSync(result.mp4, outMp4)
  }

  return {
    ok: true,
    project: validated.name,
    dir: validated.dir,
    mp4: outMp4,
    outDir,
    mode: result.mode ?? 'generated',
    frames: result.frames,
    framesDir: result.framesDir,
    plannedFrames: result.plannedFrames,
    totalFrames: validated.totalFrames,
    fps: result.fps,
    width: result.width,
    height: result.height,
    duration: result.duration,
    probe: result.probe,
    clips: (result.clips ?? []).map((clip) => ({
      ...clip,
      path: relative(validated.dir, clip.path).split(sep).join('/'),
    })),
    audit,
    issues: audit.issues,
    warnings: [...validated.warnings, ...filterV2Warnings(result.warnings)],
    chrome: result.chrome,
    elapsedMs: Date.now() - startedAt,
  }
}

/**
 * 成片探测：container 事实 + 全片空镜扫描。
 *
 * @param {string} video mp4 路径
 * @param {{sampleFps?:number, workspace?:string}} [options]
 * @returns {Promise<{ok:boolean, video:string, probe:object, blank:object,
 *   issues:Array<object>, elapsedMs:number}>}
 */
export async function probeVideo(video, options = {}) {
  const startedAt = Date.now()
  const file = isAbsolute(String(video)) ? String(video) : resolve(String(video))
  if (!existsSync(file)) {
    throw new MotionError('review.failed', `视频不存在：${file}`, {
      hint: '先用 motion_html_render 出片，再把 mp4 路径传给 motion_probe。',
    })
  }
  let probe
  let blank
  try {
    probe = await probeMp4(file)
    blank = await detectBlank(file, {
      sampleFps: options.sampleFps ?? 4,
    })
  } catch (error) {
    if (error instanceof MotionError) throw error
    throw new MotionError('review.failed', `成片探测失败：${error.message}`, { cause: error })
  }

  const issues = []
  if (!probe.cfr) {
    issues.push({ code: 'review.failed', severity: 'error', message: `不是 CFR：nominal ${probe.fps}fps / avg ${probe.avgFps}fps，${probe.frames} 帧` })
  }
  if (blank.firstFrameBlank) {
    issues.push({ code: 'review.failed', severity: 'error', message: '首帧是空镜（没有可看的对比度）' })
  }
  if (blank.blankCount > 0) {
    issues.push({
      code: 'review.failed',
      severity: 'error',
      message: `检测到 ${blank.blankCount} 个空镜采样（${blank.blankTimes.slice(0, 8).map((time) => `${time}s`).join(', ')}${blank.blankCount > 8 ? '…' : ''}）`,
    })
  }

  return {
    ok: issues.every((item) => item.severity !== 'error'),
    video: file,
    probe,
    blank,
    issues,
    elapsedMs: Date.now() - startedAt,
  }
}

/** renderProject 用的输出路径解析 / warning 过滤（测试可单独断言）。 */
export {
  resolveOutTargets as _resolveOutTargets,
  resolveTimeSpec as _resolveTimeSpec,
  filterV2Warnings as _filterV2Warnings,
}
