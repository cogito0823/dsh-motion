/**
 * 音频阶段（cue 卡点 + 音效层 + 混音）验收。
 *
 * 分两层：
 *   1. 纯逻辑：锚点解析 / BPM 量化 / repeat 展开 / align=end 落位；
 *   2. 集成（ffmpeg + numpy 可用时）：sfx.mjs 出 stem、mix.mjs 出 master 并 mux。
 *
 * CI 用 MOTION_REQUIRE_INTEGRATION=1 强制集成测试必须真实执行：缺 ffmpeg/numpy 时
 * 在模块加载阶段直接抛错（node --test 判红），而不是静默 skip 出一片假绿。
 * 未设置该变量时保持原行为：缺依赖 skip 并写明原因。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  normalizeQuantize,
  parseAudioSpec,
  placeCues,
  quantizeTime,
  resolveAnchor,
  resolveCues,
} from '../scripts/lib/cues.mjs'
import { resolvePython } from '../scripts/lib/audio.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SCENES = [
  { id: 'hook', start: 0, duration: 3 },
  { id: 'body', start: 3, duration: 5 },
]

function close(actual, expected, tolerance, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: 期望 ${expected} ±${tolerance}，实际 ${actual}`,
  )
}

function hasFfmpeg() {
  return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
}

function hasNumpy(python = resolvePython()) {
  return spawnSync(python, ['-c', 'import numpy'], { stdio: 'ignore' }).status === 0
}

/* ------------------------------------------------------------------ *
 * 1. 纯逻辑
 * ------------------------------------------------------------------ */

test('audio cues: 锚点解析支持绝对秒 / scene 偏移 / scene end', () => {
  assert.equal(resolveAnchor(2.5, { scenes: SCENES, duration: 8 }).seconds, 2.5)
  assert.equal(resolveAnchor('hook:1.2', { scenes: SCENES, duration: 8 }).seconds, 1.2)
  assert.equal(resolveAnchor('body:0.5', { scenes: SCENES, duration: 8 }).seconds, 3.5)
  assert.equal(resolveAnchor('body:end', { scenes: SCENES, duration: 8 }).seconds, 8)
  assert.equal(resolveAnchor('end', { scenes: SCENES, duration: 8 }).seconds, 8)
  assert.equal(resolveAnchor('start', { scenes: SCENES, duration: 8 }).seconds, 0)
  assert.equal(resolveAnchor('1.5', { scenes: SCENES, duration: 8 }).seconds, 1.5)

  assert.throws(() => resolveAnchor('nope:1', { scenes: SCENES, duration: 8 }), /找不到 scene "nope"/)
  assert.throws(() => resolveAnchor(-1, { scenes: SCENES, duration: 8 }), /不能是负数/)
})

test('audio cues: BPM 量化吸附到最近的拍，支持 offset 与关闭', () => {
  const grid = { quantize: 1, bpm: 120, offset: 0 } // 1 拍 = 0.5s
  close(quantizeTime(1.23, grid), 1.0, 1e-9, '1.23 → 1.0')
  close(quantizeTime(1.4, grid), 1.5, 1e-9, '1.4 → 1.5')
  close(quantizeTime(1.24, grid), 1.0, 1e-9, '1.24 → 1.0')
  close(quantizeTime(0.1, { ...grid, offset: 0.2 }), 0.2, 1e-9, 'offset=0.2 时 0.1 → 0.2')

  assert.equal(normalizeQuantize('off'), null)
  assert.equal(normalizeQuantize('half-beat'), 0.5)
  assert.equal(normalizeQuantize('bar'), 4)
  assert.equal(quantizeTime(1.23, { quantize: null, bpm: 120, offset: 0 }), 1.23)
  assert.throws(() => normalizeQuantize('swing'), /不支持/)
})

test('audio cues: repeat 按 count / until 展开，量化只作用命中点', () => {
  const spec = parseAudioSpec({
    bpm: 120,
    quantize: 'beat',
    cues: [
      { at: 'body:0.6', src: 'tick.wav', repeat: { every: 0.25, count: 4 } },
      { at: 'hook:1.0', src: 'bed-note.wav', repeat: { every: 1, until: 'hook:end' } },
    ],
  })
  const { cues, grid } = resolveCues(spec, { scenes: SCENES, duration: 8 })
  assert.equal(grid.step, 0.5)

  const ticks = cues.filter((cue) => cue.src === 'tick.wav')
  assert.equal(ticks.length, 4)
  close(ticks[0].at, 3.5, 1e-9, 'body:0.6 先吸附到 3.5')
  close(ticks[1].at, 3.75, 1e-9, 'repeat 间距不受量化影响')
  assert.equal(ticks[0].repeatOf, 0)

  const notes = cues.filter((cue) => cue.src === 'bed-note.wav')
  assert.equal(notes.length, 3) // 1.0 / 2.0 / 3.0（hook:end）

  assert.throws(
    () => resolveCues(parseAudioSpec({ cues: [{ at: 'hook:99', src: 'x.wav' }] }), { scenes: SCENES, duration: 8 }),
    /超出成片时长/,
  )

  // 片尾锚点被量化到最后一拍之外时夹回片尾，而不是报错
  const tail = resolveCues(
    parseAudioSpec({ bpm: 120, quantize: 'beat', cues: [{ at: 'end', src: 'x.wav' }] }),
    { scenes: SCENES, duration: 7.8 },
  )
  assert.equal(tail.cues[0].at, 7.8)
})

test('audio cues: align=end 用素材时长反推起点，越界时裁头/截尾/跳过', () => {
  const cues = [
    { src: 'riser.wav', at: 1, anchor: 1, align: 'end', trim: 0, duration: null, fadeIn: 0.01, fadeOut: 0.01, gainDb: -6, repeatOf: null },
    { src: 'riser.wav', at: 0, anchor: 0, align: 'end', trim: 0, duration: null, fadeIn: 0.01, fadeOut: 0.01, gainDb: 0, repeatOf: null },
    { src: 'long.wav', at: 3, anchor: 3, align: 'start', trim: 0, duration: null, fadeIn: 0.01, fadeOut: 0.01, gainDb: 0, repeatOf: null },
  ]
  const durations = { 'riser.wav': 1.0, 'long.wav': 10.0 }
  const { placed, warnings } = placeCues(cues, { duration: 8, durationOf: (src) => durations[src] })

  assert.equal(placed.length, 2)
  const riser = placed.find((cue) => cue.src === 'riser.wav')
  assert.equal(riser.start, 0)
  assert.equal(riser.length, 1)

  // at=0 的 riser 整条落在 0 之前 → 跳过 + 告警
  assert.ok(warnings.some((warning) => warning.includes('整条落在 0s 之前')))

  // long.wav 10s 从 3s 开始 → 截到 8s
  const long = placed.find((cue) => cue.src === 'long.wav')
  assert.equal(long.start, 3)
  assert.equal(long.length, 5)
  assert.ok(warnings.some((warning) => warning.includes('尾部超出成片')))
})

test('audio cues: audio 段校验（bgm 默认值 / quantize 需要 bpm / 缺 src）', () => {
  const spec = parseAudioSpec({ bgm: { src: 'bed.mp3' }, cues: [] })
  assert.equal(spec.bgm.gainDb, null)
  assert.equal(spec.bgm.loop, true)
  assert.equal(spec.bgm.duck, true)
  assert.equal(spec.bgm.fadeIn, 0.6)
  assert.equal(spec.bgm.seek, 0)
  assert.equal(spec.bgm.delay, 0)
  assert.equal(spec.bgm.duration, null)

  const timed = parseAudioSpec({ bgm: { src: 'bed.mp3', seek: 12, delay: 1.5, duration: 15 } })
  assert.equal(timed.bgm.seek, 12)
  assert.equal(timed.bgm.delay, 1.5)
  assert.equal(timed.bgm.duration, 15)
  const legacy = parseAudioSpec({ bgm: { src: 'bed.mp3', start: 9 } })
  assert.equal(legacy.bgm.seek, 9, '旧 start 等同 seek，不是时间线 delay')
  assert.equal(legacy.bgm.delay, 0)

  assert.throws(() => parseAudioSpec({ quantize: 'beat' }), /需要同时给 bpm/)
  assert.throws(() => parseAudioSpec({ bpm: 0 }), /bpm 必须是正数/)
  assert.throws(() => parseAudioSpec({ cues: [{ at: 1 }] }), /缺少 src/)
  assert.deepEqual(parseAudioSpec(undefined), null)
})

/* ------------------------------------------------------------------ *
 * 2. 集成：真实项目 + ffmpeg + numpy
 * ------------------------------------------------------------------ */

function makeProject() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-motion-audio-'))
  mkdirSync(join(dir, 'scenes', 'hook'), { recursive: true })
  mkdirSync(join(dir, 'scenes', 'body'), { recursive: true })
  mkdirSync(join(dir, 'sfx'), { recursive: true })
  mkdirSync(join(dir, 'bgm'), { recursive: true })

  writeFileSync(join(dir, 'brief.json'), JSON.stringify({
    schema: 1, id: 'audio-test', subject: '音频管线自测', contentType: 'explainer',
    audience: 'developer', language: 'zh', duration: 4, fps: 30, aspect: '16:9', bgm: 'none',
  }))
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({
    schema: 1, duration: 4, fps: 30, aspect: '16:9',
    scenes: [{ id: 'hook', start: 0, duration: 2 }, { id: 'body', start: 2, duration: 2 }],
  }))
  writeFileSync(join(dir, 'scenes.json'), JSON.stringify({
    scenes: [
      { id: 'hook', source: 'scenes/hook/index.html', start: 0, duration: 2 },
      { id: 'body', source: 'scenes/body/index.html', start: 2, duration: 2 },
    ],
    audio: {
      bpm: 120,
      quantize: 'beat',
      bgm: { src: 'bgm/bed.wav', gainDb: -20 },
      cues: [
        { at: 'body:0', src: 'sfx/riser.wav', align: 'end', gainDb: -6 },
        { at: 'body:0.6', src: 'sfx/tick.wav', gainDb: -14, repeat: { every: 0.25, count: 4 } },
      ],
    },
  }))
  const page = '<!doctype html><script>window.__ready=true;window.render=()=>{}</script>'
  writeFileSync(join(dir, 'scenes', 'hook', 'index.html'), page)
  writeFileSync(join(dir, 'scenes', 'body', 'index.html'), page)

  const tone = (file, frequency, seconds) => {
    const result = spawnSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi',
      '-i', `sine=frequency=${frequency}:duration=${seconds}`,
      '-ar', '48000', '-ac', '2', file,
    ], { stdio: 'pipe' })
    assert.equal(result.status, 0, `生成测试音频失败：${result.stderr}`)
  }
  tone(join(dir, 'sfx', 'riser.wav'), 900, 1)
  tone(join(dir, 'sfx', 'tick.wav'), 2000, 0.06)
  tone(join(dir, 'bgm', 'bed.wav'), 220, 2)
  return dir
}

function runScript(script, args) {
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', script), ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 5 * 60 * 1000,
  })
  assert.equal(result.status, 0, `${script} 失败：\n${result.stderr}`)
  return JSON.parse(result.stdout)
}

/* 集成测试依赖探针；MOTION_REQUIRE_INTEGRATION=1 时缺依赖必须失败而不是 skip。 */
const STRICT_INTEGRATION = process.env.MOTION_REQUIRE_INTEGRATION === '1'

function integrationSkipReason() {
  if (!hasFfmpeg()) return 'ffmpeg 不可用（请安装 ffmpeg 或让它出现在 PATH）'
  const python = resolvePython()
  if (!hasNumpy(python)) return `${python} 缺少 numpy（可用 MOTION_TTS_PYTHON 指定带 numpy 的解释器）`
  return false
}

const integrationSkip = integrationSkipReason()

if (integrationSkip && STRICT_INTEGRATION) {
  throw new Error(
    `MOTION_REQUIRE_INTEGRATION=1 要求音频集成测试必须真实运行，但依赖缺失：${integrationSkip}。` +
    '安装缺失依赖（CI 里用安装 ffmpeg + numpy venv 的步骤）或去掉 MOTION_REQUIRE_INTEGRATION 后重试。',
  )
}

test('audio 集成: sfx.mjs 按 scene/BPM 出 stem，mix.mjs 混成 -14 LUFS 并 mux 进视频', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const stem = runScript('sfx.mjs', [dir, '--json'])
    assert.equal(stem.count, 5)
    assert.equal(stem.step, 0.5)
    assert.ok(existsSync(join(dir, stem.stem)), 'stem.wav 必须存在')
    assert.ok(existsSync(join(dir, stem.cuesPath)), 'cues.json 必须存在')

    const probe = spawnSync('ffprobe', [
      '-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=sample_rate,channels:format=duration',
      '-of', 'json', join(dir, stem.stem),
    ], { encoding: 'utf8' })
    const probed = JSON.parse(probe.stdout)
    assert.equal(probed.streams[0].sample_rate, '48000')
    assert.equal(probed.streams[0].channels, 2)
    close(Number(probed.format.duration), 4, 0.02, 'stem 时长')

    const mixed = runScript('mix.mjs', [dir, '--cues', '--json'])
    assert.equal(mixed.sfxCues.count, 5)
    assert.equal(mixed.musicGainDb, -20)
    assert.ok(Math.abs(mixed.loudness.lufs + 14) <= 1.5, `母带响度应 ≈ -14 LUFS，实际 ${mixed.loudness.lufs}`)

    const video = join(dir, 'video.mp4')
    const generated = spawnSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi',
      '-i', 'testsrc2=size=320x180:rate=30:duration=4',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video,
    ], { stdio: 'pipe' })
    assert.equal(generated.status, 0, `生成测试视频失败：${generated.stderr}`)

    const muxed = runScript('mix.mjs', [dir, '--cues', '--mux', video, '--json'])
    assert.ok(existsSync(muxed.mux))
    const streamProbe = spawnSync('ffprobe', [
      '-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_name,channels',
      '-of', 'json', muxed.mux,
    ], { encoding: 'utf8' })
    const audioStream = JSON.parse(streamProbe.stdout).streams[0]
    assert.equal(audioStream.codec_name, 'aac')
    assert.equal(audioStream.channels, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audio 集成: bed.mjs 产出确定性氛围垫（48k/24-bit，同一参数同一字节）', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const first = runScript('bed.mjs', [dir, '--seconds', '12', '--json'])
    assert.equal(first.sampleRate, 48000)
    assert.equal(first.channels, 2)
    assert.equal(first.bits, 24)
    assert.ok(first.duration >= 12, '时长必须覆盖目标秒数')
    assert.ok(Math.abs(first.rmsDb + 16) <= 1, `RMS 应 ≈ -16 dBFS，实际 ${first.rmsDb}`)
    assert.ok(first.peakDb <= -3.5, `峰值应留 headroom，实际 ${first.peakDb}`)
    const hashOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
    const firstHash = hashOf(first.out)

    const second = runScript('bed.mjs', [dir, '--seconds', '12', '--json'])
    assert.equal(hashOf(second.out), firstHash, '同参数必须逐字节可重现')

    const probe = spawnSync('ffprobe', [
      '-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=sample_rate,channels,bits_per_sample',
      '-of', 'json', first.out,
    ], { encoding: 'utf8' })
    const stream = JSON.parse(probe.stdout).streams[0]
    assert.equal(stream.sample_rate, '48000')
    assert.equal(stream.channels, 2)
    assert.equal(stream.bits_per_sample, 24)

    const cute = runScript('bed.mjs', [dir, '--preset', 'cute', '--seconds', '12', '--json'])
    assert.equal(cute.preset, 'cute')
    assert.ok(cute.duration >= 12)
    assert.ok(Math.abs(cute.rmsDb + 16) <= 1, `cute RMS 应 ≈ -16 dBFS，实际 ${cute.rmsDb}`)
    assert.ok(cute.peakDb <= -2.5, `cute 峰值应留 headroom，实际 ${cute.peakDb}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audio 集成: bgm=file 但没有音源时，mix 拒绝静音交付', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const briefFile = join(dir, 'brief.json')
    const brief = JSON.parse(readFileSync(briefFile, 'utf8'))
    brief.bgm = 'file'
    writeFileSync(briefFile, JSON.stringify(brief))

    const scenesFile = join(dir, 'scenes.json')
    const scenes = JSON.parse(readFileSync(scenesFile, 'utf8'))
    delete scenes.audio.bgm
    writeFileSync(scenesFile, JSON.stringify(scenes))

    const denied = spawnSync(process.execPath, [join(ROOT, 'scripts', 'mix.mjs'), dir, '--cues', '--json'], {
      cwd: ROOT, encoding: 'utf8',
    })
    assert.notEqual(denied.status, 0)
    assert.match(denied.stderr, /要求背景音/)

    runScript('bed.mjs', [dir, '--seconds', '12', '--json'])
    scenes.audio.bgm = { src: 'audio/bgm/bed.wav', gainDb: -20 }
    writeFileSync(scenesFile, JSON.stringify(scenes))

    const mixed = runScript('mix.mjs', [dir, '--cues', '--json'])
    assert.ok(mixed.musicRms > 0, '补上合成垫后音乐轨必须真的有电平')
    assert.ok(Math.abs(mixed.loudness.lufs + 14) <= 1.5)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audio 集成: brief.bgm=auto 且禁网时回退合成垫', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const briefFile = join(dir, 'brief.json')
    const brief = JSON.parse(readFileSync(briefFile, 'utf8'))
    brief.bgm = 'auto'
    writeFileSync(briefFile, JSON.stringify(brief))

    const scenesFile = join(dir, 'scenes.json')
    const scenes = JSON.parse(readFileSync(scenesFile, 'utf8'))
    delete scenes.audio.bgm
    writeFileSync(scenesFile, JSON.stringify(scenes))

    const mixed = runScript('mix.mjs', [dir, '--cues', '--no-network', '--json'])
    assert.equal(mixed.autoMusic?.source, 'synth')
    assert.ok(mixed.musicRms > 0, '合成垫必须有真实电平')
    assert.ok(existsSync(join(dir, 'audio/bgm/bed.wav')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audio 集成: 没有 audio 段且没有旁白时，mix 明确报错而不是静默出片', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const scenesFile = join(dir, 'scenes.json')
    const scenes = JSON.parse(readFileSync(scenesFile, 'utf8'))
    delete scenes.audio
    writeFileSync(scenesFile, JSON.stringify(scenes))
    const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'mix.mjs'), dir, '--cues', '--json'], {
      cwd: ROOT, encoding: 'utf8',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /没有可混的音轨/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audio mix: bgm.seek 是曲内入点，bgm.delay 是时间线延后', { skip: integrationSkip }, () => {
  const python = resolvePython()
  const script = `
import sys, numpy as np
sys.path.insert(0, ${JSON.stringify(join(ROOT, 'scripts', 'lib'))})
import mix_audio as m
# 0–1s = 0.1，1–2s = 0.9；从 1s 入点取 0.5s，再延后 0.5s 入时间线。
music = np.concatenate([np.full((m.SR, 2), 0.1), np.full((m.SR, 2), 0.9)])
out = m.fit_music(music, m.SR * 4, loop=False, seek=1.0, delay=0.5, duration=0.5)
head = float(np.max(np.abs(out[: m.SR // 2]))) if out[: m.SR // 2].size else 0.0
body = float(np.max(np.abs(out[m.SR // 2 : m.SR])))
tail = float(np.max(np.abs(out[m.SR :]))) if out[m.SR :].size else 0.0
print(head, body, tail)
`
  const result = spawnSync(python, ['-c', script], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const [head, body, tail] = result.stdout.trim().split(/\s+/).map(Number)
  close(head, 0, 1e-9, '延迟前必须静音')
  close(body, 0.9, 1e-6, '延迟后从曲内 1s 处开始')
  close(tail, 0, 1e-9, 'duration 之后必须静音')
})

test('audio 集成: bgm seek/delay/duration 进入 mix summary', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const scenesFile = join(dir, 'scenes.json')
    const scenes = JSON.parse(readFileSync(scenesFile, 'utf8'))
    scenes.audio.bgm = {
      src: 'bgm/bed.wav', gainDb: -20, seek: 0.5, delay: 1, duration: 1,
    }
    writeFileSync(scenesFile, JSON.stringify(scenes))
    const mixed = runScript('mix.mjs', [dir, '--cues', '--json'])
    assert.equal(mixed.musicSeek, 0.5)
    assert.equal(mixed.musicDelay, 1)
    assert.equal(mixed.musicDuration, 1)
    assert.ok(mixed.musicRms > 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audio 集成: 不传 --cues 也读取 audio.bgm（只跳过音效层）', { skip: integrationSkip }, () => {
  const dir = makeProject()
  try {
    const mixed = runScript('mix.mjs', [dir, '--json'])
    assert.ok(mixed.musicSeek !== null)
    assert.ok(mixed.musicRms > 0, 'BGM 必须被混入')
    assert.equal(mixed.sfxCues, null)
    assert.ok(mixed.warnings.some((warning) => /未传 --cues/.test(warning)), '应明确提示音效层被跳过')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
