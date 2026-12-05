#!/usr/bin/env node
/**
 * 混音：逐句人声 + 可选音乐 + 可选音效 stem → 48 kHz / 24-bit 母带，并做 -14 LUFS / -1 dBTP。
 *
 *   node scripts/mix.mjs dsh-motion-projects/foo
 *   node scripts/mix.mjs dsh-motion-projects/foo --cues
 *   node scripts/mix.mjs dsh-motion-projects/foo --music assets/bed.wav --mux out.mp4 --mux-out out-narrated.mp4
 *
 * audio.bgm 始终读取；--cues 只决定是否额外渲染 audio.cues 音效层。
 * 没有旁白时（timing.json 不存在）也可以混：用 --duration 或 plan.duration 定长。
 *
 * 依赖：ffmpeg/ffprobe、带 numpy 的 Python（默认 python3）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { ffmpegBin, ffprobeBin, ffprobeDuration, ffprobeVideoEnd, repoRoot, resolvePython, run } from './lib/audio.mjs'
import { readProjectAudio, renderSfxStem } from './lib/sfx.mjs'

/** @type {(...args: any[]) => null} */
const recordMetric = () => null
/** @type {(...args: any[]) => (() => void)} */
const acquireProjectLock = () => () => {}

const HELP = `用法: node scripts/mix.mjs <project> [选项]

  --timing <file>      默认 <project>/audio/edge/timing.json（其次 audio/say/timing.json）；没有旁白可省
  --duration <sec>     无旁白时的成片时长；默认读 timing.json，其次 plan.json
  --cues               额外渲染 audio.cues 音效层；BGM 始终读取
  --out <file>         默认 <project>/audio/master.wav
  --sfx <file>         直接用现成音效 stem（不重渲染）
  --music <file>       可选音乐铺底；不给则用 audio.bgm.src
  --music-gain-db <db> 音乐叠加增益；不给则自动对齐人声电平（无旁白时保持原电平）
  --no-network         自动配乐不联网（只用快照/用户库/合成垫）
  --duck <0-0.8>       人声期间中高频压低比例，默认 0.35
  --music-db <db>      音乐 RMS 相对人声 RMS，默认 -18
  --gap-min-db <db>    有音乐时，旁白间隙低于该电平告警，默认 -40
  --report-gaps        打印每个旁白间隙的 dB
  --lufs <value>       目标综合响度，默认 -14
  --tp <db>            目标真峰值，默认 -1
  --python <path>      指定带 numpy 的 Python
  --mux <video>        可选：把母带压进现有视频
  --mux-out <file>     默认 <video 去扩展名>-narrated.mp4
  --json               输出机器可读结果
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

function parseLoudnorm(stderr) {
  const start = stderr.indexOf('{')
  const end = stderr.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(stderr.slice(start, end + 1))
  } catch {
    return null
  }
}

function measure(file, lufs, tp) {
  const result = run(ffmpegBin(), [
    '-hide_banner',
    '-i', file,
    '-af', `loudnorm=I=${lufs}:TP=${tp}:LRA=11:print_format=json`,
    '-f', 'null', '-',
  ], { allowFail: true })
  return parseLoudnorm(result.stderr)
}

function audioStream(file) {
  const result = run(ffprobeBin(), [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate,channels,bits_per_sample',
    '-of', 'json',
    file,
  ], { allowFail: true })
  try {
    return JSON.parse(result.stdout).streams?.[0] ?? null
  } catch {
    return null
  }
}

function pickTiming(project, explicit) {
  if (explicit) {
    const file = resolve(explicit)
    if (!existsSync(file)) throw new Error(`找不到 timing: ${file}`)
    return file
  }
  const candidates = [
    join(project, 'audio', 'edge', 'timing.json'),
    join(project, 'audio', 'say', 'timing.json'),
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

/** plan.json 的时长与 scene 时间线（给 cue 锚点用）；读不到就返回 null。 */
function readPlan(project) {
  const file = join(project, 'plan.json')
  if (!existsSync(file)) return null
  try {
    const plan = JSON.parse(readFileSync(file, 'utf8'))
    return plan && typeof plan === 'object' ? plan : null
  } catch {
    return null
  }
}

/** brief.json（门禁承诺）；读不到返回 null。 */
function readBrief(project) {
  const file = join(project, 'brief.json')
  if (!existsSync(file)) return null
  try {
    const brief = JSON.parse(readFileSync(file, 'utf8'))
    return brief && typeof brief === 'object' ? brief : null
  } catch {
    return null
  }
}

/** 成片时长：显式参数 → timing.json → plan.json。 */
function resolveDuration(project, timing, explicit) {
  const fromExplicit = Number(explicit ?? 0)
  if (Number.isFinite(fromExplicit) && fromExplicit > 0) return fromExplicit
  if (timing) {
    try {
      const timingJson = JSON.parse(readFileSync(timing, 'utf8'))
      const value = Number(timingJson.duration)
      if (Number.isFinite(value) && value > 0) return value
    } catch {
      // 落在下面的 plan 兜底
    }
  }
  const plan = readPlan(project)
  const value = Number(plan?.duration)
  if (Number.isFinite(value) && value > 0) return value
  throw new Error('无法确定成片时长：给 --duration，或确保 timing.json / plan.json 里有 duration')
}

function main() {
  const started = Date.now()
  const preWarnings = []
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(HELP)
    return
  }
  const project = resolve(args._[0] ?? '.')
  const timing = pickTiming(project, args.timing)
  const duration = resolveDuration(project, timing, args.duration)
  const plan = readPlan(project)

  const out = resolve(args.out ?? join(project, 'audio', 'master.wav'))
  const outDir = dirname(out)
  mkdirSync(outDir, { recursive: true })
  const premaster = join(outDir, 'premaster.wav')
  const python = resolvePython(args.python)
  const helper = join(repoRoot, 'scripts', 'lib', 'mix_audio.py')

  let audioSpec = null
  let sfxCues = null
  let sfx = args.sfx ? resolve(args.sfx) : ''
  // BGM 永远从 scenes.json 的 audio 读取；--cues 只决定是否额外渲染音效 stem。
  audioSpec = readProjectAudio(project).spec
  if (args.cues) {
    if (audioSpec && sfx) {
      preWarnings.push('已给 --sfx，跳过音效层重渲染（仍使用 audio.bgm 参数）')
    } else if (audioSpec && !sfx) {
      sfxCues = renderSfxStem({
        projectDir: project,
        audio: audioSpec,
        scenes: Array.isArray(plan?.scenes) ? plan.scenes : [],
        duration,
      })
      sfx = resolve(project, sfxCues.stem)
    } else if (!audioSpec) {
      preWarnings.push('scenes.json 没有 audio 段，跳过音效层')
    }
  } else if (audioSpec?.cues?.length) {
    preWarnings.push('未传 --cues：跳过 audio.cues 音效层，但仍使用 audio.bgm')
  }
  if (sfx && !existsSync(sfx)) throw new Error(`找不到音效 stem: ${sfx}`)

  let music = args.music ? resolve(args.music) : ''
  let musicGainDb = args['music-gain-db'] !== undefined ? Number(args['music-gain-db']) : null
  if (!music && audioSpec?.bgm) {
    music = resolve(project, audioSpec.bgm.src)
    if (musicGainDb === null && Number.isFinite(audioSpec.bgm.gainDb)) musicGainDb = audioSpec.bgm.gainDb
  }

  // 门禁承诺要兑现：auto = 快照 → 用户库 → Openverse → 合成垫。
  const brief = readBrief(project)
  let autoMusic = null
  if (!music && brief?.bgm === 'auto') {
    const pickArgs = [join(repoRoot, 'scripts', 'music.mjs'), 'pick', project, '--json']
    if (args['no-network']) pickArgs.push('--no-network')
    const picked = run(process.execPath, pickArgs, { allowFail: true, timeout: 3 * 60 * 1000 })
    let parsed = null
    if (picked.status === 0) {
      try {
        parsed = JSON.parse(picked.stdout)
      } catch {
        parsed = null
      }
    }
    if (parsed?.ok) {
      music = resolve(project, parsed.file)
      if (musicGainDb === null) musicGainDb = -20
      autoMusic = parsed
    } else if (parsed?.warnings?.length) {
      preWarnings.push(...parsed.warnings.map((warning) => `配乐：${warning}`))
    }
  }
  if (!music && (brief?.bgm === 'auto' || brief?.bgm === 'synth')) {
    const bed = join(project, 'audio/bgm/bed.wav')
    const bedSeconds = String(Math.max(12, Math.ceil(duration)))
    const bedResult = run(process.execPath, [
      join(repoRoot, 'scripts', 'bed.mjs'), project, '--seconds', bedSeconds, '--json',
    ], { allowFail: true, timeout: 2 * 60 * 1000 })
    if (bedResult.status === 0 && existsSync(bed)) {
      music = bed
      if (musicGainDb === null) musicGainDb = -20
      autoMusic = { ok: true, source: 'synth', file: 'audio/bgm/bed.wav' }
    } else {
      preWarnings.push('合成垫生成失败，自动配乐没有产出')
    }
  }
  if (music && !existsSync(music)) throw new Error(`找不到音乐: ${music}`)
  if (brief && brief.bgm && brief.bgm !== 'none' && !music) {
    throw new Error(brief.bgm === 'file'
      ? 'brief 要求背景音（bgm=file），但 scenes.json 没有 audio.bgm。'
        + '把音乐放进 <project>/bgm/，再把 audio.bgm.src 指向它'
      : 'brief 要求自动配乐，但在线检索、用户库、合成垫都没能产出音轨；检查网络或手动传 --music')
  }
  if (!timing && !music && !sfx) {
    throw new Error('没有可混的音轨：给 --timing / --music / --sfx，或在 scenes.json 写 audio')
  }

  const release = acquireProjectLock(project, { command: 'mix' })
  try {
    const duck = args.duck !== undefined ? args.duck : (audioSpec?.bgm?.duck === false ? 0 : 0.35)
    const mixResult = run(python, [
      helper,
      `--out=${premaster}`,
      `--duration=${duration}`,
      `--duck=${duck}`,
      `--music-db=${args['music-db'] ?? -18}`,
      `--gap-min-db=${args['gap-min-db'] ?? -40}`,
      ...(timing ? [`--timing=${timing}`] : []),
      ...(music ? [`--music=${music}`] : []),
      ...(musicGainDb !== null ? [`--music-gain-db=${musicGainDb}`] : []),
      ...(audioSpec?.bgm
        ? [
            `--music-loop=${audioSpec.bgm.loop ? 1 : 0}`,
            `--music-seek=${audioSpec.bgm.seek ?? audioSpec.bgm.start ?? 0}`,
            `--music-delay=${audioSpec.bgm.delay ?? 0}`,
            `--music-duration=${audioSpec.bgm.duration ?? 0}`,
            `--music-fade-in=${audioSpec.bgm.fadeIn ?? 0}`,
            `--music-fade-out=${audioSpec.bgm.fadeOut ?? 0}`,
          ]
        : []),
      ...(sfx ? [`--sfx=${sfx}`] : []),
      '--json',
    ], { timeout: 30 * 60 * 1000 })
    const mix = JSON.parse(mixResult.stdout.trim().split('\n').filter(Boolean).at(-1))

    const lufs = Number(args.lufs ?? -14)
    const tp = Number(args.tp ?? -1)
    const measured = measure(premaster, lufs, tp)
    let filter = `loudnorm=I=${lufs}:TP=${tp}:LRA=11`
    if (measured) {
      filter = [
        `loudnorm=I=${lufs}:TP=${tp}:LRA=11`,
        `measured_I=${measured.input_i}`,
        `measured_LRA=${measured.input_lra}`,
        `measured_TP=${measured.input_tp}`,
        `measured_thresh=${measured.input_thresh}`,
        `offset=${measured.target_offset}`,
        'linear=true',
      ].join(':')
    }
    run(ffmpegBin(), [
      '-v', 'error', '-y',
      '-i', premaster,
      '-af', filter,
      '-ar', '48000',
      '-c:a', 'pcm_s24le',
      out,
    ])

    const final = measure(out, lufs, tp)
    const stream = audioStream(out)
    const summary = {
      project,
      timing,
      premaster,
      master: out,
      music: music || null,
      musicGainDb: mix.musicGainDb ?? null,
      sfx: sfx || null,
      sfxCues: sfxCues
        ? { count: sfxCues.count, stem: sfxCues.stem, warnings: sfxCues.warnings }
        : null,
      autoMusic: autoMusic
        ? {
            source: autoMusic.source,
            ...(autoMusic.selection
              ? {
                  id: autoMusic.selection.id,
                  title: autoMusic.selection.title,
                  creator: autoMusic.selection.creator,
                  license: autoMusic.selection.license,
                  licenseUrl: autoMusic.selection.licenseUrl,
                }
              : {}),
            file: autoMusic.file ?? null,
          }
        : null,
      duration: Number(mix.duration),
      stems: mix.stems,
      voiceRms: mix.voiceRms,
      musicRms: mix.musicRms,
      musicSeek: mix.musicSeek ?? null,
      musicDelay: mix.musicDelay ?? null,
      musicDuration: mix.musicDuration ?? null,
      sfxRms: mix.sfxRms ?? 0,
      duck: Number(duck),
      loudness: final
        ? { lufs: Number(final.input_i), truePeakDb: Number(final.input_tp), lra: Number(final.input_lra) }
        : null,
      stream,
      gaps: mix.gaps ?? [],
      warnings: [...preWarnings, ...(mix.warnings ?? []), ...(mix.gapWarnings ?? []), ...(sfxCues?.warnings ?? [])],
    }

    if (args.mux) {
      const video = resolve(args.mux)
      if (!existsSync(video)) throw new Error(`找不到视频: ${video}`)
      const muxOut = resolve(args['mux-out'] ?? video.replace(/\.[^.]+$/, '') + '-narrated.mp4')
      const videoDuration = ffprobeVideoEnd(video)
      const audioDuration = ffprobeDuration(out)
      const pad = Math.max(0, audioDuration - videoDuration + 0.05)
      if (pad > 0.05) {
        // 画面比人声短：克隆最后一帧补足，避免旁白落在冻结/黑屏上。
        run(ffmpegBin(), [
          '-v', 'error', '-y',
          '-i', video,
          '-i', out,
          '-filter_complex', `[0:v]tpad=stop_mode=clone:stop_duration=${pad.toFixed(3)}[v]`,
          '-map', '[v]',
          '-map', '1:a:0',
          '-c:v', 'libx264',
          '-preset', 'medium',
          '-crf', '18',
          '-pix_fmt', 'yuv420p',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-shortest',
          '-movflags', '+faststart',
          muxOut,
        ], { timeout: 30 * 60 * 1000 })
        summary.padded = Number(pad.toFixed(3))
      } else {
        run(ffmpegBin(), [
          '-v', 'error', '-y',
          '-i', video,
          '-i', out,
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-shortest',
          '-movflags', '+faststart',
          muxOut,
        ], { timeout: 30 * 60 * 1000 })
      }
      summary.mux = muxOut
      summary.muxDuration = ffprobeDuration(muxOut)
    }

    writeFileSync(join(outDir, 'mix.json'), `${JSON.stringify(summary, null, 2)}\n`)
    recordMetric(project, {
      phase: 'mix',
      activeSec: (Date.now() - started) / 1000,
      duration: summary.duration,
      music: Boolean(music),
      sfx: Boolean(sfx),
      cues: summary.sfxCues?.count ?? 0,
      mux: Boolean(summary.mux),
    })

    if (args.json) {
      console.log(JSON.stringify(summary, null, 2))
      return
    }
    console.log(`mix    ${summary.duration.toFixed(2)}s  stems=${summary.stems}  duck=${summary.duck}`)
    if (summary.sfxCues) {
      console.log(`sfx    ${summary.sfxCues.count} cues  ${summary.sfxCues.stem}`)
    }
    if (summary.autoMusic) {
      console.log(summary.autoMusic.source === 'synth'
        ? 'music  合成垫  audio/bgm/bed.wav'
        : `music  ${summary.autoMusic.title} — ${summary.autoMusic.creator}  [${summary.autoMusic.license}]  (${summary.autoMusic.source})`)
    }
    if (summary.loudness) {
      console.log(`loud   ${summary.loudness.lufs.toFixed(1)} LUFS  TP ${summary.loudness.truePeakDb.toFixed(1)} dBTP`)
    }
    console.log(`master ${out}`)
    if (args['report-gaps'] && summary.gaps.length) {
      console.log('gap          duration   mix dB   voice dB')
      for (const gap of summary.gaps) {
        console.log(`${gap.from.toFixed(2)}–${gap.to.toFixed(2)}s  ${gap.duration.toFixed(2)}s  ${String(gap.mixDb).padStart(7)}  ${String(gap.voiceDb).padStart(8)}  ${gap.kind}`)
      }
    }
    if (summary.mux) console.log(`mux    ${summary.mux}  (${summary.muxDuration.toFixed(3)}s)`)
    for (const warning of summary.warnings) console.warn(`warn   ${warning}`)
  } finally {
    release()
  }
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
