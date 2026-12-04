import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { loadLemoLibrary, resolveLemo, searchLemo } from '../src/lemo-library.mjs'
import { renderLemoDemo } from '../src/render/lemo-demo.mjs'

const ROOT = new URL('../..', import.meta.url).pathname
const V2 = join(ROOT, 'v2')
const emptyCache = mkdtempSync(join(tmpdir(), 'dsh-lemo-cache-'))
process.env.DSH_MOTION_LEMO_CACHE = emptyCache

test('Lemo 索引：99 styles / 仓库不存 demo / schema', () => {
  const lib = loadLemoLibrary(V2, { cacheRoot: emptyCache })
  assert.equal(lib.schema, 1)
  assert.equal(lib.items.length, 99)
  assert.equal(lib.cached.length, 0)
  assert.ok(lib.items.every((item) => item.id.startsWith('lemo/')))
  assert.ok(lib.items.every((item) => item.demoEntry.endsWith('/demo/index.html')))
  assert.ok(!existsSync(join(V2, 'library/lemo/blueprint')), 'demo 不应存仓库')
})

test('搜索：blueprint 命中；未缓存不默认', () => {
  const result = searchLemo('blueprint', { root: V2, cacheRoot: emptyCache })
  assert.equal(result.needsInput, false)
  assert.ok(result.results.some((item) => item.slug === 'blueprint' && !item.cached))
  assert.throws(() => resolveLemo('blueprint', { root: V2, cacheRoot: emptyCache }), /fetch|未缓存/)
})

test('CLI：list/search 无默认、render 缺 slug 用法错误', () => {
  const run = (args) => spawnSync(process.execPath, ['v2/bin/video.mjs', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, DSH_MOTION_LEMO_CACHE: emptyCache },
  })
  const list = run(['list', '--json'])
  assert.equal(list.status, 0, list.stderr)
  assert.equal(JSON.parse(list.stdout).count, 99)
  const search = run(['search', 'art-deco', '--json'])
  assert.equal(search.status, 0, search.stderr)
  assert.ok(JSON.parse(search.stdout).results.some((item) => item.slug === 'art-deco'))
  const missing = run(['render'])
  assert.notEqual(missing.status, 0)
})

test('真实 adapter：本地 mini demo 渲染 3 帧（Chrome 可用时）', async (t) => {
  const { findChrome } = await import('../src/render/browser.mjs')
  const chrome = findChrome()
  if (!chrome) {
    t.skip('未找到 Chrome / Playwright headless shell；不伪造渲染通过')
    return
  }
  const out = join(emptyCache, 'mini-out')
  const result = await renderLemoDemo(join(V2, 'test/fixtures/lemo/mini-demo/demo'), {
    outDir: out,
    duration: 1,
    frames: 3,
    fps: 30,
    chrome,
  })
  assert.equal(result.ok, true)
  assert.equal(result.frames, 3)
  assert.equal(result.probe.frames, 3)
  assert.equal(result.probe.cfr, true)
  assert.ok(existsSync(result.mp4))
})

test.after(() => rmSync(emptyCache, { recursive: true, force: true }))
