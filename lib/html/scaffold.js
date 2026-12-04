/**
 * v4 项目脚手架：创建 brief/storyboard/plan/scenes + 一个可渲染的 title scene。
 * 旧 Python/manimgx 项目脚手架已删除；这是 v4 HTML/Canvas 结构。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { MotionError } from './errors.js'
import { resolveProjectPath } from './project.js'

function safeSlug(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff-]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled'
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function sceneHtml(title, width, height) {
  const text = JSON.stringify(title)
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=1920, initial-scale=1" />
<style>
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #0b1020; }
  canvas { display: block; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>
<canvas id="stage" width="${width}" height="${height}"></canvas>
<script>
  const canvas = document.getElementById('stage')
  const ctx = canvas.getContext('2d')
  const title = ${text}
  window.render = (t) => {
    const enter = Math.min(1, t / 0.8)
    ctx.fillStyle = '#0b1020'
    ctx.fillRect(0, 0, ${width}, ${height})
    ctx.globalAlpha = enter
    ctx.fillStyle = '#f5f5f5'
    ctx.font = '600 128px "PingFang SC", "Noto Sans CJK SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(title, ${width / 2}, ${height / 2})
    ctx.globalAlpha = 1
  }
  window.render(0)
  window.__ready = true
</script>
</body>
</html>
`
}

export function createProject(project, options = {}) {
  const location = resolveProjectPath(project, { workspace: options.workspace, mustExist: false })
  const dir = location.dir
  if (existsSync(dir) && options.force !== true) {
    throw new MotionError('project.exists', `项目目录已存在：${dir}`, { hint: '换一个 slug，或显式 force:true 覆盖。' })
  }
  const title = String(options.title ?? '新动画').trim() || '新动画'
  const slug = safeSlug(options.slug ?? location.name ?? title)
  const duration = Number.isFinite(Number(options.duration)) ? Math.max(4, Math.min(600, Math.round(Number(options.duration)))) : 15
  const fps = Number.isFinite(Number(options.fps)) ? Math.max(1, Math.min(120, Math.round(Number(options.fps)))) : 30
  const aspect = options.aspect === '9:16' || options.aspect === '1:1' ? options.aspect : '16:9'
  const width = aspect === '9:16' ? 1080 : aspect === '1:1' ? 1080 : 1920
  const height = aspect === '9:16' ? 1920 : 1080

  mkdirSync(join(dir, 'scenes', 'title'), { recursive: true })
  mkdirSync(join(dir, 'assets'), { recursive: true })
  mkdirSync(join(dir, 'out'), { recursive: true })
  mkdirSync(join(dir, 'audio'), { recursive: true })

  const brief = {
    schema: 1,
    id: slug,
    subject: title,
    contentType: 'science-explainer',
    audience: 'general',
    language: 'zh',
    duration,
    fps,
    aspect,
  }
  const plan = {
    schema: 1,
    duration,
    fps,
    aspect,
    scenes: [{ id: 'title', role: 'title', start: 0, duration }],
  }
  const scenes = [{ id: 'title', role: 'title', source: 'scenes/title/index.html', start: 0, duration }]
  const storyboard = {
    schema: 1,
    title,
    design: {
      colors: { ground: '#0b1020', ink: '#f5f5f5', accent: '#f2c94c' },
      typography: { display: '"PingFang SC", "Noto Sans CJK SC", sans-serif', body: '"PingFang SC", "Noto Sans CJK SC", sans-serif' },
      motion: ['fade-in'],
    },
    scenes: [{ id: 'title', role: 'title', purpose: '开场标题', content: [title] }],
  }

  writeFileSync(join(dir, 'brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  writeFileSync(join(dir, 'plan.json'), `${JSON.stringify(plan, null, 2)}\n`)
  writeFileSync(join(dir, 'scenes.json'), `${JSON.stringify(scenes, null, 2)}\n`)
  writeFileSync(join(dir, 'storyboard.json'), `${JSON.stringify(storyboard, null, 2)}\n`)
  writeFileSync(join(dir, 'scenes', 'title', 'index.html'), sceneHtml(title, width, height))
  const narration = {
    title,
    provider: process.platform === 'darwin' ? 'say' : 'edge',
    voice: process.platform === 'darwin' ? 'Tingting' : 'zh-CN-XiaoxiaoNeural',
    rate: process.platform === 'darwin' ? 210 : '+0%',
    duration,
    lines: [{ id: 1, start: 0, text: title }],
  }
  writeFileSync(join(dir, 'narration.json'), `${JSON.stringify(narration, null, 2)}\n`)
  writeFileSync(join(dir, 'DESIGN.md'), `# ${title} · 视觉契约\n\n## 色板\n\n- ground: #0b1020\n- ink: #f5f5f5\n- accent: #f2c94c\n\n## 字号\n\n- display: 128px（标题）\n- body: 36px（正文）\n\n## 动效\n\n- fade-in（入场）\n`)
  writeFileSync(join(dir, 'README.md'), `# ${title}\n\nv4 HTML/Canvas 项目骨架。先跑需求门禁，再改 scenes/title/index.html。\n\n- 画幅：${width}×${height}\n- 时长：${duration}s @ ${fps}fps\n`)
  return {
    ok: true,
    project: location.name,
    dir,
    slug,
    title,
    duration,
    fps,
    aspect,
    files: ['brief.json', 'plan.json', 'scenes.json', 'storyboard.json', 'narration.json', 'DESIGN.md', 'README.md', 'scenes/title/index.html'],
  }
}
