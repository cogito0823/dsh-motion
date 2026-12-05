#!/usr/bin/env node
/**
 * dsh-motion v4 · 测试总入口（package.json → test / test:plugin）。
 *
 * 先检查 P1（lib/html）与 P3（acceptance fixtures）是否已交付，缺文件直接 FAIL 并列出清单；
 * 随后运行 test/plugin-html.test.mjs 与 test/render-hardening.test.mjs（node:test）。
 *
 * 约定：
 *   - 缺 lib/html 时明确 exit 1 —— P1 未交付时 QA 不能绿；
 *   - Chrome/ffmpeg 不可用时 plugin-html.test.mjs 内部 skip 渲染断言并打印原因，静态契约仍必须通过；
 *   - 本脚本不依赖网络。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const REQUIRED = [
  ['lib/html/project.js', 'P1 · 项目解析/校验'],
  ['lib/html/render.js', 'P1 · 帧/MP4 渲染'],
  ['lib/html/audit.js', 'P1 · scene 静态审计'],
  ['lib/html/review.js', 'P1 · probe/REVIEW'],
  ['lib/index.js', 'P1 · 插件工具注册'],
  ['test/fixtures/acceptance/sky-blue/brief.json', 'P3 · sky-blue brief'],
  ['test/fixtures/acceptance/sky-blue/plan.json', 'P3 · sky-blue plan'],
  ['test/fixtures/acceptance/sky-blue/scenes.json', 'P3 · sky-blue scenes'],
  ['test/fixtures/acceptance/sky-blue/storyboard.json', 'P3 · sky-blue storyboard'],
  ['test/fixtures/acceptance/matrix/brief.json', 'P3 · matrix brief'],
  ['test/fixtures/acceptance/matrix/plan.json', 'P3 · matrix plan'],
  ['test/fixtures/acceptance/matrix/scenes.json', 'P3 · matrix scenes'],
  ['test/plugin-html.test.mjs', 'P3 · 验收测试'],
  ['test/render-hardening.test.mjs', 'P3 · 渲染/审计硬化回归'],
  ['test/audio.test.mjs', 'P4 · 音频阶段验收'],
  ['test/music.test.mjs', 'P4 · 自动配乐验收'],
]

const missing = []
for (const [rel, label] of REQUIRED) {
  const abs = join(ROOT, rel)
  if (!existsSync(abs)) {
    missing.push({ rel, label, reason: '不存在' })
    continue
  }
  if (statSync(abs).isFile() && statSync(abs).size === 0) {
    missing.push({ rel, label, reason: '空文件' })
  }
}

if (missing.length > 0) {
  console.error('[test/run-all] FAIL：以下必需交付物缺失，无法运行 P3 验收：')
  for (const item of missing) {
    console.error(`  - ${item.rel}  （${item.label}：${item.reason}）`)
  }
  console.error('')
  if (missing.some((item) => item.rel.startsWith('lib/html/'))) {
    console.error('原因：P1 lib/html 由 plugin-core 交付；缺失时 html 渲染/审计/review 测试无法真实运行，不做假通过。')
  }
  process.exit(1)
}

/* scenes.json 引用的 scene 页面必须存在 */
const scenePages = []
const brokenScenes = []
for (const slug of ['sky-blue', 'matrix']) {
  const scenesFile = join(ROOT, 'test', 'fixtures', 'acceptance', slug, 'scenes.json')
  let scenes
  try {
    scenes = JSON.parse(readFileSync(scenesFile, 'utf8'))
  } catch (error) {
    brokenScenes.push(`test/fixtures/acceptance/${slug}/scenes.json 不是合法 JSON：${error.message}`)
    continue
  }
  if (!Array.isArray(scenes) || scenes.length === 0) {
    brokenScenes.push(`test/fixtures/acceptance/${slug}/scenes.json 必须是非空数组`)
    continue
  }
  for (const scene of scenes) {
    if (typeof scene?.source !== 'string' || scene.source.length === 0) {
      brokenScenes.push(`test/fixtures/acceptance/${slug}/scenes.json 有 scene 缺少 source`)
      continue
    }
    const abs = resolve(ROOT, 'test', 'fixtures', 'acceptance', slug, scene.source)
    if (!existsSync(abs)) {
      brokenScenes.push(`test/fixtures/acceptance/${slug}/${scene.source} 不存在`)
      continue
    }
    scenePages.push(abs)
  }
}

if (brokenScenes.length > 0) {
  console.error('[test/run-all] FAIL：acceptance fixtures 的 scene 引用不完整：')
  for (const item of brokenScenes) console.error(`  - ${item}`)
  process.exit(1)
}

const chromeHint = process.env.MOTION_CHROME
  || process.env.CHROME_PATH
  || (existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : '未知（测试内用 isChromeAvailable() 判断）')
console.log(`[test/run-all] 交付物检查通过：lib/html 9 个模块、acceptance fixtures 2 支片、${scenePages.length} 个 scene 页面。`)
console.log(`[test/run-all] Chrome：${chromeHint}`)
console.log('[test/run-all] 运行 test/plugin-html.test.mjs + test/render-hardening.test.mjs + test/audio.test.mjs + test/music.test.mjs …')

const result = spawnSync(process.execPath, [
  '--test',
  'test/plugin-html.test.mjs',
  'test/render-hardening.test.mjs',
  'test/audio.test.mjs',
  'test/music.test.mjs',
], {
  cwd: ROOT,
  stdio: 'inherit',
  env: process.env,
  timeout: 15 * 60 * 1000,
})

if (result.error) {
  console.error(`[test/run-all] FAIL：启动 node --test 失败：${result.error.message}`)
  process.exit(1)
}
if (result.signal) {
  console.error(`[test/run-all] FAIL：测试进程被信号中断（${result.signal}）`)
  process.exit(1)
}
if (result.status !== 0) {
  console.error(`[test/run-all] FAIL：测试退出码 ${result.status}`)
  process.exit(result.status ?? 1)
}
console.log('[test/run-all] PASS：plugin-html + render-hardening + audio + music 全部通过（Chrome/ffmpeg/numpy 不可用时对应断言会明确 skip）')
