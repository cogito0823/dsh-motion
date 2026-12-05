/**
 * dsh-motion v4 · plugin HTML acceptance tests.
 *
 * 验收对象（docs/plugin/PLAN.md · P3）：
 *   test/fixtures/acceptance/sky-blue/   15s / 30fps / 16:9 / 3 幕 —— 「为什么天空是蓝的」
 *   test/fixtures/acceptance/matrix/     10s / 30fps / 16:9 / 3 幕 —— 「矩阵乘法的几何意义」
 *
 * 断言分三层：
 *   1. 静态：brief/plan/scenes/storyboard 契约 + scene HTML 契约 + 非 Lemo demo；
 *   2. lib/html：project 校验 / audit 静态审计 / 非法项目报错码；
 *   3. 渲染（Chrome 可用时）：renderFrames 抽帧 + renderProject 12 帧短样本 + probe CFR
 *      + reviewProject 写 review.json。
 *
 * 纯 Node（PNG 用 node:zlib 自行解 filter），不依赖网络；Chrome/ffmpeg 不可用时 skip 并写明原因，
 * 绝不伪造 pass。
 */
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

import { projectSummary, readProject, validateProject } from '../lib/html/project.js'
import { auditProject, auditScene } from '../lib/html/audit.js'
import { isChromeAvailable, renderFrames, renderProject } from '../lib/html/render.js'
import { reviewProject } from '../lib/html/review.js'
import { MotionError } from '../lib/html/errors.js'
import { briefFromAnswers, buildBriefQuestions, initApprovals, readApprovals, requireApproval, setStage } from '../lib/html/brief-gate.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXAMPLES = join(ROOT, 'test', 'fixtures', 'acceptance')

/* ------------------------------------------------------------------ *
 * helpers
 * ------------------------------------------------------------------ */

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function loadExample(slug) {
  const dir = join(EXAMPLES, slug)
  return {
    slug,
    dir,
    brief: readJson(join(dir, 'brief.json')),
    plan: readJson(join(dir, 'plan.json')),
    scenes: readJson(join(dir, 'scenes.json')),
    storyboard: readJson(join(dir, 'storyboard.json')),
  }
}

function assertClose(actual, expected, tolerance, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: 期望 ${expected} ±${tolerance}，实际 ${actual}`,
  )
}

function motionErrorCode(fn) {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof MotionError, `期望 MotionError，实际 ${error?.name}: ${error?.message}`)
    return { code: error.code, issues: error.issues ?? [] }
  }
  assert.fail('期望抛出 MotionError，但没有抛错')
}

function fileUnder(dir, relPath) {
  const abs = resolve(dir, relPath)
  return abs === dir || abs.startsWith(dir + sep)
}

/** 读 PNG，按 8-bit RGB/RGBA 非隔行解 filter，抽样返回亮度统计。只用 node:zlib。 */
function pngLumaStats(file) {
  const buf = readFileSync(file)
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} 不是 PNG`)
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const bitDepth = buf[24]
  const colorType = buf[25]
  const interlace = buf[28]
  assert.equal(bitDepth, 8, `${file} 位深不是 8`)
  assert.ok(colorType === 2 || colorType === 6, `${file} 颜色类型 ${colorType} 不受支持`)
  assert.equal(interlace, 0, `${file} 不是逐行扫描 PNG`)
  const bpp = colorType === 6 ? 4 : 3

  const idat = []
  let pos = 8
  while (pos + 12 <= buf.length) {
    const length = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + length)
    if (type === 'IDAT') idat.push(data)
    pos += 12 + length
    if (type === 'IEND') break
  }
  assert.ok(idat.length > 0, `${file} 没有 IDAT`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  assert.equal(raw.length, height * (stride + 1), `${file} IDAT 长度不符`)

  const pixels = Buffer.alloc(height * stride)
  let offset = 0
  for (let y = 0; y < height; y += 1) {
    const filter = raw[offset]
    offset += 1
    const row = raw.subarray(offset, offset + stride)
    offset += stride
    const cur = pixels.subarray(y * stride, (y + 1) * stride)
    const prev = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? cur[x - bpp] : 0
      const b = prev ? prev[x] : 0
      const c = x >= bpp && prev ? prev[x - bpp] : 0
      let value = row[x]
      switch (filter) {
        case 0: break
        case 1: value = (value + a) & 0xff; break
        case 2: value = (value + b) & 0xff; break
        case 3: value = (value + ((a + b) >> 1)) & 0xff; break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          const predictor = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c)
          value = (value + predictor) & 0xff
          break
        }
        default: assert.fail(`${file} 未知 PNG filter ${filter}`)
      }
      cur[x] = value
    }
  }

  let min = 255
  let max = 0
  let sum = 0
  let count = 0
  const step = 8
  for (let y = 0; y < height; y += step) {
    const row = y * stride
    for (let x = 0; x < width; x += step) {
      const i = row + x * bpp
      const luma = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
      if (luma < min) min = luma
      if (luma > max) max = luma
      sum += luma
      count += 1
    }
  }
  return { width, height, min, max, avg: sum / count, range: max - min }
}

async function copyExample(slug, dest) {
  await cp(join(EXAMPLES, slug), dest, { recursive: true })
  return dest
}

/* ------------------------------------------------------------------ *
 * 1. test/fixtures/acceptance/sky-blue 元数据契约
 * ------------------------------------------------------------------ */

test('test/fixtures/acceptance/sky-blue: brief/plan/scenes/storyboard 契约', () => {
  const ex = loadExample('sky-blue')
  const { brief, plan, scenes, storyboard } = ex

  assert.equal(brief.schema, 1)
  assert.equal(brief.id, 'sky-blue')
  assert.match(brief.subject, /天空/)
  assert.equal(brief.contentType, 'science-explainer')
  assert.equal(brief.audience, 'high-school')
  assert.equal(brief.language, 'zh')
  assert.equal(brief.duration, 15, 'duration 必须是 15 秒')
  assert.equal(brief.fps, 30)
  assert.equal(brief.aspect, '16:9')
  assert.ok(Array.isArray(brief.mustInclude) && brief.mustInclude.includes('瑞利散射'))

  assert.equal(plan.schema, 1)
  assert.equal(plan.duration, brief.duration)
  assert.equal(plan.fps, brief.fps)
  assert.equal(plan.aspect, brief.aspect)
  assert.equal(plan.scenes.length, 3, '15s 片应为三幕')

  const seen = new Set()
  let cursor = 0
  let total = 0
  for (const scene of plan.scenes) {
    assert.equal(typeof scene.role, 'string')
    assert.ok(!seen.has(scene.id), `plan scene id 重复：${scene.id}`)
    seen.add(scene.id)
    assertClose(scene.start, cursor, 1e-9, `plan "${scene.id}" start 必须连续`)
    assert.ok(scene.duration > 0, `plan "${scene.id}" duration 必须 > 0`)
    cursor += scene.duration
    total += scene.duration
  }
  assertClose(total, plan.duration, 1e-9, 'plan.sum(duration) 必须等于 duration')

  assert.ok(Array.isArray(scenes), 'scenes.json 必须是数组')
  assert.equal(scenes.length, plan.scenes.length)
  for (let i = 0; i < scenes.length; i += 1) {
    const entry = scenes[i]
    const planned = plan.scenes[i]
    assert.equal(entry.id, planned.id)
    assert.equal(entry.role, planned.role)
    assertClose(entry.start, planned.start, 1e-9, `scenes "${entry.id}" start 与 plan 一致`)
    assertClose(entry.duration, planned.duration, 1e-9, `scenes "${entry.id}" duration 与 plan 一致`)
    assert.equal(typeof entry.source, 'string')
    assert.ok(!isAbsolute(entry.source), `source 必须是相对路径：${entry.source}`)
    assert.match(entry.source, /\.html$/)
    assert.ok(fileUnder(ex.dir, entry.source), `source 越出项目目录：${entry.source}`)
    assert.ok(existsSync(resolve(ex.dir, entry.source)), `scene 页面不存在：${entry.source}`)
  }

  assert.equal(storyboard.schema, 1)
  assert.equal(storyboard.id, 'sky-blue')
  assert.equal(storyboard.scenes.length, 3)
  assert.deepEqual(storyboard.scenes.map((s) => s.id), plan.scenes.map((s) => s.id))
})

/* ------------------------------------------------------------------ *
 * 2. test/fixtures/acceptance/matrix 元数据契约（第二条片，证明不是单一硬编码样例）
 * ------------------------------------------------------------------ */

test('test/fixtures/acceptance/matrix: brief/plan/scenes 契约（10s 第二条片）', () => {
  const ex = loadExample('matrix')
  const { brief, plan, scenes } = ex

  assert.equal(brief.schema, 1)
  assert.equal(brief.id, 'matrix')
  assert.match(brief.subject, /矩阵/)
  assert.equal(brief.duration, 10)
  assert.equal(brief.fps, 30)
  assert.equal(brief.aspect, '16:9')
  assert.ok(Array.isArray(brief.mustInclude) && brief.mustInclude.includes('线性变换'))

  assert.equal(plan.schema, 1)
  assert.equal(plan.duration, 10)
  assert.equal(plan.scenes.length, 3)

  let cursor = 0
  for (const scene of plan.scenes) {
    assert.equal(typeof scene.role, 'string')
    assertClose(scene.start, cursor, 1e-9, `plan "${scene.id}" start 连续`)
    cursor += scene.duration
  }
  assertClose(cursor, 10, 1e-9, 'matrix 总时长')

  assert.equal(scenes.length, 3)
  for (const entry of scenes) {
    assert.ok(!isAbsolute(entry.source))
    assert.ok(fileUnder(ex.dir, entry.source))
    assert.ok(existsSync(resolve(ex.dir, entry.source)), `scene 页面不存在：${entry.source}`)
  }
  assert.notDeepEqual(
    scenes.map((s) => s.source),
    loadExample('sky-blue').scenes.map((s) => s.source),
    'matrix 不能复用 sky-blue 的 scene 文件',
  )
})

/* ------------------------------------------------------------------ *
 * 3. scene HTML 契约 + 确定性 + 非 Lemo demo
 * ------------------------------------------------------------------ */

test('scene HTML 契约：1920×1080 / __ready / render(t) / 无随机/时钟/网络', () => {
  const forbidden = [
    [/\bDate\.now\s*\(/, '禁止 Date.now'],
    [/\bMath\.random\s*\(/, '禁止 Math.random'],
    [/\bperformance\.now\s*\(/, '禁止 performance.now'],
    [/\bfetch\s*\(/, '禁止网络 fetch()'],
    [/\bXMLHttpRequest\b/, '禁止 XMLHttpRequest'],
    [/\bWebSocket\b/, '禁止 WebSocket'],
    [/\bsendBeacon\b/, '禁止 sendBeacon'],
    [/\bwindow\.DUR\b/, '禁止引用 Lemo 固定 demo 的 window.DUR'],
    [/https?:\/\//, '禁止外部 URL（字体/图片/脚本必须本地化）'],
    [/@import\s+url/i, '禁止 CSS @import 外部资源'],
    [/<script[^>]+\bsrc\s*=/i, '禁止外部 <script src>'],
    [/<link[^>]+\bhref\s*=/i, '禁止外部 <link href>'],
    [/url\(\s*['"]?https?:/i, '禁止 CSS url() 外部资源'],
  ]

  const expectations = {
    'sky-blue': { duration: 15, marker: /天空|蓝/, scenes: 3 },
    matrix: { duration: 10, marker: /矩阵|线性变换/, scenes: 3 },
  }

  for (const [slug, expect] of Object.entries(expectations)) {
    const ex = loadExample(slug)
    assert.equal(ex.plan.scenes.length, expect.scenes)
    for (const entry of ex.scenes) {
      const file = resolve(ex.dir, entry.source)
      const html = readFileSync(file, 'utf8')
      const label = `${slug}/${entry.id}`

      assert.match(html, /content="width=1920,\s*height=1080"/, `${label}: 必须声明 1920×1080 视口`)
      assert.match(html, /1920px/, `${label}: 舞台宽度必须 1920px`)
      assert.match(html, /1080px/, `${label}: 舞台高度必须 1080px`)
      assert.match(html, /window\.__ready\s*=\s*true/, `${label}: 必须设置 window.__ready = true`)
      assert.match(html, /window\.render\s*=\s*render/, `${label}: 必须暴露 window.render(t)`)
      assert.match(html, /render\(0\)/, `${label}: 初始化时必须先渲染首帧 render(0)`)
      assert.ok(html.length > 2000, `${label}: scene 代码太短，像占位符（${html.length} chars）`)
      assert.match(html, expect.marker, `${label}: 缺少 ${slug} 主题内容`)

      for (const [pattern, reason] of forbidden) {
        assert.ok(!pattern.test(html), `${label}: ${reason}（命中 ${pattern}）`)
      }
    }
  }
})

test('acceptance fixtures 不是 Lemo demo：独立代码、无 window.DUR、无 demo 路径', () => {
  const lemoIndexPath = join(ROOT, 'v2', 'library', 'lemo', 'index.json')
  const lemoIndex = existsSync(lemoIndexPath) ? readJson(lemoIndexPath) : null

  for (const slug of ['sky-blue', 'matrix']) {
    const ex = loadExample(slug)

    // scene 源码来自自己的 scenes/ 目录，不是 library/lemo/<slug>/demo
    for (const entry of ex.scenes) {
      assert.match(entry.source, /^scenes\//, `${slug}: scene source 必须在 scenes/ 下`)
      assert.ok(!/lemo/i.test(entry.source), `${slug}: source 不能指向 Lemo demo`)
      const html = readFileSync(resolve(ex.dir, entry.source), 'utf8')
      assert.ok(!/window\.DUR/.test(html), `${slug}/${entry.id}: 不能引用 window.DUR 固定 demo`)
      assert.ok(!/lemo\//i.test(html), `${slug}/${entry.id}: 不能引用 Lemo demo 路径`)
    }

    // scene 代码必须互不相同（不是同一模板复制）
    const sources = ex.scenes.map((entry) => readFileSync(resolve(ex.dir, entry.source), 'utf8'))
    assert.equal(new Set(sources).size, sources.length, `${slug}: scene 代码必须各自独立`)

    // 如果 Lemo 索引在：brief 的 styleRefs 可以引用风格卡，但不能命中任何 demo 条目
    if (lemoIndex && Array.isArray(lemoIndex.items)) {
      const demoEntries = new Set(lemoIndex.items.map((item) => item.demoEntry).filter(Boolean))
      for (const ref of ex.brief.styleRefs ?? []) {
        const item = lemoIndex.items.find((candidate) => candidate.id === ref)
        assert.ok(item, `${slug}: styleRefs 里的 ${ref} 不在 Lemo 风格索引中`)
        assert.ok(item.demoEntry && demoEntries.has(item.demoEntry), `${slug}: ${ref} 风格条目缺少 demoEntry 元数据`)
      }
      for (const entry of ex.scenes) {
        assert.ok(!demoEntries.has(entry.source), `${slug}: scene source 不能是 Lemo demoEntry`)
      }
    }
  }
})

/* ------------------------------------------------------------------ *
 * 4. lib/html/project：真实解析 + 校验 + 错误码
 * ------------------------------------------------------------------ */

test('lib/html/project: readProject/validateProject 校验两个 acceptance fixtures', () => {
  const sky = validateProject(join(EXAMPLES, 'sky-blue'))
  assert.equal(sky.ok, true)
  assert.equal(sky.name, 'sky-blue')
  assert.equal(sky.fps, 30)
  assert.equal(sky.width, 1920)
  assert.equal(sky.height, 1080)
  assert.equal(sky.aspect, '16:9')
  assert.equal(sky.duration, 15)
  assert.equal(sky.totalFrames, 450)
  assert.equal(sky.planFrames, 450)
  assert.deepEqual(sky.scenes.map((s) => ({
    id: s.id, role: s.role, start: s.start, duration: s.duration, frames: s.frames,
  })), [
    { id: 'title', role: 'title', start: 0, duration: 4, frames: 120 },
    { id: 'scatter', role: 'point', start: 4, duration: 6, frames: 180 },
    { id: 'close', role: 'close', start: 10, duration: 5, frames: 150 },
  ])
  assert.deepEqual(sky.warnings, [])

  const matrix = validateProject(join(EXAMPLES, 'matrix'))
  assert.equal(matrix.ok, true)
  assert.equal(matrix.duration, 10)
  assert.equal(matrix.totalFrames, 300)
  assert.deepEqual(matrix.scenes.map((s) => s.frames), [90, 150, 60])

  const raw = readProject(join(EXAMPLES, 'sky-blue'))
  assert.equal(raw.dir, join(EXAMPLES, 'sky-blue'))
  assert.equal(raw.brief.id, 'sky-blue')
  assert.equal(raw.plan.scenes.length, 3)
  assert.equal(raw.scenes.length, 3)

  const summary = projectSummary(join(EXAMPLES, 'matrix'))
  assert.equal(summary.name, 'matrix')
  assert.equal(summary.totalFrames, 300)
})

test('lib/html/project: 非法项目报明确错误码（不静默）', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-motion-qa-invalid-'))
  try {
    // 缺 scene 页面 → scene.missing
    const missing = await copyExample('sky-blue', join(tmp, 'missing-scene'))
    await rm(join(missing, 'scenes', 'close', 'index.html'))
    const missingError = motionErrorCode(() => validateProject(missing))
    assert.equal(missingError.code, 'scene.missing')
    assert.ok(missingError.issues.length > 0, 'scene.missing 必须带 issues')

    // scenes.json 的 start 与 plan 差超过 1 帧 → plan.invalid
    const mismatch = await copyExample('sky-blue', join(tmp, 'bad-start'))
    const scenesFile = join(mismatch, 'scenes.json')
    const sceneList = JSON.parse(await readFile(scenesFile, 'utf8'))
    sceneList[1].start = 7
    await writeFile(scenesFile, `${JSON.stringify(sceneList, null, 2)}\n`)
    const startError = motionErrorCode(() => validateProject(mismatch))
    assert.equal(startError.code, 'plan.invalid')
    assert.ok(startError.issues.length > 0, 'plan.invalid 必须带 issues')
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

/* ------------------------------------------------------------------ *
 * 5. lib/html/audit：acceptance fixtures 静态审计 0 error
 * ------------------------------------------------------------------ */

test('lib/html/audit: acceptance fixtures 静态审计 0 error / 0 warning', () => {
  for (const slug of ['sky-blue', 'matrix']) {
    const report = auditProject(join(EXAMPLES, slug))
    const labels = report.scenes.map((scene) => `${scene.id}: ${scene.issues.map((i) => i.message).join(' | ')}`)
    assert.equal(report.errorCount, 0, `${slug} audit error：${labels.join('；')}`)
    assert.equal(report.warningCount, 0, `${slug} audit warning：${labels.join('；')}`)
    assert.equal(report.ok, true)
    assert.equal(report.scenes.length, 3)
  }
  const oneScene = auditScene(join(EXAMPLES, 'sky-blue', 'scenes', 'scatter', 'index.html'))
  assert.equal(oneScene.ok, true)
  assert.equal(oneScene.errorCount, 0)
})

/* ------------------------------------------------------------------ *
 * 6. 渲染层（需要 Chrome + ffmpeg；不可用则明确 skip）
 * ------------------------------------------------------------------ */

const chromeReady = (() => {
  try {
    return isChromeAvailable()
  } catch {
    return false
  }
})()

const skipReason = 'Chrome 不可用（未找到 Chrome/Chromium 或 MOTION_CHROME 无效），跳过真实渲染断言；静态契约测试仍然有效'

if (process.env.MOTION_REQUIRE_INTEGRATION === '1') {
  const ffmpegReady = (() => {
    try {
      return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
    } catch {
      return false
    }
  })()
  if (!chromeReady || !ffmpegReady) {
    throw new Error(
      `MOTION_REQUIRE_INTEGRATION=1 要求 Chrome 与 ffmpeg 可用（chrome=${chromeReady}, ffmpeg=${ffmpegReady}）：${chromeReady ? '' : skipReason}`,
    )
  }
}

test('lib/html/render · renderFrames: 抽 6 帧并验证 1920×1080 + 首帧非空', { skip: chromeReady ? false : skipReason }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-motion-qa-frames-'))
  try {
    const sky = await copyExample('sky-blue', join(tmp, 'sky-blue'))
    const skyFrames = await renderFrames(sky, {
      times: ['title:0', 'title:2.6', 'scatter:0', 'close:0'],
      out: join(tmp, 'frames-sky'),
    })
    assert.equal(skyFrames.ok, true)
    assert.equal(skyFrames.frames.length, 4)
    assert.equal(skyFrames.width, 1920)
    assert.equal(skyFrames.height, 1080)
    assert.equal(skyFrames.fps, 30)
    assert.deepEqual(skyFrames.captures.map((capture) => `${capture.scene}@${capture.t}`), [
      'title@0', 'title@2.6', 'scatter@0', 'close@0',
    ])
    assert.ok(skyFrames.issues.every((issue) => issue.severity !== 'error'), 'renderFrames 不应有 error 级 issue')

    for (const frame of skyFrames.frames) {
      assert.ok(existsSync(frame), `帧不存在：${frame}`)
      assert.ok(statSync(frame).size > 20000, `帧太小，可能是空图：${frame}`)
      const stats = pngLumaStats(frame)
      assert.equal(stats.width, 1920)
      assert.equal(stats.height, 1080)
      assert.ok(stats.range > 20, `帧没有对比度（空白）：${frame} range=${stats.range.toFixed(1)}`)
      assert.ok(stats.avg > 5, `帧几乎全黑：${frame} avg=${stats.avg.toFixed(1)}`)
    }
    // render(t) 真的在动：同一 scene 两个时间点的画面必须不同
    const first = readFileSync(skyFrames.frames[0])
    const later = readFileSync(skyFrames.frames[1])
    assert.ok(!first.equals(later), 'title 场景 t=0 与 t=2.6 画面相同，render(t) 可能没有生效')

    const matrix = await copyExample('matrix', join(tmp, 'matrix'))
    const matrixFrames = await renderFrames(matrix, {
      times: ['title:0', 'grid:4.2'],
      out: join(tmp, 'frames-matrix'),
    })
    assert.equal(matrixFrames.ok, true)
    assert.equal(matrixFrames.frames.length, 2)
    for (const frame of matrixFrames.frames) {
      const stats = pngLumaStats(frame)
      assert.equal(stats.width, 1920)
      assert.equal(stats.height, 1080)
      assert.ok(stats.range > 20, `matrix 帧没有对比度：${frame}`)
    }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test('lib/html/render · renderProject 12 帧短样本 + probe CFR + review.json', { skip: chromeReady ? false : skipReason }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-motion-qa-render-'))
  try {
    const project = await copyExample('sky-blue', join(tmp, 'sky-blue'))
    const mp4 = join(tmp, 'sky-blue-sample.mp4')

    const rendered = await renderProject(project, { out: mp4, frames: 12 })
    assert.equal(rendered.ok, true)
    assert.equal(rendered.frames, 12, '短样本应只渲染 12 帧')
    assert.equal(rendered.mode, 'generated', 'generated 布局应推断出 mode=generated')
    assert.deepEqual(rendered.warnings, [], '验证过的 acceptance fixtures 不应有 render warning（含 v2 的 "missing mode" 噪声）')
    assert.ok(existsSync(mp4), `mp4 不存在：${mp4}`)
    assert.ok(statSync(mp4).size > 0)
    assert.equal(rendered.probe.cfr, true, '短样本必须是 CFR')
    assert.equal(rendered.probe.fps, 30)
    assert.equal(rendered.probe.width, 1920)
    assert.equal(rendered.probe.height, 1080)
    assert.equal(rendered.probe.frames, 12)
    assertClose(rendered.probe.duration, 12 / 30, 1 / 30, '12 帧样本时长')
    assert.equal(rendered.audit.errorCount, 0)

    const reviewed = await reviewProject(project, { mp4, allowPartial: true })
    assert.equal(reviewed.ok, true, `review 不应 FAIL：${reviewed.issues.map((i) => i.message).join('；')}`)
    assert.notEqual(reviewed.verdict, 'FAIL')
    assert.equal(reviewed.blank.firstFrameBlank, false, '首帧必须是空镜以外的画面')
    assert.ok(existsSync(reviewed.reviewJsonPath), `review.json 不存在：${reviewed.reviewJsonPath}`)
    assert.ok(existsSync(reviewed.reviewPath), `REVIEW.md 不存在：${reviewed.reviewPath}`)
    assert.equal(reviewed.reviewJsonPath, join(project, 'review.json'))

    const review = JSON.parse(readFileSync(reviewed.reviewJsonPath, 'utf8'))
    assert.equal(review.schema, 1)
    assert.equal(review.project.id, 'sky-blue')
    assert.equal(review.video.probe.cfr, true)
    assert.equal(review.video.blank.firstFrameBlank, false)
    assert.ok(Array.isArray(review.checks) && review.checks.length >= 8, 'review.json 应包含完整 checks')
    assert.equal(typeof review.verdict, 'string')
    assert.equal(review.partial, true, '12 帧样本必须标记 partial')

    // 测试只在临时副本上落盘：所有产物必须位于 mkdtemp 项目内
    for (const produced of [mp4, rendered.outDir, reviewed.reviewJsonPath, reviewed.reviewPath]) {
      assert.ok(produced.startsWith(tmp), `测试产物必须在临时目录内，实际：${produced}`)
      assert.ok(!produced.startsWith(EXAMPLES), `测试不能写 fixtures/，实际：${produced}`)
    }
    assert.equal(reviewed.reviewJsonPath, join(project, 'review.json'), 'review.json 必须写在被评审项目根目录')
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})


test('review: 门禁要求音频但成片静音 → FAIL', { skip: chromeReady ? false : skipReason }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-motion-review-audio-'))
  try {
    const project = await copyExample('matrix', join(tmp, 'matrix'))
    writeFileSync(join(project, 'APPROVALS.json'), JSON.stringify({
      version: 1,
      projectId: 'matrix',
      stages: {
        requirements: {
          status: 'approved',
          brief: {
            duration: '10s', aspect: '1920x1080', fps: '30fps',
            delivery: 'narrated', style: 'auto', audience: 'general',
            narration: 'zh-neutral', captions: 'burned-in', bgm: 'none',
          },
        },
      },
    }, null, 2))
    const mp4 = join(tmp, 'silent.mp4')
    await renderProject(project, { out: mp4, frames: 12 })
    const reviewed = await reviewProject(project, { mp4, allowPartial: true })
    assert.equal(reviewed.verdict, 'FAIL')
    assert.ok(reviewed.issues.some((issue) => /缺少音轨/.test(issue.message)))
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

/* ------------------------------------------------------------------ *
 * 4. 需求门禁：固定八题 + APPROVALS.json
 * ------------------------------------------------------------------ */

test('brief gate: 条件八题 + 分阶段审批 + 未确认拒绝渲染', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-motion-gate-'))
  try {
    const project = join(tmp, 'double-slit')
    const questions = buildBriefQuestions('双缝衍射科普，竖屏，10 分钟')
    assert.equal(questions.length, 8, '门禁固定八题（出帧时 7 题）')
    assert.deepEqual(questions.map((q) => q.id), ['audience', 'style', 'narration', 'captions', 'bgm', 'duration', 'aspect', 'fps'])
    assert.ok(questions[1].options.some((o) => o.value === 'auto'), '风格题必须保留“让你决定”')
    assert.ok(questions[1].options.some((o) => o.value === 'custom'), '风格题必须保留“自定义风格”')
    assert.ok(questions[6].options.some((o) => o.value === '3840x2160'), '画幅题必须保留 4K')
    assert.ok(questions[7].options.some((o) => o.value === 'auto'), '帧率题必须保留 auto')
    assert.deepEqual(questions[3].when, { id: 'narration', not: 'none' }, '字幕题必须依赖旁白=要')
    assert.ok(questions[5].options.some((o) => o.value === '600s'), '10 分钟应作为时长选项')
    assert.deepEqual(questions[4].options.map((o) => o.value), ['none', 'file', 'auto'], '背景音题必须给出音源选项')
    assert.equal(questions[4].options[0].value, 'none', '没提音乐时推荐“不要背景音”')
    assert.equal(buildBriefQuestions('做一条带配乐的科普').find((q) => q.id === 'bgm').options[0].value, 'auto', '提到配乐时推荐自动配乐')
    assert.equal(buildBriefQuestions('只出帧预览').some((q) => q.id === 'bgm'), false, '只出帧时不问背景音')
    assert.equal(readApprovals(project).status, 'missing')

    // 没有账本：frames 和 render 都必须拒绝，不能绕过门禁。
    let missingError = null
    try {
      requireApproval(project, { action: 'motion_html_frames' })
    } catch (error) {
      missingError = error
    }
    assert.ok(missingError instanceof MotionError)
    assert.equal(missingError.code, 'approval.missing')
    missingError = null
    try {
      requireApproval(project, { action: 'motion_html_render' })
    } catch (error) {
      missingError = error
    }
    assert.ok(missingError instanceof MotionError)
    assert.equal(missingError.code, 'approval.missing')

    const answers = {
      audience: 'high',
      style: 'colored-pencil',
      narration: 'none',
      duration: '60s',
      aspect: '1920x1080',
      fps: 'auto',
    }
    const brief = briefFromAnswers({ questions }, answers)
    const customStyle = briefFromAnswers({ questions }, { ...answers, style: 'custom', styleText: '黑底白线，实验物理手册' })
    assert.equal(customStyle.style, 'custom')
    assert.equal(customStyle.styleText, '黑底白线，实验物理手册')
    assert.equal(brief.delivery, 'silent')
    assert.equal(brief.captions, 'none')
    assert.equal(brief.bgm, 'none')
    assert.equal(brief.durationSec, 60)
    assert.equal(brief.gateMode, 'standard')

    // 背景音三态：none / file / synth 都要落进 brief。
    assert.equal(briefFromAnswers({ questions }, { ...answers, bgm: 'auto' }).bgm, 'auto')
    assert.equal(briefFromAnswers({ questions }, { ...answers, bgm: 'file' }).bgm, 'file')
    assert.equal(briefFromAnswers({ questions }, { ...answers, bgm: 'synth' }).bgm, 'synth', '旧值 synth 仍兼容')
    assert.equal(briefFromAnswers({ questions }, { ...answers, bgm: 'auto' }).delivery, 'silent', '背景音不改变旁白交付形态')

    // 要旁白才问字幕：可以要字幕，也可以明确不要。
    const voiceNoCaptions = briefFromAnswers({ questions }, { ...answers, narration: 'zh-neutral', captions: 'none' })
    assert.equal(voiceNoCaptions.delivery, 'narrated')
    assert.equal(voiceNoCaptions.captions, 'none')
    const voiceCaptions = briefFromAnswers({ questions }, { ...answers, narration: 'zh-neutral', captions: 'burned-in' })
    assert.equal(voiceCaptions.captions, 'burned-in')

    initApprovals(project, 'standard')
    setStage(project, 'requirements', 'approved', { brief, confirmation: 'q_test' })
    for (const stage of ['script', 'storyboard', 'look', 'delivery']) setStage(project, stage, 'approved')
    setStage(project, 'start', 'approved', { confirmation: 'q_start' })

    const approval = readApprovals(project)
    assert.equal(approval.status, 'approved')
    assert.equal(approval.brief.style, 'colored-pencil')
    assert.equal(requireApproval(project, { action: 'motion_html_render' }).name, 'double-slit')
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test('brief gate: 旧账本（七题时代、无 bgm）不需要迁移', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'dsh-motion-legacy-'))
  try {
    const project = join(tmp, 'legacy')
    initApprovals(project, 'standard')
    // 七题时代落账的 brief：没有任何 bgm 字段。
    const legacyBrief = {
      duration: '30s',
      aspect: '1920x1080',
      fps: '30fps',
      delivery: 'silent',
      style: 'auto',
      styleText: '',
      audience: 'general',
      narration: 'none',
      captions: 'none',
      aspectKey: '16:9',
      durationSec: 30,
      gateMode: 'standard',
    }
    setStage(project, 'requirements', 'approved', { brief: legacyBrief, confirmation: 'q_legacy' })

    const report = readApprovals(project)
    assert.equal(report.status, 'pending', '后续阶段未批，整体仍是 pending')
    assert.equal(report.data.stages.requirements.status, 'approved')
    assert.equal(report.brief?.duration, '30s', '旧 brief 不能被判无效')
    assert.equal(report.brief?.bgm, undefined)
    assert.ok(!report.missing.some((item) => String(item).includes('bgm')), '缺 bgm 不能拦住旧账本')
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})





