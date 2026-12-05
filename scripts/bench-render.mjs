#!/usr/bin/env node
/**
 * dsh-motion · render/encode benchmark（dev-only，不随 npm 包发布）。
 *
 * 用途：给 README / docs 里的性能数字提供可复跑的基准脚本，并记录测量环境。
 *
 *   node scripts/bench-render.mjs              # 只测 libx264 编码吞吐（不需要 Chrome）
 *   node scripts/bench-render.mjs --render     # 再渲染 examples/sky-blue 的短样本
 *   node scripts/bench-render.mjs --frames=150 --json
 *
 * 输出：环境信息 + 编码吞吐（1080p/4K × preset × CRF）+（可选）真实抓帧渲染耗时。
 * 只依赖 Node 内置模块、ffmpeg，以及系统的 Chrome（--render 时）。
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const asJson = args.includes('--json')
const doRender = args.includes('--render')
const framesArg = args.find((arg) => arg.startsWith('--frames='))
const FRAMES = framesArg ? Number(framesArg.slice('--frames='.length)) : 150

function run(bin, argv, options = {}) {
  const started = process.hrtime.bigint()
  const result = spawnSync(bin, argv, { encoding: 'utf8', timeout: 10 * 60 * 1000, ...options })
  const ms = Number(process.hrtime.bigint() - started) / 1e6
  return { ...result, ms }
}

function firstLine(text) {
  return String(text ?? '').split('\n').find(Boolean)?.trim() ?? ''
}

function environment() {
  const chromeCandidates = [
    process.env.MOTION_CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'google-chrome',
    'chromium',
  ].filter(Boolean)
  let chromeVersion = null
  for (const candidate of chromeCandidates) {
    const result = run(candidate, ['--version'])
    if (result.status === 0) { chromeVersion = firstLine(result.stdout); break }
  }
  const ffmpeg = run(process.env.MOTION_FFMPEG ?? 'ffmpeg', ['-version'])
  return {
    date: new Date().toISOString(),
    platform: `${process.platform} ${process.arch}`,
    cpu: cpus()[0]?.model ?? 'unknown',
    node: process.version,
    ffmpeg: ffmpeg.status === 0 ? firstLine(ffmpeg.stdout) : `unavailable${ffmpeg.error ? ` (${ffmpeg.error.message})` : ''}`,
    chrome: chromeVersion,
  }
}

function encodeThroughput(width, height, preset, crf) {
  const size = `${width}x${height}`
  const result = run(process.env.MOTION_FFMPEG ?? 'ffmpeg', [
    '-v', 'error', '-nostdin',
    '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=5`,
    '-frames:v', String(FRAMES),
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf),
    '-f', 'null', '-',
  ])
  return {
    size,
    preset,
    crf,
    frames: FRAMES,
    wallMs: Math.round(result.ms),
    fps: result.status === 0 ? Math.round((FRAMES / result.ms) * 1e6) / 1e3 : null,
    ok: result.status === 0,
    error: result.status === 0 ? undefined : firstLine(result.stderr),
  }
}

async function renderSample(project, options, label) {
  const { renderProject } = await import(join(ROOT, 'lib', 'html', 'render.js'))
  const out = join(mkdtempSync(join(tmpdir(), 'dsh-motion-bench-')), `${label}.mp4`)
  const started = process.hrtime.bigint()
  try {
    const result = await renderProject(project, { ...options, out })
    const ms = Number(process.hrtime.bigint() - started) / 1e6
    return {
      label,
      frames: result.frames,
      quality: options.quality ?? 94,
      crf: options.crf ?? 18,
      wallMs: Math.round(ms),
      bytes: statSync(out).size,
      perFrameMs: result.frames ? Math.round((ms / result.frames) * 100) / 100 : null,
      ok: true,
    }
  } catch (error) {
    return { label, ok: false, error: String(error?.message ?? error) }
  } finally {
    rmSync(out, { force: true })
    rmSync(join(out, '..'), { recursive: true, force: true })
  }
}

function printTable(rows, columns) {
  const widths = columns.map((column) => Math.max(column.length, ...rows.map((row) => String(row[column] ?? '').length)))
  const line = (cells) => cells.map((cell, index) => String(cell ?? '').padEnd(widths[index])).join('  ')
  console.log(line(columns))
  console.log(line(widths.map((width) => '-'.repeat(width))))
  for (const row of rows) console.log(line(columns.map((column) => row[column])))
}

const env = environment()
const encode = []
for (const [width, height] of [[1920, 1080], [3840, 2160]]) {
  for (const preset of ['medium', 'veryfast']) {
    for (const crf of [18, 28]) encode.push(encodeThroughput(width, height, preset, crf))
  }
}

const renders = []
if (doRender) {
  const project = join(ROOT, 'examples', 'sky-blue')
  for (const options of [
    { frames: FRAMES },
    { frames: FRAMES, quality: 85 },
    { frames: FRAMES, crf: 20 },
  ]) {
    renders.push(await renderSample(project, options, `frames=${FRAMES}${options.quality ? ` q=${options.quality}` : ''}${options.crf ? ` crf=${options.crf}` : ''}`))
  }
}

if (asJson) {
  console.log(JSON.stringify({ environment: env, encode, renders }, null, 2))
} else {
  console.log('# dsh-motion benchmark')
  console.log('')
  console.log('Environment:')
  for (const [key, value] of Object.entries(env)) console.log(`  ${key}: ${value}`)
  console.log('')
  console.log(`Encode throughput (${FRAMES} frames, libx264, testsrc2 source):`)
  printTable(encode, ['size', 'preset', 'crf', 'frames', 'wallMs', 'fps', 'ok'])
  if (renders.length) {
    console.log('')
    console.log('Fixture render (examples/sky-blue, Chrome + JPEG → ffmpeg pipe):')
    printTable(renders, ['label', 'frames', 'quality', 'crf', 'wallMs', 'bytes', 'perFrameMs', 'ok'])
  }
  console.log('')
  console.log('Note: encoding overlaps capture in the render pipeline, so encode throughput is a headroom')
  console.log('measurement, not a wall-clock predictor. See README "Draft vs delivery encoding".')
}
