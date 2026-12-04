/**
 * Chrome/Chromium discovery + a minimal, self-contained CDP client.
 *
 * v2 render pipeline only needs a handful of DevTools calls:
 *   Page.enable / Runtime.enable / Page.navigate / Runtime.evaluate /
 *   Page.captureScreenshot / Emulation.setDeviceMetricsOverride
 * so we speak raw CDP over Node's global `WebSocket` instead of adding a
 * puppeteer/playwright dependency. Nothing here imports the legacy
 * `scripts/lib/browser.mjs`.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

export const CHROME_ENV = 'MOTION_CHROME'

const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'

function addCandidate(list, path) {
  if (path && !list.includes(path)) list.push(path)
}

function versionDesc(a, b) {
  const va = Number((a.match(/(\d+)/) ?? [])[1] ?? 0)
  const vb = Number((b.match(/(\d+)/) ?? [])[1] ?? 0)
  return vb - va
}

/** Playwright browser caches we may reuse (read-only; we never import playwright). */
function playwrightCaches() {
  const caches = []
  if (isMac) caches.push(join(homedir(), 'Library/Caches/ms-playwright'))
  else if (isWin) caches.push(join(process.env.LOCALAPPDATA ?? '', 'ms-playwright'))
  caches.push(join(homedir(), '.cache/ms-playwright'))
  caches.push('/ms-playwright')
  return caches
}

/**
 * Candidate Chrome binaries in priority order (may not exist; never throws).
 *   1. MOTION_CHROME
 *   2. Playwright headless shell / chromium caches (newest first)
 *   3. macOS / Linux / Windows well-known install locations
 *   4. bare names on PATH
 * @returns {string[]}
 */
export function chromeCandidates() {
  const list = []
  addCandidate(list, process.env[CHROME_ENV])

  for (const cache of playwrightCaches()) {
    if (!existsSync(cache)) continue
    let entries = []
    try {
      entries = readdirSync(cache)
    } catch {
      continue
    }
    const shells = entries.filter((e) => e.startsWith('chromium_headless_shell-')).sort(versionDesc)
    const fulls = entries.filter((e) => e.startsWith('chromium-')).sort(versionDesc)
    for (const entry of shells) {
      const base = join(cache, entry)
      for (const variant of [
        'chrome-headless-shell-mac-arm64/chrome-headless-shell',
        'chrome-headless-shell-mac-x64/chrome-headless-shell',
        'chrome-headless-shell-linux64/chrome-headless-shell',
        'chrome-headless-shell-win64/chrome-headless-shell.exe',
      ]) addCandidate(list, join(base, variant))
    }
    for (const entry of fulls) {
      const base = join(cache, entry)
      for (const variant of [
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium',
        'chrome-linux/chrome',
        'chrome-win/chrome.exe',
      ]) addCandidate(list, join(base, variant))
    }
  }

  if (isMac) {
    addCandidate(list, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    addCandidate(list, '/Applications/Chromium.app/Contents/MacOS/Chromium')
    addCandidate(list, '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary')
    addCandidate(list, '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
    addCandidate(list, '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser')
    addCandidate(list, join(homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'))
  } else if (isWin) {
    addCandidate(list, join(process.env.PROGRAMFILES ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'))
    addCandidate(list, join(process.env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'))
    addCandidate(list, join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'))
  } else {
    for (const p of [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      '/opt/google/chrome/chrome',
    ]) addCandidate(list, p)
  }

  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    for (const dir of (process.env.PATH ?? '').split(':')) {
      if (dir) addCandidate(list, join(dir, name))
    }
  }
  return list
}

function isExecutableFile(path) {
  if (!path) return false
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * First existing Chrome/Chromium binary, or null.
 * An explicit path (env/`--chrome`) always wins if it exists.
 * @param {string} [explicit]
 * @returns {string|null}
 */
export function findChrome(explicit) {
  const explicitPath = explicit ?? process.env[CHROME_ENV]
  if (explicitPath && isExecutableFile(explicitPath)) return explicitPath
  for (const candidate of chromeCandidates()) {
    if (candidate !== explicitPath && isExecutableFile(candidate)) return candidate
  }
  return null
}

/** Human-readable list of what was tried (for error messages). */
export function chromeLookupHint() {
  const candidates = chromeCandidates()
  const lines = candidates.map((p) => `  - ${p}${isExecutableFile(p) ? ' (exists)' : ''}`)
  return [
    '找不到 Chrome/Chromium 可执行文件。',
    `设置环境变量 ${CHROME_ENV}=<可执行文件>，或安装 Google Chrome / Playwright headless shell。`,
    '已按优先级尝试：',
    ...lines,
  ].join('\n')
}

/**
 * Chrome path or a descriptive Error.
 * @param {string} [explicit]
 * @returns {string}
 */
export function requireChrome(explicit) {
  const chrome = findChrome(explicit)
  if (!chrome) throw new Error(chromeLookupHint())
  return chrome
}

/* -------------------------------------------------------------------------- */
/* CDP connection                                                             */
/* -------------------------------------------------------------------------- */

/** Tiny CDP client over a WebSocket (browser/dom `WebSocket` or a compatible fake in tests). */
export class CdpConnection {
  constructor(ws, { defaultTimeoutMs = 30000 } = {}) {
    this.ws = ws
    this.defaultTimeoutMs = defaultTimeoutMs
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    this.closed = false
    ws.addEventListener('message', (event) => this.#handleMessage(event?.data))
    ws.addEventListener('close', () => this.#handleClose())
    ws.addEventListener('error', () => this.#handleClose())
  }

  #handleClose() {
    if (this.closed) return
    this.closed = true
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer)
      reject(new Error('CDP 连接已关闭'))
    }
    this.pending.clear()
  }

  #handleMessage(raw) {
    let msg
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw))
    } catch {
      return
    }
    if (msg?.id && this.pending.has(msg.id)) {
      const { resolve, reject, timer } = this.pending.get(msg.id)
      clearTimeout(timer)
      this.pending.delete(msg.id)
      if (msg.error) reject(new Error(`CDP ${msg.error.message ?? 'error'} (code ${msg.error.code ?? '?'})`))
      else resolve(msg.result ?? {})
      return
    }
    if (msg?.method) {
      const handlers = this.listeners.get(msg.method)
      if (handlers) for (const handler of [...handlers]) handler(msg.params ?? {})
    }
  }

  /**
   * Send a CDP command.
   * @param {string} method
   * @param {object} [params]
   * @param {{timeoutMs?:number}} [opts]
   */
  send(method, params = {}, { timeoutMs } = {}) {
    if (this.closed) return Promise.reject(new Error(`CDP 连接已关闭，无法发送 ${method}`))
    const id = this.nextId++
    const payload = { id, method, params }
    const limit = timeoutMs ?? this.defaultTimeoutMs
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP 超时：${method}（${limit}ms）`))
      }, limit)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.ws.send(JSON.stringify(payload))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error(`CDP 发送失败：${method}：${error.message}`))
      }
    })
  }

  /** Subscribe to a CDP event; returns an unsubscribe function. */
  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set())
    this.listeners.get(method).add(handler)
    return () => this.listeners.get(method)?.delete(handler)
  }

  /** Wait for one CDP event (e.g. Page.loadEventFired). */
  once(method, timeoutMs = this.defaultTimeoutMs) {
    return new Promise((resolve, reject) => {
      const off = this.on(method, (params) => {
        clearTimeout(timer)
        off()
        resolve(params)
      })
      const timer = setTimeout(() => {
        off()
        reject(new Error(`CDP 事件超时：${method}（${timeoutMs}ms）`))
      }, timeoutMs)
    })
  }

  close() {
    if (this.closed) return
    this.closed = true
    try {
      this.ws.close()
    } catch {
      /* ignore */
    }
  }
}

/**
 * Open a CDP WebSocket.
 * @param {string} wsUrl
 * @param {{timeoutMs?:number}} [opts]
 * @returns {Promise<CdpConnection>}
 */
export function connectCdp(wsUrl, { timeoutMs = 15000 } = {}) {
  if (typeof WebSocket !== 'function') {
    return Promise.reject(new Error('当前 Node 没有全局 WebSocket（需要 Node >= 22）'))
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const ws = new WebSocket(wsUrl)
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      reject(new Error(`CDP WebSocket 连接超时（${timeoutMs}ms）：${wsUrl}`))
    }, timeoutMs)
    ws.addEventListener('open', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(new CdpConnection(ws))
    })
    ws.addEventListener('error', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(`CDP WebSocket 连接失败：${wsUrl}`))
    })
  })
}

/* -------------------------------------------------------------------------- */
/* Chrome process launch                                                      */
/* -------------------------------------------------------------------------- */

function isHeadlessShell(chrome) {
  return /headless[-_]shell/i.test(chrome)
}

/** Offline/deterministic flags shared by all launches. */
export function chromeArgs({ chrome, width = 1920, height = 1080, profileDir, webgl = false } = {}) {
  const args = []
  if (!isHeadlessShell(chrome)) args.push('--headless=new')
  args.push(
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints',
    '--metrics-recording-only',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--allow-file-access-from-files',
    ...(webgl
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl']
      : ['--disable-gpu']),
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
  )
  if (profileDir) args.push(`--user-data-dir=${profileDir}`)
  args.push(`--window-size=${width},${height}`)
  return args
}

async function waitForDevtoolsUrl(child, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`Chrome 在 ${timeoutMs}ms 内没有打开 DevTools 端口。stderr 末尾：\n${buffer.slice(-2000)}`))
    }, timeoutMs)
    const cleanup = () => {
      clearTimeout(timer)
      child.stderr?.off('data', onData)
      child.off('exit', onExit)
    }
    const onData = (chunk) => {
      buffer += chunk.toString('utf8')
      if (buffer.length > 64000) buffer = buffer.slice(-32000)
      const match = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) {
        cleanup()
        resolve(match[1])
      }
    }
    const onExit = (code) => {
      cleanup()
      reject(new Error(`Chrome 启动后提前退出（code ${code}）。stderr 末尾：\n${buffer.slice(-2000)}`))
    }
    child.stderr?.on('data', onData)
    child.once('exit', onExit)
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchJson(url, { timeoutMs = 5000 } = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`HTTP ${response.status}：${url}`)
  return response.json()
}

/**
 * Launch one headless Chrome and attach to its first page target.
 * Callers must always `await session.close()`.
 *
 * @param {{chrome?:string,width?:number,height?:number,timeoutMs?:number,
 *          launchTimeoutMs?:number,userDataDir?:string}} [opts]
 */
export async function openBrowser(opts = {}) {
  const chrome = requireChrome(opts.chrome)
  const width = Number(opts.width ?? 1920)
  const height = Number(opts.height ?? 1080)
  const timeoutMs = Number(opts.timeoutMs ?? 30000)
  const launchTimeoutMs = Number(opts.launchTimeoutMs ?? 20000)
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`视口尺寸非法：${width}x${height}`)
  }
  const profileDir = opts.userDataDir ?? mkdtempSync(join(tmpdir(), 'dsh-motion-v2-chrome-'))

  const child = spawn(
    chrome,
    [...chromeArgs({ chrome, width, height, profileDir, webgl: opts.webgl === true }), '--remote-debugging-port=0', '--remote-allow-origins=*', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let stderrTail = ''
  child.stderr?.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-6000)
  })
  child.once('error', (error) => {
    stderrTail = `${stderrTail}\nspawn error: ${error.message}`
  })

  let pageCdp = null
  let closed = false
  const cleanup = async () => {
    if (closed) return
    closed = true
    try {
      pageCdp?.close()
    } catch {
      /* ignore */
    }
    if (!child.killed) child.kill('SIGTERM')
    const exited = await Promise.race([
      new Promise((resolve) => child.once('exit', () => resolve(true))),
      sleep(2000).then(() => false),
    ])
    if (!exited) {
      try {
        child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }
    if (!opts.userDataDir) await rm(profileDir, { recursive: true, force: true }).catch(() => {})
  }

  try {
    const browserWs = await waitForDevtoolsUrl(child, launchTimeoutMs)
    const portMatch = browserWs.match(/127\.0\.0\.1:(\d+)\//)
    if (!portMatch) throw new Error(`无法从 DevTools URL 解析端口：${browserWs}`)
    const port = portMatch[1]

    let page = null
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      try {
        const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`)
        page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        if (page) break
      } catch {
        /* Chrome may not serve /json/list yet */
      }
      await sleep(50)
    }
    if (!page) throw new Error('Chrome 没有可用的 page target（/json/list 为空）')

    pageCdp = await connectCdp(page.webSocketDebuggerUrl, { timeoutMs })
    await pageCdp.send('Page.enable', {}, { timeoutMs })
    await pageCdp.send('Runtime.enable', {}, { timeoutMs })
    await pageCdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height },
      { timeoutMs },
    )
    await pageCdp.send('Emulation.setEmulatedMedia', { media: 'screen' }, { timeoutMs })

    /** Evaluate JS in the page and return the value by value. */
    const evaluate = async (expression, { awaitPromise = false, timeoutMs: evalTimeout = timeoutMs } = {}) => {
      const { result, exceptionDetails } = await pageCdp.send(
        'Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise },
        { timeoutMs: evalTimeout },
      )
      if (exceptionDetails) {
        const detail = exceptionDetails.exception?.description ?? exceptionDetails.text ?? '未知页面异常'
        throw new Error(`页面脚本异常：${detail}`)
      }
      return result?.value
    }

    /** Add a script that runs before every new document (e.g. alias READY -> __ready). */
    const addInitScript = async (source) => {
      if (typeof source !== 'string' || !source.trim()) throw new Error('addInitScript 需要非空 source')
      return pageCdp.send('Page.addScriptToEvaluateOnNewDocument', { source })
    }

    /** Wait until the page exposes `window.__ready === true` (booleans or promises). */
    const waitReady = async ({ timeoutMs: readyTimeout = 15000 } = {}) => {
      await evaluate(
        `(async () => {
          const deadline = performance.now() + ${readyTimeout};
          if (document.fonts && document.fonts.ready) {
            try { await document.fonts.ready; } catch {}
          }
          for (;;) {
            const flag = window.__ready;
            if (flag && typeof flag.then === 'function') { try { await flag; } catch {} }
            if (window.__ready === true) return true;
            if (performance.now() > deadline) throw new Error('window.__ready 等待超时（${readyTimeout}ms）');
            await new Promise((resolve) => setTimeout(resolve, 16));
          }
        })()`,
        { awaitPromise: true, timeoutMs: readyTimeout + 5000 },
      )
    }

    /** Wait two animation frames so the latest state is painted. */
    const awaitPaint = () =>
      evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))', {
        awaitPromise: true,
      })

    /** Navigate to a URL and resolve after load + `window.__ready`. */
    const goto = async (url, { readyTimeoutMs = 15000 } = {}) => {
      const loaded = pageCdp.once('Page.loadEventFired', Math.max(timeoutMs, readyTimeoutMs + 5000))
      await pageCdp.send('Page.navigate', { url }, { timeoutMs })
      try {
        await loaded
      } catch {
        // about:blank / hash-only navigations may skip load events; fall through to ready check.
      }
      await waitReady({ timeoutMs: readyTimeoutMs })
      await awaitPaint()
    }

    /**
     * Set the page time and wait for paint.
     * The page contract is `window.render(t)` (pure function of seconds).
     */
    const setTime = async (t) => {
      const seconds = Number(t)
      if (!Number.isFinite(seconds)) throw new Error(`window.render(t) 需要有限数字，收到：${t}`)
      await evaluate(
        `(async () => {
          if (typeof window.render !== 'function') {
            throw new Error('页面缺少 window.render(t)：' + location.href);
          }
          await window.render(${seconds});
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
          return true;
        })()`,
        { awaitPromise: true },
      )
    }

    /** Capture the viewport as a Buffer. JPEG is much cheaper than PNG for frame streams. */
    const captureBuffer = async ({ format = 'png', quality = 92 } = {}) => {
      const params = { format, fromSurface: true, captureBeyondViewport: false }
      if (format === 'jpeg') params.quality = Math.max(0, Math.min(100, Number(quality) || 92))
      const { data } = await pageCdp.send('Page.captureScreenshot', params, { timeoutMs })
      if (!data) throw new Error('Page.captureScreenshot 没有返回图像数据')
      return Buffer.from(data, 'base64')
    }

    /** Capture the viewport as PNG/JPEG into outPath. */
    const capture = async (outPath, options = {}) => {
      const buffer = await captureBuffer(options)
      const { mkdirSync, writeFileSync } = await import('node:fs')
      const { dirname } = await import('node:path')
      mkdirSync(dirname(outPath), { recursive: true })
      writeFileSync(outPath, buffer)
      return outPath
    }

    return {
      chrome,
      width,
      height,
      goto,
      addInitScript,
      setTime,
      capture,
      captureBuffer,
      evaluate,
      waitReady,
      awaitPaint,
      close: cleanup,
    }
  } catch (error) {
    await cleanup().catch(() => {})
    const hint = stderrTail.trim() ? `\nChrome stderr 末尾：\n${stderrTail.slice(-2500)}` : ''
    throw new Error(`启动 headless Chrome 失败：${error.message}${hint}`)
  }
}
