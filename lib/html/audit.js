/**
 * scene HTML 静态契约审计。
 *
 * 契约（ARCHITECTURE.md#scene-contract）：每个 scene 页面必须暴露
 *   - window.__ready = true
 *   - window.render(t)（t 为 scene 局部秒，纯函数）
 * 并且禁止：Date.now / Math.random / 网络请求；图片/字体必须本地化。
 *
 * 除硬契约外还做两类“可修复”静态检查（不改已有 issue 的码/语义）：
 *   - 本地 <script src> / stylesheet <link href> 是否存在（脚本缺失=error，
 *     样式表缺失=warning，都相对 scene 文件解析）；
 *   - CSS transition:/animation: 声明（墙钟动画会破坏 render(t) 的确定性，warning）。
 *
 * 这里只做静态文本检查（不启动 Chrome、不评首帧空镜），用于：
 *   - motion_html_frames 出帧时附带审计结果；
 *   - motion_html_render 渲染前拦截硬契约错误；
 *   - motion_review 写报告。
 *
 * 先剥注释再匹配，避免注释里写“不要用 Date.now”被误判。
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { MotionError, codeOfIssues } from './errors.js'
import { readProject } from './project.js'

/** 把匹配区间替换成等长空白（保留换行），让行号仍然准确。 */
function blankMatches(text, pattern) {
  return text.replace(pattern, (match) => match.replace(/[^\n]/g, ' '))
}

/** 剥掉注释：HTML 注释、JS 块注释、整行 // 注释。 */
export function stripComments(source) {
  let text = String(source ?? '')
  text = blankMatches(text, /<!--[\s\S]*?-->/g)
  text = blankMatches(text, /\/\*[\s\S]*?\*\//g)
  // 行注释：只剥真正的 //（保留 http:// 这类 URL 字符串）
  text = text.replace(/(^|[^:"'])(\/\/[^\n]*)/gm, (_match, prefix, comment) =>
    prefix + comment.replace(/[^\n]/g, ' '))
  return text
}

/** 1-based 行号。 */
function lineAt(text, index) {
  if (index < 0) return undefined
  return text.slice(0, index).split('\n').length
}

function firstMatchLine(text, pattern) {
  const match = pattern.exec(text)
  return match ? lineAt(text, match.index) : undefined
}

const NONDETERMINISTIC = [
  { code: 'scene.contract', pattern: /\bDate\.now\s*\(/, label: 'Date.now()（时间不可复现）' },
  { code: 'scene.contract', pattern: /\bMath\.random\s*\(/, label: 'Math.random()（同一 t 无法保证同一帧）' },
  { code: 'scene.contract', pattern: /\bperformance\.now\s*\(\s*\)/, label: 'performance.now()（时间不可复现）', severity: 'warning' },
]

const NETWORK = [
  { code: 'scene.contract', pattern: /\bfetch\s*\(/, label: 'fetch() 网络请求' },
  { code: 'scene.contract', pattern: /\bXMLHttpRequest\b/, label: 'XMLHttpRequest 网络请求' },
  { code: 'scene.contract', pattern: /\bWebSocket\b/, label: 'WebSocket 网络连接' },
  { code: 'scene.contract', pattern: /\bEventSource\b/, label: 'EventSource 网络连接' },
  { code: 'scene.contract', pattern: /\bsendBeacon\s*\(/, label: 'navigator.sendBeacon 网络请求' },
  { code: 'scene.contract', pattern: /\bserviceWorker\b/, label: 'Service Worker 注册（渲染时被禁用）' },
  { code: 'scene.contract', pattern: /\bRTCPeerConnection\b/, label: 'WebRTC 网络通道（渲染时被禁用）' },
  { code: 'scene.contract', pattern: /\bWebTransport\b/, label: 'WebTransport 网络通道（渲染时被禁用）' },
  { code: 'scene.contract', pattern: /\bnew\s+Worker\s*\(/, label: 'Web Worker（渲染时被禁用，避免绕过网络隔离）' },
  { code: 'scene.contract', pattern: /\bnew\s+SharedWorker\s*\(/, label: 'SharedWorker（渲染时被禁用，避免绕过网络隔离）' },
  { code: 'scene.contract', pattern: /\bimport\s*\(\s*['"]https?:/i, label: '远程模块 import()' },
]

const EXTERNAL_SCRIPT = /<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i
const EXTERNAL_ASSET = /<(?:link|img|image|video|audio|source)\b[^>]*\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//i
const EXTERNAL_CSS = /url\(\s*["']?(?:https?:)?\/\//i
const LEMO_DEMO_SIGNATURE = /\bwindow\.(?:DUR|READY)\b/

/* -------------------------------------------------------------------------- */
/* 本地资源存在性检查                                                          */
/* -------------------------------------------------------------------------- */

/** 只用来抓标签本身；属性在标签字符串（长度受 `>` 限制）里单独解析，避免回溯放大。 */
const SCRIPT_TAG_RE = /<script\b[^>]*>/gi
const LINK_TAG_RE = /<link\b[^>]*>/gi
const SRC_ATTR_RE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
const HREF_ATTR_RE = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
const REL_ATTR_RE = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i

/** 墙钟 CSS 动画声明（transition:/animation:）；不是 t 的纯函数，逐帧会漂移。 */
const CSS_ANIMATION_RE = /(?<![-\w])(?:-webkit-)?(?:transition|animation)\s*:/gi

function attrValue(tag, pattern) {
  const match = pattern.exec(tag)
  if (!match) return null
  return (match[1] ?? match[2] ?? match[3] ?? '').trim() || null
}

/**
 * 把 src/href 归类成本地相对资源；返回 null 表示不检查。
 * 跳过：空值、`#anchor`、协议相对 `//`、任何带 scheme 的 URL（http(s)/data:/about:/blob:…）。
 * @param {string} rawRef
 * @returns {string|null}
 */
function localAssetRef(rawRef) {
  const ref = String(rawRef ?? '').trim()
  if (!ref || ref.startsWith('#') || ref.startsWith('//')) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return null
  const pathPart = ref.split(/[?#]/)[0]
  return pathPart || null
}

/**
 * 解析本地资源绝对路径。
 * - 相对路径：相对 scene 文件所在目录；
 * - `/root` 路径：相对项目根目录（只有调用方给了 rootDir 才检查，否则无法可靠解析）；
 * @param {string} sceneFile
 * @param {string} rawRef
 * @param {string|null} rootDir
 * @returns {string|null}
 */
function resolveAssetPath(sceneFile, rawRef, rootDir) {
  const pathPart = localAssetRef(rawRef)
  if (!pathPart) return null
  let decoded = pathPart
  try {
    decoded = decodeURIComponent(pathPart)
  } catch {
    /* 非法百分号编码就按原样查 */
  }
  if (decoded.startsWith('/')) {
    return rootDir ? resolve(rootDir, decoded.replace(/^\/+/, '')) : null
  }
  return resolve(dirname(sceneFile), decoded)
}

function assetExists(filePath) {
  try {
    return existsSync(filePath) && statSync(filePath).isFile()
  } catch {
    return false
  }
}

/** 资源解析基准（issue 文案用）：区分相对 scene 目录 / 项目根目录。 */
function assetBaseLabel(rawRef) {
  return localAssetRef(rawRef)?.startsWith('/') ? '相对项目根目录' : '相对 scene 目录'
}

function issue(code, severity, message, extra = {}) {
  return { code, severity, message, ...extra }
}

/**
 * 审计单个 scene HTML 文件。
 *
 * @param {string} htmlPath
 * @param {{rootDir?:string}} [options] rootDir 用于解析 `/根相对` 资源路径（默认跳过）
 * @returns {{ok:boolean, file:string, issues:Array<object>, errorCount:number, warningCount:number}}
 */
export function auditScene(htmlPath, options = {}) {
  const file = resolve(String(htmlPath))
  const rootDir = options.rootDir ? resolve(String(options.rootDir)) : null
  const issues = []
  let raw
  try {
    if (!existsSync(file) || !statSync(file).isFile()) {
      throw new MotionError('scene.missing', `scene 页面不存在：${file}`)
    }
    raw = readFileSync(file, 'utf8')
  } catch (error) {
    if (error instanceof MotionError) throw error
    throw new MotionError('project.io', `无法读取 scene 页面：${file}（${error.message}）`, { cause: error })
  }

  const code = stripComments(raw)

  if (!/\bwindow\.render\b/.test(code)) {
    issues.push(issue('scene.contract', 'error', '缺少 window.render(t)：页面必须暴露按 scene 局部时间渲染的函数'))
  }
  if (!/\bwindow\.__ready\b/.test(code)) {
    issues.push(issue('scene.contract', 'error', '缺少 window.__ready：初始化完成后必须置 true，渲染器凭它等待就绪'))
  }
  for (const rule of NONDETERMINISTIC) {
    if (rule.pattern.test(code)) {
      issues.push(issue(rule.code, rule.severity ?? 'error', `禁止 ${rule.label}（scene 必须为 t 的纯函数）`, {
        line: firstMatchLine(code, rule.pattern),
      }))
    }
  }
  for (const rule of NETWORK) {
    if (rule.pattern.test(code)) {
      issues.push(issue(rule.code, rule.severity ?? 'error', `禁止 ${rule.label}（渲染必须离线可复现）`, {
        line: firstMatchLine(code, rule.pattern),
      }))
    }
  }
  if (EXTERNAL_SCRIPT.test(raw)) {
    issues.push(issue('scene.contract', 'error', '禁止外链 <script src="http(s)://…">：脚本必须内联或本地'))
  } else if (EXTERNAL_ASSET.test(raw) || EXTERNAL_CSS.test(raw)) {
    issues.push(issue('scene.contract', 'warning', '检测到 http(s) 外链资源：字体/图片应本地化，避免离线渲染缺资源'))
  }

  // 本地资源存在性：缺 <script src> 是 error（渲染会少脚本、画面可能空白），
  // 缺 stylesheet 是 warning（页面还能跑，但样式会掉）。相对 scene 文件解析。
  const checkedAssets = new Set()
  for (const match of code.matchAll(SCRIPT_TAG_RE)) {
    const ref = attrValue(match[0], SRC_ATTR_RE)
    const target = resolveAssetPath(file, ref, rootDir)
    if (!target || checkedAssets.has(`script:${target}`)) continue
    checkedAssets.add(`script:${target}`)
    if (!assetExists(target)) {
      issues.push(issue(
        'scene.script.missing',
        'error',
        `本地 <script src> 不存在：${ref}（${assetBaseLabel(ref)}解析为 ${target}）`,
        { line: lineAt(code, match.index) },
      ))
    }
  }
  for (const match of code.matchAll(LINK_TAG_RE)) {
    const rel = attrValue(match[0], REL_ATTR_RE)
    if (!rel || !/\bstylesheet\b/i.test(rel)) continue
    const ref = attrValue(match[0], HREF_ATTR_RE)
    const target = resolveAssetPath(file, ref, rootDir)
    if (!target || checkedAssets.has(`style:${target}`)) continue
    checkedAssets.add(`style:${target}`)
    if (!assetExists(target)) {
      issues.push(issue(
        'scene.stylesheet.missing',
        'warning',
        `本地 <link> 样式表不存在：${ref}（${assetBaseLabel(ref)}解析为 ${target}）`,
        { line: lineAt(code, match.index) },
      ))
    }
  }

  // CSS transition:/animation: 依赖墙钟时间，逐帧渲染时同一 t 可能落到不同状态。
  // 这类运动必须由 window.render(t) 驱动（warning：不阻塞渲染，但会破坏可复现性）。
  const animationMatches = [...code.matchAll(CSS_ANIMATION_RE)]
  if (animationMatches.length > 0) {
    issues.push(issue(
      'scene.css-animation',
      'warning',
      '检测到 CSS transition:/animation: 声明（墙钟动画在逐帧渲染时不可复现）：请改用 window.render(t) 驱动运动，不要依赖 transition/animation',
      { line: lineAt(code, animationMatches[0].index) },
    ))
  }

  if (LEMO_DEMO_SIGNATURE.test(code)) {
    issues.push(issue('scene.contract', 'warning', '检测到 window.DUR / window.READY：这是 Lemo demo 适配器约定，v4 scene 应只暴露 window.__ready / window.render(t)'))
  }
  if (!/<meta\b[^>]*\bcharset\s*=/i.test(raw)) {
    issues.push(issue('scene.contract', 'warning', '缺少 <meta charset>，中文可能乱码'))
  }
  if (!/<meta\b[^>]*\bname\s*=\s*["']viewport["']/i.test(raw)) {
    issues.push(issue('scene.contract', 'warning', '缺少 viewport meta；渲染视口固定，但建议声明 width=device-width'))
  }

  const errorCount = issues.filter((item) => item.severity === 'error').length
  return {
    ok: errorCount === 0,
    file,
    issues,
    errorCount,
    warningCount: issues.length - errorCount,
  }
}

/**
 * 审计整个项目（每个 scene 的 source）。
 *
 * @param {string|object} project 项目名/路径/已校验项目
 * @param {{workspace?:string}} [options]
 */
export function auditProject(project, options = {}) {
  const validated = project && typeof project === 'object' && project.__validated === true
  let dir
  let scenes
  if (validated) {
    dir = project.dir
    scenes = project.scenes.map((scene) => ({ id: scene.id, source: scene.source, file: scene.sourcePath }))
  } else {
    const raw = readProject(project, options)
    dir = raw.dir
    scenes = raw.scenes
      .filter((scene) => scene && scene.id)
      .map((scene) => {
        const source = typeof scene.source === 'string' && scene.source
          ? scene.source
          : `scenes/${scene.id}/index.html`
        return { id: scene.id, source: source.split(/[\\/]/).join('/'), file: resolve(dir, source) }
      })
  }

  const results = []
  const issues = []
  for (const scene of scenes) {
    let result
    try {
      result = auditScene(scene.file, { rootDir: dir })
    } catch (error) {
      if (!(error instanceof MotionError)) throw error
      result = {
        ok: false,
        file: scene.file,
        issues: [issue(error.code, 'error', error.message, { scene: scene.id, source: scene.source })],
        errorCount: 1,
        warningCount: 0,
      }
    }
    const sceneIssues = result.issues.map((item) => ({ ...item, scene: scene.id, source: scene.source }))
    issues.push(...sceneIssues)
    results.push({ id: scene.id, source: scene.source, file: scene.file, issues: sceneIssues })
  }

  const errorCount = issues.filter((item) => item.severity === 'error').length
  return {
    ok: errorCount === 0,
    dir,
    scenes: results,
    issues,
    errorCount,
    warningCount: issues.length - errorCount,
  }
}

/**
 * 渲染前门：有 error 级审计问题就抛 scene.contract。
 *
 * @param {string|object} project
 * @param {{workspace?:string}} [options]
 * @returns {ReturnType<typeof auditProject>}
 */
export function assertAuditClean(project, options = {}) {
  const audit = auditProject(project, options)
  if (audit.errorCount > 0) {
    const errors = audit.issues.filter((item) => item.severity === 'error')
    throw new MotionError(
      codeOfIssues(errors, 'scene.contract'),
      [
        `${errors.length} 个 scene 契约错误，先修 scene 再渲染：`,
        ...errors.slice(0, 10).map((item) => `- ${item.scene ?? '?'} (${item.source ?? item.file}): ${item.message}${item.line ? ` [line ${item.line}]` : ''}`),
        errors.length > 10 ? `… 还有 ${errors.length - 10} 条` : '',
      ].filter(Boolean).join('\n'),
      { issues: errors, hint: 'scene 契约见 ARCHITECTURE.md#scene-contract；也可用 motion_html_frames 先看帧。' },
    )
  }
  return audit
}
