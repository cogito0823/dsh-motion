#!/usr/bin/env node
/**
 * dsh-motion · Markdown local link + heading-anchor checker.
 *
 * 只依赖 Node 内置模块：
 *   - 检查仓库根目录的 *.md（README/CONTRIBUTING/SECURITY/…）、docs 下所有 Markdown、
 *     skills / v2 / examples / market / assets / .github 下的 Markdown；
 *   - 校验相对链接的目标是否存在（http(s)/mailto 等外部链接跳过）；
 *   - 校验 `file.md#anchor` 与同文件 `#anchor` 是否命中 GitHub 风格标题锚点；
 *   - 代码围栏（``` / ~~~）里的内容不当作链接。
 *
 * 用法：
 *   node scripts/check-docs.mjs
 *   node scripts/check-docs.mjs --root <dir>     # 手动测试/检查其他目录
 *
 * 退出码：0 全部通过；1 有断链。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MARKDOWN_RE = /\.(?:md|markdown)$/i
const SKIP_HREF_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i // http:, https:, mailto:, data:, //cdn…
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*$/
const EXPLICIT_ID_RE = /\b(?:id|name)\s*=\s*["']([^"']+)["']/g
const INLINE_LINK_RE = /(!?)\[([^[\]\\]*(?:\\.[^[\]\\]*)*)\]\(\s*(<[^>\n]*>|[^\s)]+)(?:\s+[^)]*)?\s*\)/g
const REF_DEF_RE = /^\s{0,3}\[([^\]]+)\]:\s*(?:<([^>\n]*)>|(\S+))/
const FULL_REF_LINK_RE = /\[([^[\]\\]*(?:\\.[^[\]\\]*)*)\]\[([^\]]*)\]/g
const SHORTCUT_REF_RE = /(?<!!)\[([^[\]]+)\](?![([]|:)/g
const HREF_ATTR_RE = /\b(?:href|src)\s*=\s*["']([^"']+)["']/g

/** GitHub 风格标题锚点：小写、去掉标点、空白转连字符（保留 Unicode 字母/数字/下划线/连字符）。 */
function slugifyHeading(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\p{Pc}\p{Pd}\s]/gu, '')
    .replace(/\s/g, '-')
}

/**
 * 去掉 HTML 标签，循环到不再变化为止。
 * 单次 `replace(/<[^>]+>/g, '')` 会被 `<scr<script>ipt>` 这类嵌套重新拼出标签
 * （CodeQL js/incomplete-multi-character-sanitization）；循环剥离是线性时间的完全清理。
 */
function stripHtmlTags(text) {
  let result = text
  for (;;) {
    const next = result.replace(/<[^>]+>/g, '')
    if (next === result) return next
    result = next
  }
}

/** 标题原文 → 纯文本（去链接/图片/HTML 标签/inline code/强调标记）。 */
function headingPlainText(raw) {
  let text = raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
  text = stripHtmlTags(text)
  return text
    .replace(/(`+)([\s\S]*?)\1/g, '$2')
    .replace(/[*~]{1,3}([^*~]+)[*~]{1,3}/g, '$1')
    .trim()
}

/** inline code span 里可能出现 `[x](y)` 这样的示例，替换掉避免误报。 */
function stripInlineCode(line) {
  return line.replace(/(`+)([\s\S]*?)\1/g, 'inline-code')
}

function walkMarkdown(dir, out) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) walkMarkdown(abs, out)
    else if (entry.isFile() && MARKDOWN_RE.test(entry.name)) out.push(abs)
  }
}

/** 收集要检查的 Markdown：根目录 *.md（含 README）+ docs\/**\/*.md。 */
function collectMarkdown(root) {
  const files = new Set()
  let rootEntries
  try {
    rootEntries = readdirSync(root, { withFileTypes: true })
  } catch {
    rootEntries = []
  }
  for (const entry of rootEntries) {
    if (entry.isFile() && MARKDOWN_RE.test(entry.name)) files.add(join(root, entry.name))
  }
  // User-facing Markdown outside docs/ is part of the documentation too:
  // skills/*/SKILL.md, v2/README.md + v2/showcase/README.md, examples/*, market/*.
  for (const dirName of ['docs', 'examples', 'market', 'skills', 'v2', 'assets', '.github']) {
    const dir = join(root, dirName)
    if (!existsSync(dir)) continue
    const nested = []
    walkMarkdown(dir, nested)
    for (const file of nested) files.add(file)
  }
  return [...files].sort()
}

/**
 * 解析一个 Markdown 文件：返回标题锚点集合、引用式链接定义、正文中的链接。
 * 代码围栏内的行完全不参与解析。
 */
function parseMarkdown(absFile) {
  const content = readFileSync(absFile, 'utf8').replaceAll('\r\n', '\n')
  const lines = content.split('\n')
  const anchors = new Set()
  const references = new Map()
  const links = []
  const normalizedRef = (text) => text.trim().toLowerCase().replace(/\s+/g, ' ')

  let fence = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const fenceMatch = line.match(FENCE_RE)
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      continue
    }
    for (const match of line.matchAll(EXPLICIT_ID_RE)) anchors.add(match[1])
    const heading = line.match(HEADING_RE)
    if (heading) {
      const text = headingPlainText(heading[2].replace(/\s#+\s*$/, ''))
      const base = slugifyHeading(text)
      if (base) {
        let slug = base
        let suffix = 0
        while (anchors.has(slug)) {
          suffix += 1
          slug = `${base}-${suffix}`
        }
        anchors.add(slug)
      }
    }
    const reference = line.match(REF_DEF_RE)
    if (reference) references.set(normalizedRef(reference[1]), (reference[2] ?? reference[3] ?? '').trim())
  }

  // 第二遍：抽链接（围栏内行跳过）。
  fence = null
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index]
    const fenceMatch = rawLine.match(FENCE_RE)
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      continue
    }

    const line = stripInlineCode(rawLine)
    for (const match of line.matchAll(INLINE_LINK_RE)) {
      links.push({ line: index + 1, href: match[3].replace(/^<|>$/g, '').trim() })
    }
    for (const match of line.matchAll(FULL_REF_LINK_RE)) {
      const key = normalizedRef(match[2] || match[1])
      if (references.has(key)) links.push({ line: index + 1, href: references.get(key) })
    }
    for (const match of line.matchAll(SHORTCUT_REF_RE)) {
      const key = normalizedRef(match[1])
      if (references.has(key)) links.push({ line: index + 1, href: references.get(key) })
    }
    for (const match of line.matchAll(HREF_ATTR_RE)) {
      links.push({ line: index + 1, href: match[1].trim() })
    }
  }

  return { anchors, links }
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function getAnchors(absFile, cache) {
  if (!cache.has(absFile)) {
    try {
      cache.set(absFile, parseMarkdown(absFile).anchors)
    } catch {
      cache.set(absFile, new Set())
    }
  }
  return cache.get(absFile)
}

/**
 * 检查一个链接目标。返回 null 表示通过，否则返回失败原因。
 * @param {string} target
 * @param {string} root 仓库根目录（用于 `/path` 形式的根相对链接）
 * @param {Map<string, Set<string>>} anchorCache
 * @param {string} currentFile
 */
function checkLink(target, root, anchorCache, currentFile) {
  let href = target.trim()
  if (href === '') return 'empty link target'
  if (href.startsWith('#')) {
    const fragment = safeDecode(href.slice(1)).trim()
    if (!fragment) return null
    const anchors = getAnchors(currentFile, anchorCache)
    return anchors.has(fragment) ? null : `missing heading anchor "#${fragment}"`
  }
  if (SKIP_HREF_RE.test(href)) return null

  const hashIndex = href.indexOf('#')
  const fragment = hashIndex >= 0 ? safeDecode(href.slice(hashIndex + 1)).trim() : ''
  let pathPart = (hashIndex >= 0 ? href.slice(0, hashIndex) : href).split('?')[0].trim()
  if (!pathPart) return fragment ? checkLink(`#${fragment}`, root, anchorCache, currentFile) : null
  pathPart = safeDecode(pathPart)

  const absTarget = pathPart.startsWith('/')
    ? resolve(root, pathPart.replace(/^\/+/, ''))
    : resolve(dirname(currentFile), pathPart)

  if (!existsSync(absTarget)) return `target not found: ${pathPart}`

  if (fragment && MARKDOWN_RE.test(absTarget) && statSync(absTarget).isFile()) {
    const anchors = getAnchors(absTarget, anchorCache)
    if (!anchors.has(fragment)) return `missing heading anchor "#${fragment}" in ${pathPart}`
  }
  return null
}

function relativeName(root, abs) {
  if (!abs.startsWith(root + sep)) return abs.replaceAll(sep, '/')
  return abs.slice(root.length + 1).replaceAll(sep, '/')
}

function parseArgs(argv) {
  const args = { root: SCRIPT_ROOT }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root' && argv[index + 1]) {
      args.root = resolve(argv[index + 1])
      index += 1
    } else if (arg.startsWith('--root=')) {
      args.root = resolve(arg.slice('--root='.length))
    } else if (arg === '--help' || arg === '-h') {
      return { ...args, help: true }
    }
  }
  return args
}

/**
 * 检查一个仓库根目录的 Markdown 本地链接。
 * @param {string} [root]
 * @returns {{scanned:number, linksChecked:number, failures:Array<{file:string,line:number,href:string,reason:string}>}}
 */
export function checkDocs(root = SCRIPT_ROOT) {
  const files = collectMarkdown(root)
  const failures = []
  const anchorsByFile = new Map()
  const seenOccurrences = new Set()
  let linksChecked = 0

  for (const file of files) {
    let parsed
    try {
      parsed = parseMarkdown(file)
    } catch (error) {
      failures.push({ file: relativeName(root, file), line: 0, href: '', reason: `cannot read file: ${error.message}` })
      continue
    }
    anchorsByFile.set(file, parsed.anchors)
    for (const link of parsed.links) {
      const occurrence = `${file}\u0000${link.line}\u0000${link.href}`
      if (seenOccurrences.has(occurrence)) continue
      seenOccurrences.add(occurrence)
      linksChecked += 1
      const reason = checkLink(link.href, root, anchorsByFile, file)
      if (reason) failures.push({ file: relativeName(root, file), line: link.line, href: link.href, reason })
    }
  }

  return { scanned: files.length, linksChecked, failures }
}

/** 打印结果（CI 日志用），不含库调用方不需要的细节。 */
export function printDocsResult(result, log = console) {
  for (const failure of result.failures) {
    log.error(`  ✗ ${failure.file}:${failure.line} → ${failure.href}  (${failure.reason})`)
  }
  const summary = `${result.scanned} markdown file(s), ${result.linksChecked} local link(s) checked`
  if (result.failures.length === 0) log.log(`[docs-check] PASS: ${summary}`)
  else log.error(`[docs-check] FAIL: ${result.failures.length} broken link(s); ${summary}`)
}

export function runCli(argv = process.argv.slice(2), defaultRoot = SCRIPT_ROOT) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log('Usage: node scripts/check-docs.mjs [--root <dir>]')
    return 0
  }
  const result = checkDocs(args.root ?? defaultRoot)
  printDocsResult(result)
  return result.failures.length === 0 ? 0 : 1
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) process.exitCode = runCli()
