/**
 * Chrome/Chromium discovery + a minimal, self-contained CDP client.
 *
 * v2 render pipeline only needs a handful of DevTools calls:
 *   Page.enable / Runtime.enable / Page.navigate / Runtime.evaluate /
 *   Page.captureScreenshot / Emulation.setDeviceMetricsOverride /
 *   Fetch.enable + Fetch.requestPaused（运行期离线白名单）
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

/** 不访问网络的本地 scheme：页面只加载这些协议时放行。 */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:'])

/**
 * 场景页面初始化前安装的网络 API 禁用脚本。
 *
 * CDP `Fetch` 只覆盖 HTTP(S) 请求（主文档/子资源/fetch/XHR），覆盖不到
 * WebSocket 握手、EventSource、Service Worker 自己发起的请求，以及
 * WebRTC/WebTransport 等非 HTTP 通道；Worker/SharedWorker 线程也不继承
 * page 级的 Fetch 拦截。这些入口在渲染沙箱里一律替换成抛 SecurityError。
 *
 * @type {string}
 */
const NETWORK_API_LOCKDOWN_SCRIPT = `(() => {
  'use strict'
  const blocked = (name) => function () {
    throw new DOMException('dsh-motion scene isolation: ' + name + ' is disabled while rendering a scene', 'SecurityError')
  }
  const lock = (target, name, value) => {
    try { Object.defineProperty(target, name, { configurable: true, writable: true, value }) } catch {}
  }
  lock(window, 'WebSocket', blocked('WebSocket'))
  lock(window, 'EventSource', blocked('EventSource'))
  lock(window, 'RTCPeerConnection', blocked('RTCPeerConnection'))
  lock(window, 'webkitRTCPeerConnection', blocked('webkitRTCPeerConnection'))
  lock(window, 'WebTransport', blocked('WebTransport'))
  lock(window, 'Worker', blocked('Worker'))
  lock(window, 'SharedWorker', blocked('SharedWorker'))
  try { lock(Navigator.prototype, 'sendBeacon', blocked('navigator.sendBeacon')) } catch {}
  try {
    const proto = typeof ServiceWorkerContainer !== 'undefined' ? ServiceWorkerContainer.prototype : null
    if (proto) lock(proto, 'register', blocked('navigator.serviceWorker.register'))
  } catch {}
})();`

/**
 * 规范化允许访问的 origin 列表。http(s) 只允许完全相同的 origin（scheme+host+port）。
 *
 * @param {string[]|string|undefined|null} value
 * @returns {string[]}
 */
export function normalizeAllowedOrigins(value) {
  const list = Array.isArray(value) ? value : (value ? [value] : [])
  const origins = new Set()
  for (const item of list) {
    try {
      origins.add(new URL(String(item)).origin)
    } catch {
      /* 非法 origin 直接忽略：宁可 fail closed */
    }
  }
  return [...origins]
}

/**
 * 渲染页面允许发起这个请求吗？
 *
 * 运行期网络约束的白名单（见 openBrowser 里的 CDP Fetch 拦截）：
 *   - 允许本地 scheme：data: / blob: / about:（scene 由 render server 提供，file: 不再放行）；
 *   - 允许 http(s)，但 origin 必须严格等于某个允许的 origin（通常只有本项目的
 *     render static server；不再放行任意回环 host/端口）；
 *   - ws(s)、WebRTC 等其它协议一律拦截（WebSocket/EventSource/Worker/
 *     Service Worker/WebRTC/WebTransport 还会在 init script 里直接禁用）；
 *   - 未传入 allowedOrigins 时 fail closed：所有 http(s) 都拦截。
 *
 * @param {string} rawUrl
 * @param {string[]|string} [allowedOrigins]
 * @returns {boolean}
 */
export function isAllowedNetworkUrl(rawUrl, allowedOrigins = []) {
  let url
  try {
    url = new URL(String(rawUrl))
  } catch {
    return false
  }
  if (LOCAL_SCHEMES.has(url.protocol)) return true
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  return normalizeAllowedOrigins(allowedOrigins).includes(url.origin)
}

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
    let entries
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

/**
 * 离线/确定性 Chrome flags（所有 launch 共用）。
 * @param {{chrome?:string, width?:number, height?:number, profileDir?:string, webgl?:boolean}} [opts]
 * @returns {string[]}
 */
export function chromeArgs({ chrome, width = 1920, height = 1080, profileDir, webgl = false } = {}) {
  const args = []
  if (!isHeadlessShell(chrome)) args.push('--headless=new')
  args.push(
    '--disable-background-networking',
    // 浏览器网络层兜底：外部主机名一律解析失败（回环 IP 直接连接，不需要 DNS）。
    // Fetch 白名单负责页面 HTTP(S) 的精确 origin；这条规则同时挡住 Worker/SW 等
    // 不经过 page 级 Fetch 的域名请求。
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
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
    // --no-sandbox：headless 逐帧渲染常在 CI/容器里以 root 等受限身份运行，关掉沙箱
    // Chrome 才起得来（默认保留）。它降低渲染进程隔离，所以网络侧另有两道运行期
    // 约束兜底：CDP Fetch 只放行本项目 render server 的精确 origin；init script
    // 禁用 WebSocket/EventSource/Worker/SW/WebRTC/WebTransport 等非 HTTP 通道。
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
  )
  if (profileDir) args.push(`--user-data-dir=${profileDir}`)
  args.push(`--window-size=${width},${height}`)
  return args
}

async function waitForDevtoolsUrl(child, timeoutMs = 30000) {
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
 * 网络：打开后立即启用 CDP Fetch 白名单（isAllowedNetworkUrl），scene 页面只能
 * 访问 `allowedOrigins`（通常是本项目 render server 的 origin）与
 * data:/blob:/about:；外部请求（含 file:）在浏览器网络层失败。init script 另外禁用
 * WebSocket/EventSource/Worker/Service Worker/WebRTC/WebTransport/sendBeacon，
 * 并用 `--host-resolver-rules` 让外部主机名解析失败。未传 allowedOrigins 时
 * fail closed（不允许任何 http(s) 请求）。
 *
 * @param {{chrome?:string,width?:number,height?:number,timeoutMs?:number,
 *          launchTimeoutMs?:number,userDataDir?:string,webgl?:boolean,
 *          allowedOrigins?:string[]|string}} [opts]
 * @returns {Promise<{chrome:string,width:number,height:number,
 *   goto:(url:string,opts?:object)=>Promise<void>,
 *   addInitScript:(source:string)=>Promise<object>,
 *   setTime:(t:number)=>Promise<void>,
 *   capture:(outPath:string,options?:object)=>Promise<string>,
 *   captureBuffer:(options?:object)=>Promise<Buffer>,
 *   evaluate:(expression:string,opts?:object)=>Promise<any>,
 *   waitReady:(opts?:object)=>Promise<void>,
 *   awaitPaint:()=>Promise<void>,
 *   blockedRequests:()=>Array<{url:string,resourceType:string|null}>,
 *   close:()=>Promise<void>}>}
 */
export async function openBrowser(opts = {}) {
  const chrome = requireChrome(opts.chrome)
  const width = Number(opts.width ?? 1920)
  const height = Number(opts.height ?? 1080)
  const timeoutMs = Number(opts.timeoutMs ?? 30000)
  const launchTimeoutMs = Number(opts.launchTimeoutMs ?? 30000)
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error(`视口尺寸非法：${width}x${height}`)
  }
  const profileDir = opts.userDataDir ?? mkdtempSync(join(tmpdir(), 'dsh-motion-v2-chrome-'))
  const allowedOrigins = normalizeAllowedOrigins(opts.allowedOrigins)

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

    // 每个新文档在页面脚本之前执行：禁用 Fetch 拦不到的网络 API。
    await pageCdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: NETWORK_API_LOCKDOWN_SCRIPT },
      { timeoutMs },
    )

    // 运行期网络约束（在第一次导航之前生效）：scene 页面只允许本项目 render
    // server 的精确 origin 与本地 scheme，其余请求一律在网络层失败，而不是只靠
    // 静态审计提示。
    // Fetch.requestPaused 是同步事件；这里必须在 Fetch.enable 之前注册监听，
    // 否则首批请求可能在监听就绪前被暂停而无人继续。
    const blockedRequests = []
    pageCdp.on('Fetch.requestPaused', (params) => {
      const requestId = params?.requestId
      if (!requestId) return
      const url = params?.request?.url ?? ''
      if (isAllowedNetworkUrl(url, allowedOrigins)) {
        pageCdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
        return
      }
      blockedRequests.push({ url, resourceType: params?.resourceType ?? null })
      // BlockedByClient 与 Chrome 自己的离线/拦截语义一致，页面侧会看到网络错误。
      pageCdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    })
    await pageCdp.send(
      'Fetch.enable',
      { patterns: [{ urlPattern: '*', requestStage: 'Request' }] },
      { timeoutMs },
    )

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
      /** 被运行期离线约束拦下的请求（诊断/测试用；返回快照）。 */
      blockedRequests: () => blockedRequests.map((item) => ({ ...item })),
      close: cleanup,
    }
  } catch (error) {
    await cleanup().catch(() => {})
    const hint = stderrTail.trim() ? `\nChrome stderr 末尾：\n${stderrTail.slice(-2500)}` : ''
    throw new Error(`启动 headless Chrome 失败：${error.message}${hint}`, { cause: error })
  }
}
