/**
 * dsh-motion v4 打包冒烟：检查插件结构契约与旧脚手架清理状态。
 *
 * 只用 Node 内置模块，不启动 Chrome、不依赖网络。
 * 用法：node scripts/smoke.mjs
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []

function fail(message) {
  problems.push(message)
}

function requireFile(rel) {
  if (!existsSync(join(root, rel))) fail(`缺少文件：${rel}`)
  return join(root, rel)
}

function requireAbsent(rel) {
  if (existsSync(join(root, rel))) fail(`旧脚手架仍在：${rel}`)
}

// ── 1. package.json 契约 ────────────────────────────────────────────────
const pkgPath = requireFile('package.json')
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))

if (pkg.type !== 'module') fail('package.json: type 必须是 module')
if (pkg.main !== 'lib/index.js') fail('package.json: main 必须是 lib/index.js')
if (!pkg.dsh?.bundle?.patch) fail('package.json: 缺少 dsh.bundle.patch（DSH 插件入口）')

const files = Array.isArray(pkg.files) ? pkg.files : []
for (const entry of ['lib', 'skills', 'docs', 'README.md', 'LICENSE', 'NOTICE.md', 'ARCHITECTURE.md']) {
  if (!files.includes(entry)) fail(`package.json: files 缺少 ${entry}`)
}
for (const entry of ['templates', 'python', 'library', 'routes', 'blocks']) {
  if (files.includes(entry)) fail(`package.json: files 不应包含旧目录 ${entry}`)
}
if (!files.includes('cordis.patch.yml')) fail('package.json: files 缺少 cordis.patch.yml（bundle patch 需要）')

const scripts = pkg.scripts ?? {}
const expectedScripts = {
  test: 'node test/run-all.mjs',
  'test:plugin': 'node test/run-all.mjs',
  smoke: 'node scripts/smoke.mjs',
  v2: 'node v2/bin/video.mjs',
}
for (const [name, command] of Object.entries(expectedScripts)) {
  if (scripts[name] !== command) fail(`package.json: scripts.${name} 应为 "${command}"`)
}
if (typeof scripts.check !== 'string' || !scripts.check.includes('node --check lib/index.js')) {
  fail('package.json: scripts.check 必须 node --check lib/index.js')
}
if (typeof scripts.check !== 'string' || !scripts.check.includes('lib/html')) {
  fail('package.json: scripts.check 必须覆盖 lib/html/*.js')
}
for (const banned of ['compose', 'scaffold', 'route', 'library', 'plan']) {
  if (Object.keys(scripts).some((name) => name === banned || name.startsWith(`${banned}:`))) {
    fail(`package.json: scripts 不应再有旧命令 ${banned}`)
  }
}

// ── 2. 插件核心文件 ─────────────────────────────────────────────────────
const htmlDir = requireFile('lib/html')
if (existsSync(htmlDir)) {
  const htmlModules = readdirSync(htmlDir).filter((name) => name.endsWith('.js'))
  if (htmlModules.length === 0) fail('lib/html 下没有 .js 模块')
  for (const module of ['doctor.js', 'library.js', 'project.js', 'render.js', 'audit.js', 'review.js']) {
    if (!htmlModules.includes(module)) fail(`缺少 lib/html/${module}`)
  }
}

const libIndexPath = requireFile('lib/index.js')
const libIndex = readFileSync(libIndexPath, 'utf8')
for (const tool of [
  'motion_doctor',
  'motion_library',
  'motion_narrate',
  'motion_audio_mix',
  'motion_brief_questions',
  'motion_brief_approve',
  'motion_approvals',
  'motion_html_frames',
  'motion_html_render',
  'motion_review',
  'motion_probe',
]) {
  if (!libIndex.includes(tool)) fail(`lib/index.js 未注册工具：${tool}`)
}
// formula_check 在 PLAN 里是可选项；保留则提示，不作为打包失败条件。
if (!libIndex.includes('formula_check')) {
  console.log('smoke: note - formula_check 未注册（PLAN 中为可选工具）')
}
for (const retired of ['motion_frames', 'motion_render', 'motion_setup']) {
  const registered = new RegExp(`name:\\s*['"]${retired}['"]`).test(libIndex)
  if (registered) fail(`lib/index.js 不应再注册旧工具：${retired}`)
}

// 插件入口不得依赖已删除的旧 scaffold 路径
for (const legacy of ['templates/', 'python/', '../library/', 'routes/', 'blocks/']) {
  if (libIndex.includes(legacy)) fail(`lib/index.js 仍引用已删除路径：${legacy}`)
}

// ── 3. 技能、示例、测试、文档 ───────────────────────────────────────────
requireFile('skills/motion-director/SKILL.md')
requireFile('skills/motion-review/SKILL.md')
requireFile('test/run-all.mjs')
for (const doc of ['README.md', 'ARCHITECTURE.md', 'NOTICE.md', 'LICENSE', 'docs/plugin/PLAN.md', 'docs/plugin/SCHEMA.md']) {
  requireFile(doc)
}

// test/fixtures/acceptance/sky-blue 必须是一个满足契约的真实项目
const briefPath = requireFile('test/fixtures/acceptance/sky-blue/brief.json')
if (existsSync(briefPath)) {
  try {
    const brief = JSON.parse(readFileSync(briefPath, 'utf8'))
    if (brief.schema !== 1 || !brief.id) fail('test/fixtures/acceptance/sky-blue/brief.json 缺少 schema/id')
  } catch (error) {
    fail(`test/fixtures/acceptance/sky-blue/brief.json 不是合法 JSON：${error.message}`)
  }
}
const scenesPath = requireFile('test/fixtures/acceptance/sky-blue/scenes.json')
if (existsSync(scenesPath)) {
  try {
    const scenes = JSON.parse(readFileSync(scenesPath, 'utf8'))
    if (!Array.isArray(scenes) || scenes.length === 0) {
      fail('test/fixtures/acceptance/sky-blue/scenes.json 必须是非空数组')
    } else {
      for (const scene of scenes) {
        if (!scene?.source || !existsSync(join(root, 'test/fixtures/acceptance/sky-blue', scene.source))) {
          fail(`test/fixtures/acceptance/sky-blue: scene source 不存在：${scene?.source}`)
          continue
        }
        const html = readFileSync(join(root, 'test/fixtures/acceptance/sky-blue', scene.source), 'utf8')
        for (const contract of ['window.__ready', 'window.render']) {
          if (!html.includes(contract)) {
            fail(`test/fixtures/acceptance/sky-blue/${scene.source} 缺少 ${contract}`)
          }
        }
      }
    }
  } catch (error) {
    fail(`test/fixtures/acceptance/sky-blue/scenes.json 不是合法 JSON：${error.message}`)
  }
}
requireFile('test/fixtures/acceptance/sky-blue/plan.json')

// ── 4. v2 Lemo 索引（只保留索引，不存 demo） ────────────────────────────
const lemoIndexPath = requireFile('v2/library/lemo/index.json')
if (existsSync(lemoIndexPath)) {
  try {
    const index = JSON.parse(readFileSync(lemoIndexPath, 'utf8'))
    const items = index.items ?? index.styles ?? (Array.isArray(index) ? index : [])
    if (!Array.isArray(items) || items.length === 0) fail('v2/library/lemo/index.json 没有条目')
  } catch (error) {
    fail(`v2/library/lemo/index.json 不是合法 JSON：${error.message}`)
  }
}
const lemoRoot = join(root, 'v2/library/lemo')
if (existsSync(lemoRoot)) {
  const cachedDemos = readdirSync(lemoRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(join(lemoRoot, entry.name, 'demo')))
  if (cachedDemos.length) {
    fail(`Lemo demo 不应入库：v2/library/lemo/${cachedDemos[0].name}/demo`)
  }
}
requireFile('v2/bin/video.mjs')
requireFile('v2/src/render/html.mjs')
requireFile('v2/src/render/browser.mjs')
requireFile('v2/src/render/assemble.mjs')
requireFile('v2/src/render/probe.mjs')

// ── 5. 旧脚手架目录必须不存在 ──────────────────────────────────────────
requireAbsent('routes')
requireAbsent('templates')
requireAbsent('templates/html')
requireAbsent('python')
requireAbsent('python/motionkit')
requireAbsent('library')
requireAbsent('blocks')

// ── 结果 ────────────────────────────────────────────────────────────────
if (problems.length) {
  console.error(`smoke: ${problems.length} 项失败`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log('smoke: plugin v4 结构契约通过')
console.log(`  - package: ${pkg.name}@${pkg.version} (${pkg.main})`)
console.log(`  - files: ${files.length} 项，含 lib/skills/v2/docs（acceptance fixtures 仅测试，不入包）`)
console.log(`  - lib/html: ${readdirSync(htmlDir).filter((n) => n.endsWith('.js')).length} 个模块`)
console.log('  - old scaffolds absent: routes, templates, python, library, blocks')
console.log('  - v2 Lemo index present, no demo cached')
console.log('smoke passed')
