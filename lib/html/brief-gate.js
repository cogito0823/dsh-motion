/**
 * v4 需求门禁：固定七题 + APPROVALS.json 硬门。
 *
 * 恢复自 v0.10.x 的 plan-questions/approvals 语义：
 *   - 题目和顺序固定，不按关键词增删；
 *   - 每题给出推断默认项，但必须显式落账；
 *   - 未 approved 的项目，motion_html_frames / motion_html_render 拒绝执行。
 *
 * v4 没有音轨：delivery 只区分静音成片/先出帧，narration 不提供；
 * 字幕只支持烧录进 scene（captions: burned-in），不生成独立字幕轨。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { MotionError } from './errors.js'
import { searchLibrary } from './library.js'
import { resolveProjectPath } from './project.js'

export const APPROVALS_FILE = 'APPROVALS.json'
export const QUESTION_IDS = ['audience', 'style', 'delivery', 'duration', 'aspect', 'fps', 'captions']
export const REQUIRED_FIELDS = ['audience', 'style', 'delivery', 'durationSec', 'aspect', 'aspectKey', 'fps', 'captions']

const AUDIENCES = [
  { value: 'high', label: '高中', description: '保留公式，控制推导密度；默认按课标。' },
  { value: 'university', label: '大学 · 专业', description: '可以直接上定义、证明、矩阵；信息密度更高。' },
  { value: 'general', label: '大众科普', description: '少符号、多比喻；先讲清“它有什么用”。' },
  { value: 'kids', label: '儿童 · 启蒙', description: '几乎不用符号，只留直觉和画面。' },
]

const DELIVERY = [
  { value: 'silent', label: '静音成片', description: 'v4 默认：只出 MP4，没有音轨；画面文字负责信息。' },
  { value: 'frames', label: '先出帧', description: '只出 PNG 预览，不渲染 MP4；确认画面后再改成静音成片。' },
]

const DURATIONS = [15, 30, 60, 120, 180, 300, 600]
const ASPECTS = [
  { value: '1920x1080', aspect: '16:9', label: '16:9 横屏 · 1920×1080', description: '课件/网页/B站；最常用。' },
  { value: '1080x1920', aspect: '9:16', label: '9:16 竖屏 · 1080×1920', description: '抖音/Reels/Shorts。' },
  { value: '1080x1080', aspect: '1:1', label: '1:1 方屏 · 1080×1080', description: '信息流/方图/封面。' },
]
const FPS = [30, 24, 25, 60, 50]
const CAPTIONS = [
  { value: 'burned-in', label: '烧录字幕（画面文字）', description: '字幕作为 scene 内文字直接渲染；v4 没有独立字幕轨。' },
  { value: 'none', label: '无字幕', description: '画面只保留标题/标签；不额外上字幕。' },
]

function first(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '')
}

function explicitDuration(text) {
  const match = /(\d+(?:\.\d+)?)\s*(秒|s\b|sec|分钟|min)/i.exec(text)
  if (!match) return null
  const n = Number(match[1])
  const sec = /分钟|min/i.test(match[2]) ? Math.round(n * 60) : Math.round(n)
  return DURATIONS.includes(sec) ? sec : Math.min(600, Math.max(4, sec))
}

function explicitAspect(text) {
  if (/竖屏|抖音|reels|shorts|手机/i.test(text)) return ASPECTS[1]
  if (/方屏|方图|1:1|朋友圈/i.test(text)) return ASPECTS[2]
  if (/横屏|16:9|b站|bilibili|youtube|课件/i.test(text)) return ASPECTS[0]
  return null
}

function styleOptions(briefText) {
  let results = []
  try {
    const found = searchLibrary(briefText || 'science explainer', { limit: 3 })
    results = Array.isArray(found.results) ? found.results : []
  } catch {
    results = []
  }
  const options = results.map((item) => ({
    value: item.id ?? `lemo/${item.slug}`,
    label: item.nameZh ? `${item.nameZh} · ${item.name}` : (item.name ?? item.slug),
    description: `${item.category ?? 'Lemo'}${item.demoTitle ? `；demo: ${item.demoTitle}` : ''}。只借风格语法，不复制 demo 内容。`,
  }))
  if (options.length === 0) {
    options.push(
      { value: 'lemo/blueprint', label: '蓝图 · Blueprint', description: '工程制图语法；线条/标注/单色。' },
      { value: 'lemo/ascii-crt', label: 'ASCII CRT', description: '终端/字符网格语法。' },
      { value: 'lemo/art-deco', label: 'Art Deco', description: '几何装饰/强对称语法。' },
    )
  }
  return options
}

/** 固定七题：顺序 = 受众 → 风格 → 交付 → 时长 → 画幅 → 帧率 → 字幕。 */
export function buildBriefQuestions(briefText = '') {
  const text = String(briefText ?? '')
  const aspect = explicitAspect(text) ?? ASPECTS[0]
  const duration = explicitDuration(text) ?? 60
  const captionDefault = /字幕|caption|subtitles?/i.test(text) ? 'burned-in' : 'none'
  const captions = CAPTIONS.slice().sort((a, b) => (a.value === captionDefault ? -1 : b.value === captionDefault ? 1 : 0))
  return [
    {
      id: 'audience',
      header: '观众水平',
      question: '这条片给谁看？它决定符号密度和推导长度。',
      options: AUDIENCES.map((item, index) => ({ ...item, label: index === 0 ? `${item.label}（推荐）` : item.label })),
    },
    {
      id: 'style',
      header: '风格',
      question: '选一个 Lemo 风格参考？只借语法，不复制 demo 内容。',
      options: styleOptions(text).map((item, index) => ({ ...item, label: index === 0 ? `${item.label}（推荐）` : item.label })),
    },
    {
      id: 'delivery',
      header: '交付',
      question: '这次做到哪一步？',
      options: DELIVERY.map((item, index) => ({ ...item, label: index === 0 ? `${item.label}（推荐）` : item.label })),
    },
    {
      id: 'duration',
      header: '时长',
      question: '这条片子多长？先定时长，帧数预算才算得出来。',
      options: DURATIONS.map((sec) => ({
        value: `${sec}s`,
        label: sec === duration ? `${sec} 秒（推荐）` : `${sec} 秒`,
        description: `约 ${sec * 30} 帧 @30fps${sec > 120 ? '；建议按 chapter 分段渲染。' : ''}`,
      })),
    },
    {
      id: 'aspect',
      header: '画幅',
      question: '横屏、竖屏还是方屏？像素一并定下来。',
      options: ASPECTS.map((item) => ({
        value: item.value,
        label: item.value === aspect.value ? `${item.label}（推荐）` : item.label,
        description: item.description,
      })),
    },
    {
      id: 'fps',
      header: '帧率',
      question: '成片帧率？科普/网页默认 30。',
      options: FPS.map((value, index) => ({
        value: String(value),
        label: `${value} fps${value === 30 ? '（推荐）' : ''}`,
        description: value === 30 ? '网络交付通行值。' : '整数帧率，避免 CFR 检查出问题。',
      })),
    },
    {
      id: 'captions',
      header: '字幕',
      question: '字幕怎么处理？v4 没有音频/独立字幕轨，只能烧录画面文字。',
      options: captions.map((item, index) => ({ ...item, label: index === 0 ? `${item.label}（推荐）` : item.label })),
    },
  ]
}

/** 把用户答案落成可写入账本的 brief。 */
export function briefFromAnswers(answers = {}) {
  const aspect = ASPECTS.find((item) => item.value === answers.aspect || item.aspect === answers.aspect) ?? ASPECTS[0]
  const durationSec = Number(String(answers.duration ?? '60s').replace(/[^\d.]/g, '')) || 60
  const fps = Number(String(answers.fps ?? '30').replace(/[^\d.]/g, '')) || 30
  return {
    audience: first(answers.audience, 'general'),
    style: first(answers.style, 'lemo/blueprint'),
    delivery: first(answers.delivery, 'silent'),
    duration: `${durationSec}s`,
    durationSec,
    aspect: aspect.value,
    aspectKey: aspect.aspect,
    fps: `${fps}fps`,
    fpsValue: fps,
    captions: first(answers.captions, 'burned-in'),
  }
}

export function missingApprovalFields(brief) {
  if (!brief || typeof brief !== 'object') return [...REQUIRED_FIELDS]
  return REQUIRED_FIELDS.filter((key) => brief[key] === undefined || brief[key] === null || brief[key] === '')
}

export function briefHashOf(brief) {
  return createHash('sha256').update(JSON.stringify(brief ?? {})).digest('hex')
}

export function approvalsPath(projectDir) {
  return join(projectDir, APPROVALS_FILE)
}

export function readApprovals(projectDir) {
  const path = approvalsPath(projectDir)
  if (!existsSync(path)) return { status: 'missing', path: null, file: null, brief: null }
  let data
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    return { status: 'invalid', path, file: null, brief: null, error: error.message }
  }
  const brief = data?.stages?.requirements?.brief ?? data?.brief ?? null
  const missing = missingApprovalFields(brief)
  const approved = data?.stages?.requirements?.status === 'approved' && missing.length === 0
  return { status: approved ? 'approved' : (missing.length ? 'incomplete' : 'invalid'), path, file: data, brief, missing }
}

export function writeApprovals(projectDir, { brief, answers = {}, briefText = '' } = {}) {
  const finalBrief = briefFromAnswers({ ...answers, ...(brief ?? {}) })
  const missing = missingApprovalFields(finalBrief)
  if (missing.length) {
    throw new MotionError('approval.required', `需求还没确认：缺 ${missing.join(', ')}`, {
      details: { missing, questions: buildBriefQuestions(briefText) },
    })
  }
  mkdirSync(projectDir, { recursive: true })
  const path = approvalsPath(projectDir)
  const data = {
    schema: 1,
    projectId: basename(projectDir),
    stages: {
      requirements: {
        status: 'approved',
        approvedAt: new Date().toISOString(),
        briefText: String(briefText ?? ''),
        answers,
        brief: finalBrief,
        briefHash: briefHashOf(finalBrief),
      },
    },
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`)
  return { path, brief: finalBrief, data }
}

export function requireApproval(project, options = {}) {
  const location = resolveProjectPath(project, { ...options, mustExist: false })
  const approval = readApprovals(location.dir)
  if (approval.status !== 'approved') {
    throw new MotionError('approval.required', `项目 "${location.name}" 还没有确认需求门禁（7 题）`, {
      hint: '先调 motion_brief_questions，把答案交给用户确认，再调 motion_brief_approve；未确认不得出帧/渲染。',
      details: { project: location.name, dir: location.dir, status: approval.status, missing: approval.missing ?? [] },
    })
  }
  return { ...location, approval }
}
