/**
 * dsh-motion v4 · 0.14.0 渲染/审计硬化回归测试。
 *
 * 覆盖四类曾经缺口（不依赖外部网络）：
 *   1. MOTION_FFMPEG / MOTION_FFPROBE 必须覆盖所有 ffmpeg/ffprobe 调用路径
 *      （stream / assemble / probe / doctor 一致）；用假可执行文件证明，不需要真 ffmpeg。
 *   2. 运行期离线约束：scene 页面只能访问回环静态服务与本地 scheme，
 *      外部 http(s)/ws(s) 请求在浏览器网络层失败（Chrome 可用时跑集成断言）。
 *   3. 审计硬化：本地 <script src>/<link href> 存在性、CSS transition/animation 确定性 warning。
 *   4. CodeQL 修复回归：check-docs 链接解析（ReDoS/HTML 清理）与 REVIEW.md 单元格转义。
 *
 * 纯 Node；Chrome 不可用时集成断言明确 skip，绝不伪造 pass。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { auditProject, auditScene } from '../lib/html/audit.js'
import { ffmpegBin as audioFfmpegBin, ffprobeBin as audioFfprobeBin } from '../scripts/lib/audio.mjs'
import { doctor } from '../lib/html/doctor.js'
import { _escapeCell } from '../lib/html/review.js'
import { findChrome, isAllowedNetworkUrl, normalizeAllowedOrigins, openBrowser } from '../v2/src/render/browser.mjs'
import { ffmpegBin, ffprobeBin } from '../v2/src/render/assemble.mjs'
import { startStaticServer } from '../v2/src/render/html.mjs'
import * as htmlRenderer from '../v2/src/render/html.mjs'
import { detectBlank, probeMp4 } from '../v2/src/render/probe.mjs'
import { _createJpegPipe } from '../v2/src/render/stream.mjs'
import { checkDocs } from '../scripts/check-docs.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ACCEPTANCE = join(ROOT, 'test', 'fixtures', 'acceptance')
const AUDIT_FIXTURES = join(ROOT, 'test', 'fixtures', 'audit-hardening')
const OFFLINE_FIXTURE = join(ROOT, 'test', 'fixtures', 'render-hardening', 'offline')

/* ------------------------------------------------------------------ *
 * helpers
 * ------------------------------------------------------------------ */

/** 临时改写环境变量；`undefined` 表示删除。 */
async function withEnv(patch, fn) {
  const saved = new Map()
  for (const [key, value] of Object.entries(patch)) {
    saved.set(key, process.env[key])
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    return await fn()
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

/** 写一个可执行的 /bin/sh 假二进制（用来代替真实 ffmpeg/ffprobe）。 */
function makeFakeBinary(dir, name, body) {
  const file = join(dir, name)
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

function tmpDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

function auditIssue(result, code) {
  return result.issues.find((item) => item.code === code)
}

/** 可以跑 /bin/sh 假二进制的平台（Windows 的 CI job 只跑 check+smoke，这里显式 skip）。 */
const shellScripts = process.platform !== 'win32'
const shellSkip = shellScripts ? false : 'Windows 没有 /bin/sh，跳过假 ffmpeg/ffprobe 回归'

const chromePath = (() => {
  try {
    return findChrome()
  } catch {
    return null
  }
})()
const chromeSkip = chromePath ? false : 'Chrome 不可用（未找到 Chrome/Chromium 或 MOTION_CHROME 无效），跳过运行期离线集成断言'
if (process.env.MOTION_REQUIRE_INTEGRATION === '1' && chromeSkip) {
  throw new Error(`MOTION_REQUIRE_INTEGRATION=1 要求 Chrome 可用：${chromeSkip}`)
}

/* ------------------------------------------------------------------ *
 * 1. MOTION_FFMPEG / MOTION_FFPROBE 覆盖所有调用路径
 * ------------------------------------------------------------------ */

test('binaries: MOTION_FFMPEG / MOTION_FFPROBE 覆盖默认 ffmpeg/ffprobe', async () => {
  await withEnv({ MOTION_FFMPEG: undefined, MOTION_FFPROBE: undefined }, () => {
    assert.equal(ffmpegBin(), 'ffmpeg')
    assert.equal(ffprobeBin(), 'ffprobe')
  })
  await withEnv({ MOTION_FFMPEG: '/opt/fake-ffmpeg', MOTION_FFPROBE: '/opt/fake-ffprobe' }, () => {
    assert.equal(ffmpegBin(), '/opt/fake-ffmpeg')
    assert.equal(ffprobeBin(), '/opt/fake-ffprobe')
  })
})

test('spawn: v2 渲染层不再硬编码 spawn("ffmpeg") / spawn("ffprobe")', () => {
  for (const rel of ['v2/src/render/stream.mjs', 'v2/src/render/assemble.mjs', 'v2/src/render/probe.mjs']) {
    const source = readFileSync(join(ROOT, rel), 'utf8')
    assert.ok(!/spawn\(\s*['"](?:ffmpeg|ffprobe)['"]/.test(source), `${rel} 仍绕过 ffmpegBin()/ffprobeBin()`)
  }
  const streamSource = readFileSync(join(ROOT, 'v2/src/render/stream.mjs'), 'utf8')
  assert.match(streamSource, /ffmpegBin\(\)/, 'stream.mjs 必须用 assemble.mjs 的 ffmpegBin()')
})

test('stream: JPEG→MP4 管道执行 MOTION_FFMPEG 指定的二进制（无需真 ffmpeg）', { skip: shellSkip }, async () => {
  const dir = tmpDir('dsh-motion-stream-bin-')
  try {
    const marker = join(dir, 'argv.txt')
    const outMp4 = join(dir, 'out.mp4')
    const fake = makeFakeBinary(dir, 'fake-ffmpeg-ok.sh', `printf '%s\\n' "$@" > '${marker}'\ncat > /dev/null\nexit 0`)
    await withEnv({ MOTION_FFMPEG: fake }, async () => {
      const pipe = _createJpegPipe(outMp4, { fps: 30, crf: 18 })
      await pipe.write(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
      await pipe.end()
    })
    const argv = readFileSync(marker, 'utf8').split('\n').filter(Boolean)
    assert.ok(argv.includes('image2pipe'), `参数缺少 image2pipe：${argv.join(' ')}`)
    assert.ok(argv.includes(outMp4), `参数缺少输出路径：${argv.join(' ')}`)
    assert.equal(argv[argv.indexOf('-framerate') + 1], '30')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('stream: MOTION_FFMPEG 二进制失败时把退出码带进错误（不静默回退 PATH）', { skip: shellSkip }, async () => {
  const dir = tmpDir('dsh-motion-stream-fail-')
  try {
    const fake = makeFakeBinary(dir, 'fake-ffmpeg-fail.sh', 'cat > /dev/null\nexit 3')
    await withEnv({ MOTION_FFMPEG: fake }, async () => {
      const pipe = _createJpegPipe(join(dir, 'out.mp4'), { fps: 30, crf: 18 })
      await pipe.write(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
      await assert.rejects(pipe.end(), /退出码 3/)
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('probe: ffprobe/ffmpeg 调用都走 MOTION_FFPROBE / MOTION_FFMPEG 覆盖（无需真二进制）', { skip: shellSkip }, async () => {
  const dir = tmpDir('dsh-motion-probe-bin-')
  try {
    const fakeVideo = join(dir, 'fake.mp4')
    writeFileSync(fakeVideo, Buffer.from('not a real mp4, probe is faked'))
    const probeMarker = join(dir, 'ffprobe-argv.txt')
    const fakeFfprobe = makeFakeBinary(dir, 'fake-ffprobe.sh', [
      `printf '%s\\n' "$@" > '${probeMarker}'`,
      `printf '%s' '{"streams":[{"codec_type":"video","codec_name":"h264","pix_fmt":"yuv420p","width":1920,"height":1080,"r_frame_rate":"30/1","avg_frame_rate":"30/1","nb_frames":"3","duration":"0.1"}],"format":{"duration":"0.1","bit_rate":"1000"}}'`,
      'exit 0',
    ].join('\n'))
    await withEnv({ MOTION_FFPROBE: fakeFfprobe }, async () => {
      const probe = await probeMp4(fakeVideo)
      assert.equal(probe.fps, 30)
      assert.equal(probe.frames, 3)
      assert.equal(probe.cfr, true)
      assert.equal(probe.width, 1920)
      assert.equal(probe.height, 1080)
    })
    assert.ok(readFileSync(probeMarker, 'utf8').includes(fakeVideo), 'ffprobe 没有收到被探测文件')

    const ffmpegMarker = join(dir, 'ffmpeg-argv.txt')
    const signalStats = [
      'frame:0 pts:0 pts_time:0',
      'lavfi.signalstats.YMIN=10',
      'lavfi.signalstats.YMAX=240',
      'lavfi.signalstats.YAVG=120',
      'frame:1 pts:1 pts_time:0.5',
      'lavfi.signalstats.YMIN=20',
      'lavfi.signalstats.YMAX=250',
      'lavfi.signalstats.YAVG=130',
    ].join('\\n')
    const fakeFfmpeg = makeFakeBinary(dir, 'fake-ffmpeg-blank.sh', [
      `printf '%s\\n' "$@" > '${ffmpegMarker}'`,
      `printf '${signalStats}\\n'`,
      'exit 0',
    ].join('\n'))
    await withEnv({ MOTION_FFMPEG: fakeFfmpeg }, async () => {
      const blank = await detectBlank(fakeVideo, { sampleFps: 4 })
      assert.equal(blank.sampledFrames, 2)
      assert.equal(blank.blankCount, 0)
      assert.equal(blank.firstFrameBlank, false)
    })
    const ffmpegArgv = readFileSync(ffmpegMarker, 'utf8')
    assert.ok(ffmpegArgv.includes('fps=4,signalstats,metadata=print:file=-'), ffmpegArgv)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('doctor: ffmpeg/ffprobe 检查与渲染用同一 env 覆盖真值（保持一致性）', { skip: shellSkip }, async () => {
  const dir = tmpDir('dsh-motion-doctor-bin-')
  try {
    const fakeFfmpeg = makeFakeBinary(dir, 'fake-ffmpeg.sh', 'echo "ffmpeg version 9.9.9-fake"\nexit 0')
    const fakeFfprobe = makeFakeBinary(dir, 'fake-ffprobe.sh', 'echo "ffprobe version 9.9.9-fake"\nexit 0')
    const resolved = await withEnv(
      { MOTION_FFMPEG: fakeFfmpeg, MOTION_FFPROBE: fakeFfprobe },
      async () => ({
        result: await doctor({ skipChromeVersion: true, skipFonts: true }),
        ffmpeg: ffmpegBin(),
        ffprobe: ffprobeBin(),
      }),
    )
    assert.equal(resolved.result.checks.ffmpeg.ok, true)
    assert.equal(resolved.result.checks.ffmpeg.bin, fakeFfmpeg)
    assert.equal(resolved.result.checks.ffmpeg.bin, resolved.ffmpeg, 'doctor 与 render 必须解析到同一个 ffmpeg')
    assert.equal(resolved.result.checks.ffprobe.bin, fakeFfprobe)
    assert.equal(resolved.result.checks.ffprobe.bin, resolved.ffprobe, 'doctor 与 render 必须解析到同一个 ffprobe')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/* ------------------------------------------------------------------ *
 * 2. 运行期离线约束：URL 白名单 + Chrome 集成
 * ------------------------------------------------------------------ */

test('offline: http(s) 只放行 render server 的精确 origin，ws 与其它回环端口一律拦截', () => {
  const allowedOrigins = ['http://127.0.0.1:8123']
  const allowed = [
    'http://127.0.0.1:8123/scenes/title/index.html',
    'http://127.0.0.1:8123/pixel.png?cache=1',
    'data:image/png;base64,AAAA',
    'blob:http://127.0.0.1:1/2b0e',
    'about:blank',
  ]
  const blocked = [
    // 其它回环 host / 端口不是「项目自己的服务」，不再放行
    'http://127.0.0.1:9999/admin',
    'http://localhost:8123/x',
    'http://[::1]:8123/x',
    'https://127.0.0.1:8123/x',
    // file: 不再放行：scene 由 render server 提供，不需要读本地文件
    'file:///tmp/scene.png',
    // ws(s) 一律拦截（WebSocket 还会在 init script 里直接禁用）
    'ws://127.0.0.1:8123/ws',
    'wss://127.0.0.1:8123/ws',
    'ws://127.0.0.1:9/ws',
    // 外部与伪装
    'https://example.com/evil.js',
    'http://sub.example.com/x',
    'http://127.0.0.1.evil.com/x',
    'http://127.0.0.1@evil.com/x',
    'http://user:pass@example.com/x',
    'wss://socket.example.com/ws',
    'ftp://127.0.0.1/x',
    'chrome://version',
    'not a url',
  ]
  for (const url of allowed) assert.equal(isAllowedNetworkUrl(url, allowedOrigins), true, `应放行：${url}`)
  for (const url of blocked) assert.equal(isAllowedNetworkUrl(url, allowedOrigins), false, `应拦截：${url}`)

  // fail closed：没有 allowedOrigins 时 http(s) 全部拦截；本地 scheme 里只放行 data/blob/about
  assert.equal(isAllowedNetworkUrl('http://127.0.0.1:8123/x'), false)
  assert.equal(isAllowedNetworkUrl('data:image/png;base64,AAAA'), true)
  assert.equal(isAllowedNetworkUrl('file:///tmp/scene.png'), false)

  // origin 归一化：同一 origin 的写法等价，非法值忽略
  assert.deepEqual(
    normalizeAllowedOrigins(['http://127.0.0.1:8123/', 'http://127.0.0.1:8123', 'not-a-url']),
    ['http://127.0.0.1:8123'],
  )
})

test('offline: 只放行本项目 origin；外部 fetch/导航、其它回环端口、WS/SW/Worker 全部被拦截', { skip: chromeSkip }, async () => {
  const server = await startStaticServer(OFFLINE_FIXTURE)
  const otherServer = await startStaticServer(OFFLINE_FIXTURE)
  const browser = await openBrowser({
    chrome: chromePath,
    width: 640,
    height: 360,
    timeoutMs: 20000,
    allowedOrigins: [server.url],
  })
  try {
    await browser.goto(`${server.url}/index.html`, { readyTimeoutMs: 10000 })
    const probe = await browser.evaluate('window.__probe')
    assert.ok(probe.external?.startsWith('blocked:'), `外部 fetch 应被拦截，实际：${probe.external}`)
    assert.equal(probe.loopback, 'ok:loopback-ok', '本项目静态资源应照常加载')
    assert.equal(probe.image, 'loaded', '本项目图片应照常加载')

    const externalAgain = await browser.evaluate(
      "fetch('http://example.org/render-hardening-blocked-2.json').then(() => 'allowed', (error) => `blocked:${error.name}`)",
      { awaitPromise: true },
    )
    assert.match(externalAgain, /^blocked:/, '外网请求必须持续被拦截')
    const loopbackAgain = await browser.evaluate(
      "fetch('loopback.txt').then((response) => response.text().then((text) => text.trim()))",
      { awaitPromise: true },
    )
    assert.equal(loopbackAgain, 'loopback-ok')

    // 其它回环 host/端口不是「项目自己的服务」：同样必须被拦截。
    const otherLoopback = await browser.evaluate(
      `fetch(${JSON.stringify(otherServer.url + '/loopback.txt')}).then(() => 'allowed', (error) => 'blocked:' + error.name)`,
      { awaitPromise: true },
    )
    assert.match(otherLoopback, /^blocked:/, `非本项目回环端口应被拦截，实际：${otherLoopback}`)

    // Fetch 覆盖不到的网络 API：在 init script 里直接抛 SecurityError。
    const apiProbe = await browser.evaluate(`(() => {
      const attempt = (fn) => { try { fn(); return 'allowed' } catch (error) { return 'blocked:' + error.name } }
      return {
        websocket: attempt(() => new WebSocket('ws://127.0.0.1:1/ws')),
        eventSource: attempt(() => new EventSource('http://127.0.0.1:1/events')),
        worker: attempt(() => new Worker(URL.createObjectURL(new Blob([''], { type: 'text/javascript' })))),
        sharedWorker: attempt(() => new SharedWorker(URL.createObjectURL(new Blob([''], { type: 'text/javascript' })))),
        sendBeacon: attempt(() => navigator.sendBeacon('http://example.org/beacon', 'x')),
        serviceWorker: attempt(() => navigator.serviceWorker.register('/sw.js')),
        webTransport: typeof WebTransport === 'function' ? attempt(() => new WebTransport('https://example.org/')) : 'unavailable',
        rtc: typeof RTCPeerConnection === 'function' ? attempt(() => new RTCPeerConnection()) : 'unavailable',
        webkitRtc: typeof webkitRTCPeerConnection === 'function' ? attempt(() => new webkitRTCPeerConnection()) : 'unavailable',
      }
    })()`)
    for (const [name, value] of Object.entries(apiProbe)) {
      if (value === 'unavailable') continue
      assert.equal(value, 'blocked:SecurityError', `${name} 必须在渲染沙箱里被禁用，实际：${value}`)
    }

    // render(t) 逐帧驱动不受网络约束影响。
    await browser.setTime(0.5)
    assert.equal(await browser.evaluate('window.__t'), 0.5)

    // 直接导航到外部站点也必须失败（主文档请求同样被拦）。
    const navigation = await browser
      .goto('http://example.net/render-hardening-blocked.html', { readyTimeoutMs: 700 })
      .then(() => null, (error) => error)
    assert.ok(navigation, '外部导航应失败，但 goto 成功了')

    const blocked = browser.blockedRequests()
    assert.ok(
      blocked.some((item) => item.url === 'http://example.com/render-hardening-blocked.json'),
      `拦截记录缺少外部 fetch：${JSON.stringify(blocked)}`,
    )
    assert.ok(
      blocked.some((item) => item.url === `${otherServer.url}/loopback.txt`),
      `拦截记录缺少非本项目回环请求：${JSON.stringify(blocked)}`,
    )
    assert.ok(blocked.some((item) => item.resourceType === 'Document'), '拦截记录缺少外部主文档导航')
    assert.ok(
      blocked.every((item) => !item.url.startsWith(`${server.url}/`)),
      '本项目 origin 的请求不应被拦截',
    )
  } finally {
    await browser.close().catch(() => {})
    await server.close().catch(() => {})
    await otherServer.close().catch(() => {})
  }
})

/* ------------------------------------------------------------------ *
 * 3. 审计硬化：本地资源存在性 + CSS 墙钟动画
 * ------------------------------------------------------------------ */

test('audit: 缺失本地 <script src> → scene.script.missing（error）', () => {
  const result = auditScene(join(AUDIT_FIXTURES, 'missing-script', 'index.html'))
  assert.equal(result.errorCount, 1)
  assert.equal(result.ok, false)
  const issue = auditIssue(result, 'scene.script.missing')
  assert.ok(issue, `缺少 scene.script.missing：${result.issues.map((item) => item.code).join(',')}`)
  assert.equal(issue.severity, 'error')
  assert.match(issue.message, /本地 <script src> 不存在：missing-local-script\.js/)
  assert.equal(issue.line, 10)
})

test('audit: 缺失本地 stylesheet → scene.stylesheet.missing（warning，不阻塞）', () => {
  const result = auditScene(join(AUDIT_FIXTURES, 'missing-stylesheet', 'index.html'))
  assert.equal(result.errorCount, 0)
  assert.equal(result.ok, true)
  const issue = auditIssue(result, 'scene.stylesheet.missing')
  assert.ok(issue, '缺少 scene.stylesheet.missing')
  assert.equal(issue.severity, 'warning')
  assert.match(issue.message, /本地 <link> 样式表不存在：\.\/styles\/missing\.css/)
  assert.equal(issue.line, 7)
})

test('audit: CSS transition:/animation: → scene.css-animation（warning）', () => {
  const result = auditScene(join(AUDIT_FIXTURES, 'css-animation', 'index.html'))
  assert.equal(result.errorCount, 0)
  assert.equal(result.ok, true)
  const issue = auditIssue(result, 'scene.css-animation')
  assert.ok(issue, '缺少 scene.css-animation')
  assert.equal(issue.severity, 'warning')
  assert.match(issue.message, /window\.render\(t\) 驱动运动/)
  assert.match(issue.message, /transition:\/animation:/)
  assert.equal(issue.line, 11)
})

test('audit: 本地资源真实存在时不误报；注释里的缺失引用不算', async () => {
  const clean = auditScene(join(AUDIT_FIXTURES, 'local-assets', 'index.html'))
  assert.equal(clean.errorCount, 0, clean.issues.map((item) => item.message).join('；'))
  assert.equal(clean.warningCount, 0, clean.issues.map((item) => item.message).join('；'))

  const dir = tmpDir('dsh-motion-audit-comment-')
  try {
    const file = join(dir, 'index.html')
    writeFileSync(file, [
      '<!doctype html>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=1920, height=1080">',
      '<!-- <script src="only-in-comment.js"></script> -->',
      '<!-- <link rel="stylesheet" href="also-only-in-comment.css"> -->',
      '<script>window.render = function render() {}; window.__ready = true;</script>',
    ].join('\n'))
    const result = auditScene(file)
    assert.equal(auditIssue(result, 'scene.script.missing'), undefined)
    assert.equal(auditIssue(result, 'scene.stylesheet.missing'), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audit: 外部 URL / data: / about: / blob: / #锚点 / 协议相对 不当作本地文件检查', async () => {
  const dir = tmpDir('dsh-motion-audit-skip-')
  try {
    const file = join(dir, 'index.html')
    writeFileSync(file, [
      '<!doctype html>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=1920, height=1080">',
      '<link rel="stylesheet" href="https://fonts.example.com/remote.css">',
      '<link rel="stylesheet" href="//cdn.example.com/remote.css">',
      '<link rel="stylesheet" href="data:text/css,body%7Bcolor:red%7D">',
      '<link rel="stylesheet" href="about:blank">',
      '<link rel="stylesheet" href="blob:http://127.0.0.1:1/uuid">',
      '<link rel="stylesheet" href="#inline">',
      '<script src="https://example.com/remote.js"></script>',
      '<script src="//cdn.example.com/remote.js"></script>',
      '<script src="data:text/javascript,void%200"></script>',
      '<script src="about:blank"></script>',
      '<script src="#hash-only"></script>',
      '<script>window.render = function render() {}; window.__ready = true;</script>',
    ].join('\n'))
    const result = auditScene(file)
    assert.equal(auditIssue(result, 'scene.script.missing'), undefined)
    assert.equal(auditIssue(result, 'scene.stylesheet.missing'), undefined)
    // 既有语义保留：http(s) 外链脚本仍然是 scene.contract error。
    assert.ok(result.issues.some((item) => item.code === 'scene.contract' && item.severity === 'error'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audit: 给了 rootDir 时按项目根目录解析 /根相对资源', async () => {
  const dir = tmpDir('dsh-motion-audit-root-')
  try {
    const sceneFile = join(dir, 'scenes', 'a', 'index.html')
    const scriptFile = join(dir, 'assets', 'app.js')
    mkdirSync(join(dir, 'scenes', 'a'), { recursive: true })
    writeFileSync(join(dir, 'scenes', 'a', 'index.html'), '<!doctype html>'
      + '<meta charset="utf-8"><meta name="viewport" content="width=1920, height=1080">'
      + '<script src="/assets/app.js"></script>'
      + '<script>window.render = function render() {}; window.__ready = true;</script>')
    const missing = auditScene(sceneFile, { rootDir: dir })
    assert.ok(auditIssue(missing, 'scene.script.missing'), '项目根目录缺文件时也应报错')
    assert.match(auditIssue(missing, 'scene.script.missing').message, /相对项目根目录解析为/)
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(scriptFile, 'window.__rootAsset = true;\n')
    const present = auditScene(sceneFile, { rootDir: dir })
    assert.equal(auditIssue(present, 'scene.script.missing'), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audit: acceptance fixtures 仍为 0 error / 0 warning（既有码/语义未变）', () => {
  for (const slug of ['sky-blue', 'matrix']) {
    const report = auditProject(join(ACCEPTANCE, slug))
    const labels = report.issues.map((item) => `${item.scene}: ${item.message}`).join('；')
    assert.equal(report.errorCount, 0, `${slug} audit error：${labels}`)
    assert.equal(report.warningCount, 0, `${slug} audit warning：${labels}`)
  }
})

/* ------------------------------------------------------------------ *
 * 4. CodeQL 修复回归：check-docs 链接解析 / REVIEW 单元格转义
 * ------------------------------------------------------------------ */

test('check-docs: 本地链接/锚点/引用式链接行为正确，代码围栏不误报', async () => {
  const dir = tmpDir('dsh-motion-checkdocs-')
  try {
    mkdirSync(join(dir, 'docs'), { recursive: true })
    writeFileSync(join(dir, 'docs', 'a.md'), '# A\n\n## Details\n')
    writeFileSync(join(dir, 'README.md'), [
      '# Top',
      '',
      '## Install Guide',
      '',
      '- [local](docs/a.md)',
      '- [anchor](#install-guide)',
      '- [missing anchor](#nope)',
      '- [missing file](docs/missing.md)',
      '- [ref link][ref-id]',
      '',
      '```',
      '[fenced broken](does-not-exist.md)',
      '```',
      '',
      '[ref-id]: docs/a.md',
      '',
    ].join('\n'))
    const result = checkDocs(dir)
    assert.equal(result.scanned, 2, JSON.stringify(result))
    const reasons = result.failures.map((failure) => `${failure.href} :: ${failure.reason}`)
    assert.deepEqual(reasons, [
      '#nope :: missing heading anchor "#nope"',
      'docs/missing.md :: target not found: docs/missing.md',
    ], reasons.join('\n'))
    assert.equal(result.linksChecked, 5)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('check-docs: 病态长转义/长链接输入线性完成（ReDoS 回归）', async () => {
  const dir = tmpDir('dsh-motion-checkdocs-redos-')
  try {
    const escaped = `[${'\\a'.repeat(40000)}](target.md "title")`
    const longRef = `[${'x'.repeat(40000)}][${'y'.repeat(40000)}]`
    writeFileSync(join(dir, 'README.md'), `# t\n\n${escaped}\n${longRef}\n`)
    const started = process.hrtime.bigint()
    const result = checkDocs(dir)
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6
    assert.equal(result.scanned, 1)
    assert.ok(elapsedMs < 5000, `check-docs 病态输入耗时 ${elapsedMs.toFixed(1)}ms，疑似回溯放大`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('review: REVIEW.md 表格转义先转义反斜杠，再处理竖线/换行/HTML', () => {
  assert.equal(_escapeCell('a\\b|c'), 'a\\\\b\\|c')
  assert.equal(_escapeCell('line1\nline2\r\nline3'), 'line1 line2 line3')
  assert.equal(_escapeCell('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;')
  // 生成代码里的 `\\|` 不能变成「转义后的反斜杠 + 裸竖线」导致表格错列。
  assert.equal(_escapeCell('x\\\\|y'), 'x\\\\\\\\\\|y')
})

/* ------------------------------------------------------------------ *
 * 5. 死渲染器删除回归（v2/src/render/html.mjs 只保留静态服务）
 * ------------------------------------------------------------------ */

test('v2 renderer: 死渲染器 export 已删除，startStaticServer 仍可用', () => {
  assert.equal(typeof htmlRenderer.startStaticServer, 'function')
  for (const removed of ['renderHtmlProject', 'planRenderJobs', 'readProjectFiles', 'resolutionForAspect']) {
    assert.equal(htmlRenderer[removed], undefined, `死代码 export 应已删除：${removed}`)
  }
})

test('v2 renderer: startStaticServer 只在回环上提供文件并可关闭', async () => {
  const server = await startStaticServer(OFFLINE_FIXTURE)
  try {
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+$/)
    const response = await fetch(`${server.url}/loopback.txt`)
    assert.equal(response.status, 200)
    assert.equal((await response.text()).trim(), 'loopback-ok')
    const missing = await fetch(`${server.url}/not-found.txt`)
    assert.equal(missing.status, 404)
  } finally {
    await server.close()
  }
})

/* ------------------------------------------------------------------ *
 * 6. 音频/混音路径同样支持二进制覆盖（不依赖 PATH 里的裸命令）
 * ------------------------------------------------------------------ */

test('audio: MOTION_FFMPEG / MOTION_FFPROBE 覆盖 scripts 音频与混音路径', async () => {
  await withEnv({ MOTION_FFMPEG: undefined, MOTION_FFPROBE: undefined }, () => {
    assert.equal(audioFfmpegBin(), 'ffmpeg')
    assert.equal(audioFfprobeBin(), 'ffprobe')
  })
  await withEnv({ MOTION_FFMPEG: '/opt/custom/ffmpeg', MOTION_FFPROBE: '/opt/custom/ffprobe' }, () => {
    assert.equal(audioFfmpegBin(), '/opt/custom/ffmpeg')
    assert.equal(audioFfprobeBin(), '/opt/custom/ffprobe')
  })
})

test('audio: JS/Python 音频脚本不再硬编码 ffmpeg/ffprobe 命令', () => {
  const jsFiles = [
    'scripts/mix.mjs',
    'scripts/narrate.mjs',
    'scripts/lib/audio.mjs',
    'scripts/lib/sfx.mjs',
  ]
  for (const rel of jsFiles) {
    const source = readFileSync(join(ROOT, rel), 'utf8')
    assert.ok(!/run\(\s*['"](?:ffmpeg|ffprobe)['"]/.test(source), `${rel} 仍用裸命令`)
    assert.ok(!/spawn\(\s*['"](?:ffmpeg|ffprobe)['"]/.test(source), `${rel} 仍用裸命令`)
  }
  const pythonExpectations = [
    ['scripts/lib/mix_audio.py', 'MOTION_FFMPEG'],
    ['scripts/lib/tts_edge.py', 'MOTION_FFPROBE'],
  ]
  for (const [rel, envName] of pythonExpectations) {
    const source = readFileSync(join(ROOT, rel), 'utf8')
    assert.ok(source.includes(envName), `${rel} 必须读取 ${envName}`)
  }
  for (const rel of ['scripts/mix.mjs', 'scripts/narrate.mjs', 'scripts/lib/sfx.mjs']) {
    const source = readFileSync(join(ROOT, rel), 'utf8')
    assert.match(source, /(?:ffmpegBin|ffprobeBin)\(\)/, `${rel} 必须使用 ffmpegBin()/ffprobeBin()`)
  }
})
