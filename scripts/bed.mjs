#!/usr/bin/env node
/**
 * 内置合成垫：生成一条免版权、确定性的氛围铺底（Am–F–C–G，无旋律），给无旁白或
 * 不想找曲库的片子垫底。不是"音乐"，是 pad：慢起音、低通、轻微失谐与空气噪声。
 *
 *   node scripts/bed.mjs dsh-motion-projects/foo
 *   node scripts/bed.mjs dsh-motion-projects/foo --seconds 40 --bpm 80
 *
 * 产物默认 <project>/audio/bgm/bed.wav（48 kHz / 24-bit / 立体声）。
 * 同样的参数永远生成同样的字节（无随机种子、无时间戳），可直接进 git。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const SR = 48_000
const CHANNELS = 2

/** Am – F – C – G；root 是最低音的下一八度，notes 是叠置的三音。 */
const PROGRESSION = [
  { name: 'Am', root: 55.0, notes: [110.0, 130.81, 164.81] },
  { name: 'F', root: 43.65, notes: [87.31, 110.0, 130.81] },
  { name: 'C', root: 65.41, notes: [130.81, 164.81, 196.0] },
  { name: 'G', root: 49.0, notes: [98.0, 123.47, 146.83] },
]

/** cute：C 大调、高音区琶音，短促拨弦 + 每拍软低音。 */
const CUTE_PROGRESSION = [
  { name: 'C', root: 130.81, notes: [523.25, 659.25, 783.99] },
  { name: 'G', root: 98.0, notes: [493.88, 587.33, 783.99] },
  { name: 'Am', root: 110.0, notes: [523.25, 659.25, 880.0] },
  { name: 'F', root: 87.31, notes: [523.25, 698.46, 880.0] },
]

const HELP = `用法: node scripts/bed.mjs <project> [选项]

  --out <file>     默认 <project>/audio/bgm/bed.wav
  --seconds <n>    最短时长；会向上取整到完整和弦循环（默认 12）
  --preset <name>  calm（默认，氛围垫）| cute（C 大调琶音，轻快）
  --bpm <n>        速度（calm 默认 90，cute 默认 120）
  --json           输出机器可读结果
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

/** 每个和弦在 0/1 边界为 0 的包络，保证循环点没有爆音。 */
function envelope(u) {
  if (u <= 0 || u >= 1) return 0
  const attack = 0.22
  const release = 0.30
  if (u < attack) return Math.sin((u / attack) * Math.PI / 2) ** 2
  if (u > 1 - release) return Math.sin(((1 - u) / release) * Math.PI / 2) ** 2
  return 1
}

/** 固定种子的 LCG：噪声也必须可重现。 */
function lcg(seed) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

/** 一阶低通，串联两次得到 12 dB/oct 的柔和衰减。 */
function lowpass(samples, cutoff) {
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / SR)
  let a = 0
  let b = 0
  for (let i = 0; i < samples.length; i++) {
    a += alpha * (samples[i] - a)
    b += alpha * (a - b)
    samples[i] = b
  }
  return samples
}

function renderCycle(barSeconds) {
  const barSamples = Math.round(barSeconds * SR)
  const cycleSamples = barSamples * PROGRESSION.length
  const left = new Float64Array(cycleSamples)
  const right = new Float64Array(cycleSamples)

  PROGRESSION.forEach((chord, bar) => {
    const offset = bar * barSamples
    for (let i = 0; i < barSamples; i++) {
      const u = i / barSamples
      const env = envelope(u)
      if (env === 0) continue
      const t = i / SR
      // 两个声道用不同的轻微失谐，形成宽度；vibrato 极慢，避免"电子测试音"。
      const vibrato = 1 + 0.0012 * Math.sin(2 * Math.PI * 0.07 * t + bar)
      let l = 0
      let r = 0
      const shimmer = 1 + 0.06 * Math.sin(2 * Math.PI * 0.05 * t + bar)
      chord.notes.forEach((note, index) => {
        for (const [multiple, amplitude] of [[1, 0.22], [2, 0.06]]) {
          const base = note * multiple * vibrato
          const phase = 2 * Math.PI * base * t + index * 0.7
          l += Math.sin(phase * (1 - 0.0022)) * amplitude * shimmer
          r += Math.sin(phase * (1 + 0.0022)) * amplitude * shimmer
        }
      })
      // 高八度的一点"空气"，让 110–200 Hz 的垫子不显得闷。
      const airNote = chord.notes[2] * 2
      l += Math.sin(2 * Math.PI * airNote * t) * 0.03
      r += Math.sin(2 * Math.PI * airNote * t + 0.4) * 0.03
      // 根音低八度给"底"，音量很小，只负责厚度。
      const sub = Math.sin(2 * Math.PI * chord.root * t) * 0.10
      l += sub
      r += sub
      left[offset + i] += l * env
      right[offset + i] += r * env
    }
  })

  return { left, right, cycleSamples }
}

/** 单音拨弦：基频 + 二/三次谐波，快起音、指数衰减；尾部环绕到循环头，保证无缝。 */
function addPluck(left, right, offset, freq, amplitude, decay, cycleSamples, pan) {
  const length = Math.min(cycleSamples, Math.round(decay * SR))
  for (let i = 0; i < length; i++) {
    const t = i / SR
    const attack = 1 - Math.exp(-t * 500)
    const env = attack * Math.exp((-3 * t) / decay)
    const wave = Math.sin(2 * Math.PI * freq * t) * 0.7
      + Math.sin(2 * Math.PI * freq * 2 * t) * 0.18
      + Math.sin(2 * Math.PI * freq * 3 * t) * 0.06
    const value = wave * env * amplitude
    const index = (offset + i) % cycleSamples
    left[index] += value * (1 - pan)
    right[index] += value * (1 + pan)
  }
}

/** cute 预设：八分音符琶音 + 每拍软低音 + 一层轻和弦垫。 */
function renderCuteCycle(barSeconds) {
  const barSamples = Math.round(barSeconds * SR)
  const cycleSamples = barSamples * CUTE_PROGRESSION.length
  const left = new Float64Array(cycleSamples)
  const right = new Float64Array(cycleSamples)
  const pattern = [0, 1, 2, 1, 0, 1, 2, 1]

  CUTE_PROGRESSION.forEach((chord, bar) => {
    const offset = bar * barSamples
    for (let step = 0; step < 8; step++) {
      const note = chord.notes[pattern[step]]
      const start = offset + Math.round((step * barSamples) / 8)
      addPluck(left, right, start, note, 0.16, 0.42, cycleSamples, step % 2 ? 0.18 : -0.18)
    }
    for (let beat = 0; beat < 4; beat++) {
      const start = offset + Math.round((beat * barSamples) / 4)
      addPluck(left, right, start, chord.root, 0.12, 0.55, cycleSamples, 0)
    }
    for (let i = 0; i < barSamples; i++) {
      const u = i / barSamples
      const env = envelope(u) * 0.03
      if (env === 0) continue
      const t = i / SR
      let pad = 0
      for (const note of chord.notes) pad += Math.sin(2 * Math.PI * note * t)
      left[offset + i] += pad * env
      right[offset + i] += pad * env
    }
  })

  return { left, right, cycleSamples }
}

function measure(samples) {
  let sum = 0
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]
    sum += value * value
    peak = Math.max(peak, Math.abs(value))
  }
  return { rms: Math.sqrt(sum / samples.length), peak }
}

function writeWav24(file, left, right) {
  const frames = left.length
  const dataBytes = frames * CHANNELS * 3
  const buffer = Buffer.alloc(44 + dataBytes)
  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataBytes, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(CHANNELS, 22)
  buffer.writeUInt32LE(SR, 24)
  buffer.writeUInt32LE(SR * CHANNELS * 3, 28)
  buffer.writeUInt16LE(CHANNELS * 3, 32)
  buffer.writeUInt16LE(24, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataBytes, 40)

  let offset = 44
  for (let i = 0; i < frames; i++) {
    for (const channel of [left, right]) {
      let value = Math.round(Math.max(-1, Math.min(1, channel[i])) * 8_388_607)
      if (value < 0) value += 0x100_0000
      buffer[offset++] = value & 0xff
      buffer[offset++] = (value >> 8) & 0xff
      buffer[offset++] = (value >> 16) & 0xff
    }
  }
  writeFileSync(file, buffer)
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(HELP)
    return
  }
  const project = resolve(args._[0] ?? '.')
  const preset = String(args.preset ?? 'calm')
  if (!['calm', 'cute'].includes(preset)) throw new Error(`bed: preset 只能是 calm / cute（收到 ${args.preset}）`)
  const bpm = Number(args.bpm ?? (preset === 'cute' ? 120 : 90))
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 200) throw new Error(`bed: bpm 需在 40–200（收到 ${args.bpm}）`)
  const target = Number(args.seconds ?? 12)
  if (!Number.isFinite(target) || target <= 0) throw new Error(`bed: seconds 非法：${args.seconds}`)

  const progression = preset === 'cute' ? CUTE_PROGRESSION : PROGRESSION
  const barSeconds = 240 / bpm // 4/4，一小节 4 拍
  const cycleSeconds = barSeconds * progression.length
  const cycles = Math.max(1, Math.ceil(target / cycleSeconds))
  const duration = Number((cycles * cycleSeconds).toFixed(3))

  const renderer = preset === 'cute' ? renderCuteCycle : renderCycle
  const { left, right, cycleSamples } = renderer(barSeconds)
  const totalFrames = cycleSamples * cycles
  const outLeft = new Float64Array(totalFrames)
  const outRight = new Float64Array(totalFrames)
  for (let cycle = 0; cycle < cycles; cycle++) {
    outLeft.set(left, cycle * cycleSamples)
    outRight.set(right, cycle * cycleSamples)
  }

  // 空气噪声：固定种子，极低电平，只让高频不"死"。
  const random = lcg(0x51ce)
  const airLeft = new Float64Array(totalFrames)
  const airRight = new Float64Array(totalFrames)
  for (let i = 0; i < totalFrames; i++) {
    airLeft[i] = random() * 2 - 1
    airRight[i] = random() * 2 - 1
  }
  lowpass(airLeft, 1400)
  lowpass(airRight, 1400)
  for (let i = 0; i < totalFrames; i++) {
    outLeft[i] += airLeft[i] * 0.004
    outRight[i] += airRight[i] * 0.004
  }

  lowpass(outLeft, 1200)
  lowpass(outRight, 1200)

  // 目标 RMS -16 dBFS，峰值不超过 -3 dBFS（留给混音的响度归一化）。
  const stats = measure(outLeft)
  const statsRight = measure(outRight)
  const rms = Math.sqrt((stats.rms ** 2 + statsRight.rms ** 2) / 2)
  const peak = Math.max(stats.peak, statsRight.peak)
  let gain = rms > 0 ? 10 ** (-16 / 20) / rms : 1
  if (peak * gain > 0.7079) gain = 0.7079 / peak
  for (let i = 0; i < totalFrames; i++) {
    outLeft[i] *= gain
    outRight[i] *= gain
  }

  const out = resolve(args.out ?? join(project, 'audio', 'bgm', 'bed.wav'))
  mkdirSync(dirname(out), { recursive: true })
  writeWav24(out, outLeft, outRight)

  const finalLeft = measure(outLeft)
  const finalRight = measure(outRight)
  const finalRms = Math.sqrt((finalLeft.rms ** 2 + finalRight.rms ** 2) / 2)
  const toDb = (value) => Math.round(20 * Math.log10(Math.max(value, 1e-9)) * 10) / 10
  const summary = {
    ok: true,
    out,
    duration,
    bpm,
    preset,
    bars: cycles * progression.length,
    progression: progression.map((chord) => chord.name),
    sampleRate: SR,
    channels: CHANNELS,
    bits: 24,
    rmsDb: toDb(finalRms),
    peakDb: toDb(Math.max(finalLeft.peak, finalRight.peak)),
    bytes: 44 + totalFrames * CHANNELS * 3,
  }

  if (args.json) {
    console.log(JSON.stringify(summary))
    return
  }
  console.log(`bed    ${duration.toFixed(2)}s  ${bpm} BPM  ${summary.progression.join('-')}  ${cycles} 遍循环  [${preset}]`)
  console.log(`level  RMS ${summary.rmsDb} dBFS  peak ${summary.peakDb} dBFS  48k/24-bit stereo`)
  console.log(`out    ${out}`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
