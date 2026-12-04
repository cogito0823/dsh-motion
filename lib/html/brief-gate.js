/**
 * v4 需求门禁：固定七题 + 分阶段 APPROVALS.json 硬门。
 *
 * 语义恢复自 v0.10.x 的 scripts/plan-questions.mjs + lib/approvals.js +
 * scripts/approvals.mjs，并适配 v4：
 *   - 七题固定：受众 → 风格 → 交付 → 时长 → 画幅 → 帧率 → 旁白；
 *   - 分阶段：requirements → script/storyboard/look/... → start；
 *   - requirements / start 需要 confirmation（ask_user_question id）；
 *   - 需求变更会把下游阶段重置为 pending；
 *   - APPROVALS.json 记录 briefHash，手改 brief 会被判 tampered；
 *   - 拒绝/绕过/放行写 <project>/.dsh-motion/approvals.jsonl。
 *
 * v4 当前只有静音成片/烧录字幕，没有音频轨；delivery=narrated 会被渲染层拒绝，
 * 但门禁仍保留该选项以兼容旧账本与未来音频管线。
 */
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { MotionError } from './errors.js'
import { searchLibrary } from './library.js'
import { resolveProjectPath } from './project.js'

export const APPROVALS_FILE = 'APPROVALS.json'
export const QUESTION_IDS = ['audience', 'style', 'delivery', 'duration', 'aspect', 'fps', 'narration']
export const DELIVERY_MODES = ['frames', 'silent', 'narrated']
export const FPS_CHOICES = [24, 25, 30, 50, 60]

const AUDIENCES = [
  { value: 'high', label: '高中', description: '保留公式，控制推导密度；默认按课标。' },
  { value: 'university', label: '大学 · 专业', description: '可以直接上定义、证明、矩阵；信息密度更高。' },
  { value: 'general', label: '大众科普', description: '少符号、多比喻；先讲清“它有什么用”。' },
  { value: 'kids', label: '儿童 · 启蒙', description: '几乎不用符号，只留直觉和画面。' },
]

const DELIVERY = {
  narrated: { label: '旁白 + 字幕', description: '需要音频管线；v4 当前未接入，选它会被渲染层拒绝，只作为未来兼容。' },
  silent: { label: '静音 mp4', description: 'v4 默认：无音轨；画面文字承担信息。' },
  frames: { label: '先出帧', description: '只出 PNG 看版式，不生成 MP4；帧率记 N/A。' },
}

const ASPECTS = [
  { value: '1920x1080', aspect: '16:9', label: '16:9 横屏 · 1920×1080', description: '课件/网页/B站；最常用。' },
  { value: '3840x2160', aspect: '16:9', label: '16:9 横屏 · 3840×2160（4K）', description: '投屏/电视/二次裁切；渲染量约 1080p 四倍。' },
  { value: '1080x1920', aspect: '9:16', label: '9:16 竖屏 · 1080×1920', description: '抖音/Reels/Shorts；字幕抬进安全区。' },
  { value: '1080x1080', aspect: '1:1', label: '1:1 方屏 · 1080×1080', description: '信息流/方图/封面。' },
]

const NARRATION = {
  'zh-neutral': { label: '中文旁白 + 字幕', description: '冷静克制，数学内容不出戏；v4 当前只渲染字幕，音频待接入。' },
  'zh-warm': { label: '中文温和旁白 + 字幕', description: '科普/课程；语速略慢；v4 当前只渲染字幕。' },
  'en-neutral': { label: '英文旁白 + 字幕', description: '英文旁白 + 英文字幕；v4 当前只渲染字幕。' },
  'burned-only': { label: '无旁白，只烧录字幕', description: 'v4 可直接交付：静音成片 + 画面字幕。' },
  none: { label: '不需要旁白 / 字幕', description: '交付是静音/只出帧时用这个。' },
}

const DURATION_BUCKETS = {
  narrated: [60, 45, 90, 180, 300, 600],
  silent: [30, 15, 60, 120, 180, 300, 600],
  frames: [15, 30, 60, 120, 180, 300, 600],
}

export const MODES = {
  light: ['requirements', 'script_storyboard', 'look', 'start'],
  standard: ['requirements', 'script', 'storyboard', 'look', 'delivery', 'start'],
  full: ['requirements', 'script', 'storyboard', 'animatic', 'look', 'delivery', 'start'],
}
export const STAGE_LABELS = {
  requirements: '需求',
  script: '脚本',
  script_storyboard: '脚本 + 分镜',
  storyboard: '分镜',
  animatic: 'Animatic',
  look: '视觉（DESIGN + 3 帧）',
  delivery: '交付清单',
  start: '开工',
}
const STATUSES = new Set(['pending', 'approved', 'rejected'])
const CONFIRMATION_REQUIRED = new Set(['requirements', 'start'])

export function gateModeOf(durationSec, delivery) {
  if (durationSec > 60) return 'full'
  if (delivery === 'narrated' || durationSec > 15) return 'standard'
  return 'light'
}

function first(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '')
}

function hits(text, words) {
  const q = String(text ?? '').toLowerCase()
  return words.filter((word) => q.includes(word.toLowerCase())).length
}

function explicitDuration(text) {
  const match = /(\d+(?:\.\d+)?)\s*(秒|s\b|sec|分钟|min)/i.exec(String(text ?? ''))
  if (!match) return null
  const n = Number(match[1])
  const sec = /分钟|min/i.test(match[2]) ? Math.round(n * 60) : Math.round(n)
  return Math.min(600, Math.max(4, sec))
}

function explicitFps(text) {
  const match = /(\d{2,3})\s*(fps|帧)/i.exec(String(text ?? ''))
  const n = Number(match?.[1])
  return FPS_CHOICES.includes(n) ? n : null
}

function explicitAspect(text) {
  if (/竖屏|抖音|reels|shorts|手机/i.test(String(text))) return '1080x1920'
  if (/方屏|方图|1:1|朋友圈/i.test(String(text))) return '1080x1080'
  if (/4k|2160p?/i.test(String(text))) return '3840x2160'
  if (/横屏|16:9|b站|bilibili|youtube|课件/i.test(String(text))) return '1920x1080'
  return null
}

function styleOptions(briefText) {
  const queries = [
    String(briefText ?? '').trim(),
    'science explainer',
    '科普 动画',
    'line diagram',
  ].filter(Boolean)
  let results = []
  for (const query of queries) {
    try {
      const found = searchLibrary(query, { limit: 3 })
      if (Array.isArray(found.results) && found.results.length > 0) {
        results = found.results
        break
      }
    } catch {
      // try next query
    }
  }
  const options = results.map((item, index) => ({
    value: item.id?.replace(/^lemo\//, '') ?? item.slug,
    label: index === 0 ? `${item.nameZh ?? item.name}（推荐）` : (item.nameZh ?? item.name),
    description: `${item.category ?? 'Lemo'}${item.demoTitle ? `；demo: ${item.demoTitle}` : ''}。只借风格语法，不复制 demo 内容。`,
  }))
  if (options.length === 0) {
    options.push(
      { value: 'blueprint', label: '蓝图 · Blueprint（推荐）', description: '工程制图语法；线条/标注/单色。' },
      { value: 'ascii-crt', label: 'ASCII CRT', description: '终端/字符网格语法。' },
      { value: 'art-deco', label: 'Art Deco', description: '几何装饰/强对称语法。' },
    )
  }
  options.push({ value: 'auto', label: '让你决定', description: '不现在选；Agent 按题材挑一个并沿用全片。' })
  return options
}

/** 固定七题：受众 → 风格 → 交付 → 时长 → 画幅 → 帧率 → 旁白。 */
export function buildBriefQuestions(briefText = '') {
  const text = String(briefText ?? '')
  const inferredAspect = explicitAspect(text) ?? '1920x1080'
  const wantsNarration = hits(text, ['旁白', '配音', '讲解', '口播', 'narration', 'voiceover']) > 0
  const wantsSilent = hits(text, ['静音', '无声', '只要画面']) > 0
  const wantsCaptions = /字幕|caption|subtitles?/i.test(text)
  const wantsFrames = /出帧|预览|png|只出图/i.test(text)
  const inferredDelivery = wantsNarration && !wantsSilent ? 'narrated' : wantsSilent ? 'silent' : wantsFrames ? 'frames' : 'silent'
  const durationSec = explicitDuration(text) ?? (inferredDelivery === 'narrated' ? 60 : 30)
  const fps = explicitFps(text) ?? 30
  const english = /english|英文/i.test(text)
  const narrationOrder = wantsCaptions && !wantsNarration
    ? ['burned-only', ...(english ? ['en-neutral', 'zh-neutral', 'zh-warm'] : ['zh-neutral', 'zh-warm', 'en-neutral'])]
    : inferredDelivery !== 'narrated'
      ? ['none', 'burned-only', ...(english ? ['en-neutral', 'zh-neutral', 'zh-warm'] : ['zh-neutral', 'zh-warm', 'en-neutral'])]
      : english ? ['en-neutral', 'zh-neutral', 'zh-warm', 'burned-only'] : ['zh-neutral', 'zh-warm', 'en-neutral', 'burned-only']

  const questions = [
    {
      id: 'audience',
      header: '观众水平',
      question: '这条片给谁看？它决定符号密度和推导长度。',
      options: AUDIENCES.map((item, index) => ({ ...item, label: index === 0 ? `${item.label}（推荐）` : item.label })),
    },
    {
      id: 'style',
      header: '风格',
      question: '风格选哪个？选项按题材推，不是固定清单。',
      options: styleOptions(text),
    },
    {
      id: 'delivery',
      header: '交付',
      question: '做到哪一步？帧率和“要不要音频”都由它决定。',
      options: Object.entries(DELIVERY).map(([value, item], index) => ({
        value,
        label: value === inferredDelivery || (index === 0 && inferredDelivery === 'narrated') ? `${item.label}（推荐）` : item.label,
        description: item.description,
      })),
    },
    {
      id: 'duration',
      header: '时长',
      question: '这条片子多长？先定时长，帧数预算才算得出来。',
      options: DURATION_BUCKETS[inferredDelivery].map((sec) => ({
        value: `${sec}s`,
        label: sec === durationSec ? `${sec} 秒（推荐）` : `${sec} 秒`,
        description: inferredDelivery === 'frames'
          ? `时间轴按 ${sec} 秒排，约 ${Math.max(2, Math.round(sec / 6))} 个镜头。`
          : `${sec} 秒约 ${sec * fps} 帧；${sec > 60 ? '需要分段/animatic。' : sec <= 30 ? '只够讲一个点。' : '够讲一个直觉加一个例子。'}`,
      })),
    },
    {
      id: 'aspect',
      header: '画幅',
      question: '横屏、竖屏还是方屏？像素一并定下来。',
      options: ASPECTS.map((item) => ({
        value: item.value,
        label: item.value === inferredAspect ? `${item.label}（推荐）` : item.label,
        description: item.description,
      })),
    },
    {
      id: 'fps',
      header: '帧率',
      question: '帧率用哪个？“自动”会按交付形态推导。',
      options: [
        { value: 'auto', label: '自动 · 按交付推导（推荐）', description: inferredDelivery === 'frames' ? '出帧时帧率不适用，账本记 N/A。' : `成片按 ${fps} fps。` },
        ...[fps, 30, 60, 24, 50, 25].filter((value, index, list) => list.indexOf(value) === index).slice(0, 3).map((value) => ({
          value: String(value),
          label: `${value} fps`,
          description: value === 30 ? '网络交付通行值。' : value === 60 ? '最平滑；渲染量约 30fps 两倍。' : value === 24 ? '电影感。' : '广播/电影常用档。',
        })),
      ],
    },
    {
      id: 'narration',
      header: '旁白 / 字幕',
      question: inferredDelivery === 'narrated' ? '旁白用什么语言和声音？' : '这次交付没有音轨；若之后加旁白，先定语言。',
      options: [...new Set([...narrationOrder, 'none'])].map((key) => ({
        value: key,
        label: NARRATION[key].label,
        description: NARRATION[key].description,
      })),
    },
  ]
  return questions
}

/** 把 ask_user_question 的答案（label 或 value）折成落账 brief。 */
export function briefFromAnswers(planOrAnswers = {}, answers = {}) {
  const isPlan = planOrAnswers && Array.isArray(planOrAnswers.questions)
  const questions = isPlan ? planOrAnswers.questions : buildBriefQuestions('')
  const input = isPlan ? answers : (planOrAnswers ?? {})
  const optionOf = (id) => {
    const question = questions.find((item) => item.id === id)
    if (!question) return null
    const answer = input[id]
    if (answer === undefined || answer === null || answer === '') return question.options[0]
    const picked = Array.isArray(answer) ? answer[0] : answer
    return question.options.find((option) => option.label === picked || option.value === picked) ?? question.options[0]
  }
  const delivery = optionOf('delivery')?.value ?? 'silent'
  const fpsAnswer = optionOf('fps')?.value ?? 'auto'
  const size = optionOf('aspect')?.value ?? '1920x1080'
  const duration = optionOf('duration')?.value ?? '30s'
  const narration = optionOf('narration')?.value ?? 'none'
  const durationSec = Number(String(duration).replace(/s$/, ''))
  const captions = delivery === 'narrated' || narration === 'burned-only' ? 'burned-in' : 'none'
  const fps = fpsAnswer === 'auto' ? (delivery === 'frames' ? 'N/A' : '30fps') : `${fpsAnswer}fps`
  const aspect = ASPECTS.find((item) => item.value === size) ?? ASPECTS[0]
  return {
    duration,
    aspect: size,
    fps,
    delivery,
    style: optionOf('style')?.value ?? 'auto',
    audience: optionOf('audience')?.value ?? 'general',
    narration: narration === 'burned-only' ? 'none' : narration,
    captions,
    aspectKey: aspect.aspect,
    durationSec,
    gateMode: gateModeOf(durationSec, delivery),
  }
}

export function missingBriefFields(brief) {
  if (!brief || typeof brief !== 'object') return ['duration', 'aspect', 'fps', 'delivery', 'style', 'audience']
  const required = ['duration', 'aspect', 'fps', 'delivery', 'style', 'audience']
  const missing = required.filter((key) => !brief[key])
  if (brief.delivery === 'narrated' && !brief.narration) missing.push('narration')
  return missing
}

export function briefHashOf(brief) {
  const keys = Object.keys(brief ?? {}).sort()
  return createHash('sha256').update(JSON.stringify(Object.fromEntries(keys.map((key) => [key, brief[key]])))).digest('hex')
}

export function approvalsPath(projectDir) {
  return join(projectDir, APPROVALS_FILE)
}

export function recordApprovalEvent(projectDir, event = {}) {
  try {
    const path = join(projectDir, '.dsh-motion', 'approvals.jsonl')
    mkdirSync(join(projectDir, '.dsh-motion'), { recursive: true })
    appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, ...event })}\n`)
    return path
  } catch {
    return null
  }
}

function modeStages(mode) {
  if (!MODES[mode]) throw new MotionError('approval.invalid', `mode 只能是 ${Object.keys(MODES).join(' / ')}`)
  return MODES[mode]
}

export function initApprovals(projectDir, mode) {
  const path = approvalsPath(projectDir)
  if (existsSync(path)) throw new MotionError('approval.invalid', `${path} 已存在；要重建请先删除`)
  mkdirSync(projectDir, { recursive: true })
  const stages = {}
  for (const stage of modeStages(mode)) {
    stages[stage] = { label: STAGE_LABELS[stage], status: 'pending', at: null, by: null, confirmation: null, note: '' }
  }
  const data = {
    version: 1,
    projectId: basename(projectDir),
    project: projectDir,
    mode,
    createdAt: new Date().toISOString(),
    stages,
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`)
  recordApprovalEvent(projectDir, { action: 'approvals_init', outcome: 'init', mode })
  return { path, data }
}

export function setStage(projectDir, stage, status, options = {}) {
  if (!STATUSES.has(status)) throw new MotionError('approval.invalid', `status 只能是 ${[...STATUSES].join(' / ')}`)
  const path = approvalsPath(projectDir)
  if (!existsSync(path)) throw new MotionError('approval.missing', `${path} 不存在；先 init`)
  const data = JSON.parse(readFileSync(path, 'utf8'))
  const order = modeStages(data.mode)
  if (!data.stages[stage]) throw new MotionError('approval.invalid', `${data.mode} 模式没有阶段: ${stage}（有: ${order.join(', ')}）`)
  if (status === 'approved') {
    const missing = order.slice(0, order.indexOf(stage)).filter((key) => data.stages[key].status !== 'approved')
    if (missing.length) throw new MotionError('approval.pending', `不能跳过前置阶段: ${missing.map((key) => STAGE_LABELS[key]).join('、')}`)
  }
  if (stage === 'requirements' && status === 'approved') {
    const brief = { ...(data.stages.requirements.brief ?? {}), ...(options.brief ?? {}) }
    const missing = missingBriefFields(brief)
    if (missing.length) throw new MotionError('approval.invalid', `确认需求必须落值：${missing.join(', ')}`)
    if (brief.delivery === 'narrated' && brief.narration === 'none') {
      throw new MotionError('approval.invalid', '交付是 narrated，但旁白是 none；改 delivery 或 narration 再落账')
    }
    data.stages.requirements.brief = brief
    data.stages.requirements.briefHash = briefHashOf(brief)
  }
  if (status === 'approved' && CONFIRMATION_REQUIRED.has(stage) && !options.confirmation) {
    throw new MotionError('approval.confirmation', `${STAGE_LABELS[stage]} approved 需要用户确认凭据：confirmation（ask_user_question id）`)
  }
  data.stages[stage] = {
    ...data.stages[stage],
    status,
    at: new Date().toISOString(),
    by: options.by ?? 'agent',
    confirmation: options.confirmation ?? data.stages[stage].confirmation ?? null,
    note: options.note ?? data.stages[stage].note ?? '',
  }
  // 需求一变，下游阶段作废。
  if (stage === 'requirements' && status === 'approved') {
    for (const key of order.slice(order.indexOf('requirements') + 1)) {
      if (data.stages[key].status === 'approved') {
        data.stages[key] = { ...data.stages[key], status: 'pending', at: null, confirmation: null, note: '需求已更新，需重新确认' }
      }
    }
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`)
  recordApprovalEvent(projectDir, { action: 'approvals_set', stage, status, by: data.stages[stage].by, confirmation: data.stages[stage].confirmation ?? null, note: data.stages[stage].note ?? '' })
  return { path, data }
}

export function readApprovals(projectDir) {
  const path = approvalsPath(projectDir)
  if (!existsSync(path)) return { status: 'missing', path: null, missing: [], brief: null, data: null }
  let data
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    return { status: 'invalid', path, missing: ['APPROVALS.json 不是合法 JSON'], brief: null, data: null }
  }
  if (data.projectId && data.projectId !== basename(projectDir)) {
    return { status: 'mismatch', path, missing: ['账本 projectId 与项目目录不一致'], brief: null, data }
  }
  const missing = Object.entries(data.stages ?? {})
    .filter(([, value]) => value.status !== 'approved')
    .map(([key, value]) => value.label ?? key)
  const requirements = data.stages?.requirements
  const requirementsMissing = missingBriefFields(requirements?.brief)
  const brief = requirements?.status === 'approved' && requirementsMissing.length === 0 ? requirements.brief : null
  if (requirements?.status === 'approved' && !brief) missing.push('需求（规格与创作项）')
  const storedHash = requirements?.briefHash
  if (brief && storedHash && briefHashOf(brief) !== storedHash) {
    return { status: 'tampered', path, missing: ['requirements.brief 与 briefHash 不一致'], brief: null, data }
  }
  return { status: missing.length ? 'pending' : 'approved', path, missing, brief, data }
}

function approvalError(project, action, report, projectDir) {
  recordApprovalEvent(projectDir, { action, outcome: 'refused', reason: report.status, missing: report.missing })
  const hint = report.status === 'missing'
    ? '先调 motion_brief_questions 出七题，再调 motion_brief_approve 写 APPROVALS.json。'
    : '用 motion_approvals 把未 approved 的阶段补齐；requirements/start 需要 confirmation。'
  return new MotionError(
    report.status === 'missing' ? 'approval.missing' : 'approval.pending',
    `项目 "${project}" 门禁未通过（${report.status}）：${report.missing.join('、') || '未批准'}`,
    { hint, details: { project, status: report.status, missing: report.missing, path: report.path } },
  )
}

/**
 * 出帧门：没有 APPROVALS.json 视为临时探索，放行；有账本则 requirements 必须 approved。
 * 渲染门：必须存在账本且所有阶段 approved。
 */
export function requireApproval(project, options = {}) {
  const action = options.action ?? 'motion_html_render'
  const location = resolveProjectPath(project, { ...options, mustExist: false })
  const report = readApprovals(location.dir)
  if (action === 'motion_html_frames') {
    if (report.status === 'missing') {
      recordApprovalEvent(location.dir, { action, outcome: 'bypass', reason: 'no-ledger-temporary' })
      return { ...location, approval: report, temporary: true }
    }
    if (!report.brief) throw approvalError(location.name, action, report, location.dir)
    return { ...location, approval: report, temporary: false }
  }
  if (report.status !== 'approved') throw approvalError(location.name, action, report, location.dir)
  if (report.brief.delivery === 'narrated') {
    recordApprovalEvent(location.dir, { action, outcome: 'refused', reason: 'audio-unsupported' })
    throw new MotionError('audio.unsupported', 'v4 还没有音频/旁白管线；把 delivery 改成 silent 后重新确认。', {
      hint: '用 motion_brief_approve 重新落 requirements（delivery=silent），再确认下游阶段。',
    })
  }
  return { ...location, approval: report, temporary: false }
}

export function checkApprovals(project, options = {}) {
  const location = resolveProjectPath(project, { ...options, mustExist: false })
  return { ...location, report: readApprovals(location.dir) }
}
