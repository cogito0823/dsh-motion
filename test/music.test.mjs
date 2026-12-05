/**
 * 自动配乐（Openverse 检索 / 打分 / 快照 / 兜底）的单元测试。
 *
 * 全部用注入的 fetch，不联网；真实网络只在 RUN_NETWORK_TESTS=1 时手动跑。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  OPENVERSE_AUDIO,
  detectMoods,
  downloadTrack,
  isUsableTrack,
  pickTrack,
  queryForMood,
  readSelection,
  normalizeTrack,
  resolveAutoMusic,
  searchUrl,
} from '../scripts/lib/music.mjs'

const GOOD_TRACK = {
  id: 'track-good',
  title: 'Slow Cinematic Piano',
  creator: 'tester',
  license: 'cc0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  attribution: 'CC0',
  url: 'https://example.test/good.mp3',
  foreign_landing_url: 'https://example.test/good',
  duration: 60_000,
  filesize: 1024,
  filetype: 'mp3',
  source: 'freesound',
  tags: [{ name: 'music' }, { name: 'piano' }, { name: 'cinematic' }, { name: 'loop' }],
}

const FIELD_RECORDING = {
  ...GOOD_TRACK,
  id: 'track-field',
  title: 'Rain on the street',
  tags: [{ name: 'rain' }, { name: 'street' }, { name: 'field-recording' }],
}

const GOOD = normalizeTrack(GOOD_TRACK)
const FIELD = normalizeTrack(FIELD_RECORDING)

function mockFetch({ track = GOOD_TRACK, audio = Buffer.from('fake-mp3-bytes') } = {}) {
  const calls = []
  const impl = async (url) => {
    calls.push(String(url))
    if (String(url).startsWith(OPENVERSE_AUDIO)) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ results: [track] }),
      }
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => String(audio.length) },
      arrayBuffer: async () => audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength),
    }
  }
  impl.calls = calls
  return impl
}

function makeProject() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-motion-music-'))
  // 隔离用户级 library，避免本机已有缓存影响断言。
  process.env.DSH_HOME = join(dir, '.dsh-home')
  return dir
}

test('music: 情绪推断与 Openverse 查询词', () => {
  assert.equal(detectMoods({ tone: ['平静'], subject: '为什么天空是蓝的' })[0], 'calm')
  assert.equal(detectMoods({ subject: '量子科技' })[0], 'tech')
  assert.equal(queryForMood('calm'), 'calm')
  assert.equal(queryForMood('documentary'), 'cinematic')
  assert.equal(queryForMood('unknown-mood'), 'unknown-mood')

  const url = new URL(searchUrl('calm'))
  assert.equal(url.origin + url.pathname, OPENVERSE_AUDIO)
  assert.equal(url.searchParams.get('license'), 'cc0')
  assert.equal(url.searchParams.get('source'), 'freesound')
  assert.equal(url.searchParams.get('q'), 'calm')
})

test('music: 硬过滤拒绝环境声/非 CC0/超长', () => {
  assert.equal(isUsableTrack(GOOD, { duration: 30 }), true)
  assert.equal(isUsableTrack(FIELD, { duration: 30 }), false)
  assert.equal(isUsableTrack({ ...GOOD, license: 'by' }, { duration: 30 }), false)
  assert.equal(isUsableTrack({ ...GOOD, duration: 400_000 }, { duration: 30 }), false)
  assert.equal(isUsableTrack({ ...GOOD, filetype: 'zip' }, { duration: 30 }), false)
  assert.equal(isUsableTrack({ ...GOOD, duration: 5_000 }, { duration: 30 }), false)
})

test('music: 打分偏向音乐/循环/长度，同分稳定', () => {
  const ctx = { moods: ['documentary'], duration: 30, seed: 'project-a' }
  const music = pickTrack([GOOD, FIELD], ctx)
  assert.equal(music.best.track.id, 'track-good')
  assert.ok(music.best.score > 0)
  assert.equal(music.usable, 1, '环境声必须被过滤掉')

  const again = pickTrack([GOOD, FIELD], ctx)
  assert.equal(again.best.track.id, music.best.track.id, '同一 ctx 必须稳定')
})

test('music: resolveAutoMusic 下载 + 快照，二次直接复用不再联网', async () => {
  const dir = makeProject()
  try {
    const brief = { tone: ['平静'], subject: '测试片' }
    const fetcher = mockFetch()
    const first = await resolveAutoMusic({ projectDir: dir, brief, duration: 30, fetchImpl: fetcher })
    assert.equal(first.ok, true)
    assert.equal(first.source, 'openverse')
    assert.equal(first.selection.id, 'track-good')
    assert.ok(existsSync(join(dir, first.file)), 'track 文件必须落到项目')

    const audioBytes = readFileSync(join(dir, first.file))
    assert.ok(audioBytes.length > 0)
    const selection = readSelection(dir)
    assert.equal(selection.sha256, first.selection.sha256)

    // 第二次：fetch 一旦被调用就失败，证明走的是快照。
    const second = await resolveAutoMusic({
      projectDir: dir,
      brief,
      duration: 30,
      fetchImpl: async () => {
        throw new Error('不应该联网')
      },
    })
    assert.equal(second.source, 'snapshot')
    assert.equal(second.selection.id, 'track-good')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('music: 拒绝非 http(s) 的下载地址', async () => {
  const dir = makeProject()
  try {
    await assert.rejects(
      downloadTrack({ url: 'file:///etc/passwd' }, join(dir, 'x.mp3')),
      /非法下载地址/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('music: 禁网且无快照时返回 ok:false，交给合成垫兜底', async () => {
  const dir = makeProject()
  try {
    const result = await resolveAutoMusic({
      projectDir: dir,
      brief: { subject: '测试片' },
      duration: 30,
      noNetwork: true,
    })
    assert.equal(result.ok, false)
    assert.equal(result.source, 'none')
    assert.ok(result.warnings.some((warning) => warning.includes('禁用网络')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('music: 检索失败/全被过滤时返回 ok:false 并带候选信息', async () => {
  const dir = makeProject()
  try {
    const result = await resolveAutoMusic({
      projectDir: dir,
      brief: { subject: '测试片' },
      duration: 30,
      fetchImpl: mockFetch({ track: FIELD_RECORDING }),
    })
    assert.equal(result.ok, false)
    assert.ok(result.warnings.some((warning) => warning.includes('没有通过过滤')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
