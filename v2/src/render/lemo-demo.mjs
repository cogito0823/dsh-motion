// Lemo HTML demo renderer: a generic adapter for `styles/<slug>/demo/index.html`.
// Contract: the page exposes window.READY (aliased to __ready), window.render(t),
// window.DUR, and draws to a 1920x1080 canvas. No per-style code here.
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { startStaticServer } from './html.mjs'
import { openBrowser } from './browser.mjs'
import { encodeFrames } from './assemble.mjs'
import { probeMp4 } from './probe.mjs'

const READY_ALIAS = `
window.__ready = false;
// Lemo demos load local font files that are not always vendored. Do not let a
// missing font block the whole page; fallback fonts are acceptable for the frame.
try {
  if (typeof FontFaceSet !== 'undefined') {
    FontFaceSet.prototype.load = function () { return Promise.resolve([]); };
  }
  if (document.fonts && typeof document.fonts.load === 'function') {
    document.fonts.load = () => Promise.resolve([]);
  }
} catch (error) {}

try {
  Object.defineProperty(window, 'READY', {
    configurable: true,
    get() { return window.__ready === true; },
    set(value) { window.__ready = value === true; },
  });
} catch (error) {
  window.__ready = false;
}
`

/**
 * Render one Lemo demo.
 * @param {string} demoDir directory containing index.html/main.js
 * @param {object} opts { outDir, duration, fps, width, height, chrome, frames, crf }
 */
export async function renderLemoDemo(demoDir, opts = {}) {
  const root = resolve(demoDir)
  const index = join(root, 'index.html')
  if (!existsSync(index)) throw new Error(`Lemo demo 缺少 index.html：${index}`)
  // Lemo demos may import absolute `/core/lib.js`; serve the library root so core/ resolves.
  const libraryRoot = resolve(root, '..', '..')
  const slug = resolve(root, '..').split(/[\\/]/).pop()

  const fps = Number(opts.fps ?? 30)
  const width = Number(opts.width ?? 1920)
  const height = Number(opts.height ?? 1080)
  const durationLimit = opts.duration == null ? null : Number(opts.duration)
  if (!Number.isInteger(fps) || fps <= 0) throw new Error(`fps 非法：${opts.fps}`)
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`尺寸非法：${width}x${height}`)
  }

  const outDir = resolve(opts.outDir ?? join(root, 'out'))
  const framesDir = join(outDir, 'frames')
  rmSync(framesDir, { recursive: true, force: true })
  mkdirSync(framesDir, { recursive: true })

  let server = null
  let browser = null
  const startedAt = Date.now()
  try {
    server = await startStaticServer(libraryRoot)
    browser = await openBrowser({ chrome: opts.chrome, width, height, webgl: true, allowedOrigins: [server.url] })
    await browser.addInitScript(READY_ALIAS)
    let readyError = null
    try {
      await browser.goto(`${server.url}/${slug}/demo/index.html`, { readyTimeoutMs: 5000 })
    } catch (error) {
      readyError = error
    }
    const hasRender = await browser.evaluate("typeof window.render === 'function'")
    if (!hasRender) {
      throw readyError ?? new Error('Lemo demo 没有 window.render(t)')
    }
    await browser.awaitPaint()

    const reported = await browser.evaluate('Number(window.DUR)')
    const fullDuration = Number.isFinite(reported) && reported > 0 ? reported : 10
    const duration = durationLimit == null ? fullDuration : Math.min(durationLimit, fullDuration)
    const planned = Math.max(1, Math.round(duration * fps))
    const total = opts.frames == null ? planned : Math.min(planned, Number(opts.frames))
    if (!Number.isInteger(total) || total <= 0) throw new Error(`frames 非法：${opts.frames}`)

    for (let i = 0; i < total; i += 1) {
      await browser.setTime(i / fps)
      await browser.capture(join(framesDir, `frame-${String(i + 1).padStart(6, '0')}.png`))
    }

    const mp4 = join(outDir, 'final.mp4')
    await encodeFrames(framesDir, mp4, { fps, crf: opts.crf })
    const probe = await probeMp4(mp4)
    return {
      ok: true,
      engine: 'lemo-demo',
      demoDir: root,
      outDir,
      framesDir,
      mp4,
      duration: total / fps,
      sourceDuration: fullDuration,
      fps,
      width,
      height,
      frames: total,
      probe,
      chrome: browser.chrome,
      elapsedMs: Date.now() - startedAt,
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server) await server.close().catch(() => {})
  }
}
