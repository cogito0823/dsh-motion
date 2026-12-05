#!/usr/bin/env node
/**
 * 音效层：读 scenes.json 的 audio 段 → 按 scene 锚点/BPM 网格落位 → 渲染整片长度的 stem.wav。
 *
 *   node scripts/sfx.mjs dsh-motion-projects/foo
 *   node scripts/sfx.mjs dsh-motion-projects/foo --bpm 100 --quantize half-beat
 *
 * 产物：<project>/audio/sfx/stem.wav + cues.json（落位结果，可复查）。
 * 只做音效；旁白用 narrate.mjs，音乐床和最终混音用 mix.mjs。
 */
import { resolve } from 'node:path'

import { validateProject } from '../lib/html/project.js'
import { renderSfxStem } from './lib/sfx.mjs'

const HELP = `用法: node scripts/sfx.mjs <project> [选项]

  --out <file>        默认 <project>/audio/sfx/stem.wav
  --duration <sec>    覆盖成片时长（默认读 plan.duration）
  --bpm <n>           覆盖 audio.bpm
  --quantize <value>  覆盖 audio.quantize（beat / half-beat / quarter / bar / off / 拍数）
  --allow-empty       没有 audio 段时输出静音 stem，而不是报错
  --json              输出机器可读结果
`

function parseArgs(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      args._.push(token)
      continue
    }
    const eq = token.indexOf('=')
    if (eq >= 0) {
      args[token.slice(2, eq)] = token.slice(eq + 1)
      continue
    }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) {
      args[key] = next
      i++
    } else {
      args[key] = true
    }
  }
  return args
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(HELP)
    return
  }
  const project = resolve(args._[0] ?? '.')
  const validated = validateProject(project)
  const duration = Number(args.duration ?? validated.duration)
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`sfx: duration 非法：${args.duration ?? validated.duration}`)

  const summary = renderSfxStem({
    projectDir: validated.dir,
    scenes: validated.scenes,
    duration,
    ...(args.out ? { out: resolve(args.out) } : {}),
    ...(args.bpm !== undefined ? { bpm: Number(args.bpm) } : {}),
    ...(args.quantize !== undefined ? { quantize: args.quantize } : {}),
    allowEmpty: Boolean(args['allow-empty']),
  })

  if (args.json) {
    console.log(JSON.stringify(summary))
    return
  }
  const grid = summary.step ? `${summary.step.toFixed(3)}s（${summary.bpm} BPM × ${summary.quantize} 拍）` : 'off'
  console.log(`sfx    ${summary.duration.toFixed(2)}s  cues=${summary.count}  grid=${grid}`)
  for (const cue of summary.cues) {
    console.log(`  ${cue.start.toFixed(2).padStart(6)}s → ${cue.end.toFixed(2).padStart(6)}s  ${cue.gainDb >= 0 ? '+' : ''}${cue.gainDb}dB  ${cue.src}`)
  }
  console.log(`stem   ${summary.stem}`)
  for (const warning of summary.warnings) console.warn(`warn   ${warning}`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
