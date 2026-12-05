/**
 * v4 项目解析与契约校验。
 *
 * 项目契约（docs/plugin/SCHEMA.md）：
 *   brief.json     Brief
 *   plan.json      Plan（时间轴：scenes[{id,role,start,duration}]）
 *   scenes.json    Scenes（[{id,role,source,start,duration}]）
 *   scenes/<id>/index.html   scene 页面（source 相对项目根）
 *
 * 这里只做解析 + 校验，不碰 Chrome。`validateProject` 返回的对象是渲染/审计/评审的
 * 唯一输入形态（含 sourcePath / frames / frameStart）。
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, basename, join, resolve, sep } from 'node:path'

import { MotionError } from './errors.js'

/** 项目集目录名（会话工作区下）。 */
export const WORKSPACE_DIR = 'dsh-motion-projects'


/** 画幅 → 像素（与 v2 render/html.mjs 冻结值一致）。 */
export const ASPECT_SIZES = Object.freeze({
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
})

export const ASPECTS = Object.freeze([...Object.keys(ASPECT_SIZES), 'custom'])

/** 画幅 → 像素；custom 用 brief/plan 的 width/height（必须偶数）。 */
export function resolveAspectSize(aspect, dimensions = {}) {
  if (ASPECT_SIZES[aspect]) return { ...ASPECT_SIZES[aspect] }
  if (aspect !== 'custom') return null
  const width = Number(dimensions.width)
  const height = Number(dimensions.height)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null
  if (width % 2 !== 0 || height % 2 !== 0) return null
  return { width, height }
}
export const BRIEF_DURATION_MIN = 4
export const BRIEF_DURATION_MAX = 600

const PROJECT_HINT = [
  '项目结构（docs/plugin/SCHEMA.md）：',
  '  <project>/brief.json',
  '  <project>/plan.json',
  '  <project>/scenes.json',
  '  <project>/scenes/<id>/index.html',
  '项目集位置：<会话工作区>/dsh-motion-projects/<slug>；也可以传绝对路径。',
].join('\n')

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0
}

/** workspace 规范化：优先显式 workspace，其次保持 null（绝对路径不需要）。 */
function normalizeWorkspace(workspace) {
  if (typeof workspace === 'string' && workspace.trim()) return resolve(workspace)
  return null
}

/**
 * 把工具入参 `project` 解析成项目目录。
 *
 * 规则（docs/en/DECISIONS.md D-001）：
 *   1. 绝对路径 → 直接用；
 *   2. 相对路径（含分隔符或 . 开头）→ 以 workspace 为基准；
 *   3. 裸名字 → `<workspace>/dsh-motion-projects/<name>`。
 *
 * @param {string|{dir?:string,name?:string,root?:string,projectDir?:string}} project
 * @param {{workspace?:string, mustExist?:boolean}} [options]
 * @returns {{dir:string,name:string,workspace:string|null,given:string}}
 */
export function resolveProjectPath(project, options = {}) {
  const workspace = normalizeWorkspace(options.workspace)
  const mustExist = options.mustExist !== false
  /** @type {string} */
  let given = ''

  if (typeof project === 'string') {
    given = project.trim()
  } else if (project && typeof project === 'object') {
    const dir = project.dir ?? project.root ?? project.projectDir
    if (isNonEmptyString(dir)) {
      const resolved = resolve(dir)
      if (mustExist) requireProjectDir(resolved, workspace)
      return { dir: resolved, name: project.name ?? basename(resolved), workspace, given: dir }
    }
  }

  if (!isNonEmptyString(given)) {
    throw new MotionError('project.missing', '缺少项目参数：project 需要是项目名（slug）或目录路径。', {
      hint: PROJECT_HINT,
    })
  }

  let dir
  if (isAbsolute(given)) {
    dir = resolve(given)
  } else {
    const looksLikePath = /[\\/]/.test(given) || given.startsWith('.')
    if (looksLikePath) {
      dir = resolve(workspace ?? process.cwd(), given)
    } else if (workspace) {
      dir = join(workspace, WORKSPACE_DIR, given)
    } else {
      throw new MotionError(
        'project.missing',
        `无法定位项目 "${given}"：拿不到会话工作目录（项目集 ${WORKSPACE_DIR}/）。`,
        { hint: '在会话里调用工具，或给 motion_* 传项目绝对路径。' },
      )
    }
  }

  if (mustExist) requireProjectDir(dir, workspace)
  return { dir, name: given && !/[\\/]/.test(given) ? given : basename(dir), workspace, given }
}

function requireProjectDir(dir, workspace) {
  let stat
  try {
    stat = statSync(dir)
  } catch {
    throw new MotionError('project.missing', `项目目录不存在：${dir}`, {
      hint: workspace
        ? `项目集：${join(workspace, WORKSPACE_DIR)}\n${PROJECT_HINT}`
        : PROJECT_HINT,
    })
  }
  if (!stat.isDirectory()) {
    throw new MotionError('project.missing', `project 必须是目录，不是文件：${dir}`, { hint: PROJECT_HINT })
  }
}

/**
 * 读取项目三个 JSON 文件（浅读，不做 schema 校验）。
 *
 * @param {string|object} project
 * @param {{workspace?:string, mustExist?:boolean}} [options]
 * @returns {{ok:true,dir:string,name:string,workspace:string|null,
 *            brief:object,plan:object,scenes:Array<object>}}
 */
export function readProject(project, options = {}) {
  const location = resolveProjectPath(project, options)
  const brief = readProjectJson(location.dir, 'brief.json', 'brief.invalid')
  const plan = readProjectJson(location.dir, 'plan.json', 'plan.invalid')
  const rawScenes = readProjectJson(location.dir, 'scenes.json', 'scenes.invalid')
  const scenes = normalizeScenesFile(rawScenes, join(location.dir, 'scenes.json'))
  return { ok: true, ...location, brief, plan, scenes }
}

function readProjectJson(dir, filename, code) {
  const file = join(dir, filename)
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new MotionError(code, `项目缺少 ${filename}：${file}`, { hint: PROJECT_HINT, cause: error })
    }
    throw new MotionError('project.io', `无法读取 ${filename}：${file}（${error.message}）`, { cause: error })
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new MotionError(code, `${filename} 不是合法 JSON：${file}（${error.message}）`, { cause: error })
  }
}

function normalizeScenesFile(raw, file) {
  if (Array.isArray(raw)) return raw
  if (isPlainObject(raw)) {
    if (Array.isArray(raw.scenes)) return raw.scenes
    if (Array.isArray(raw.items)) return raw.items
  }
  throw new MotionError('scenes.invalid', `scenes.json 结构不合法（需要数组或 {scenes:[...]}）：${file}`, {
    hint: PROJECT_HINT,
  })
}

/* -------------------------------------------------------------------------- */
/* 校验                                                                        */
/* -------------------------------------------------------------------------- */

function pushIssue(issues, issue) {
  issues.push({ severity: 'error', ...issue })
}

function pushWarning(issues, issue) {
  issues.push({ severity: 'warning', ...issue })
}

function validateBrief(brief, issues) {
  if (!isPlainObject(brief)) {
    pushIssue(issues, { code: 'brief.invalid', path: 'brief', message: 'brief.json 必须是 JSON 对象' })
    return
  }
  if (brief.schema !== 1) {
    pushIssue(issues, {
      code: 'brief.invalid',
      path: 'brief.schema',
      message: `brief.schema 必须是 1（收到 ${JSON.stringify(brief.schema)}）`,
    })
  }
  for (const key of ['id', 'subject', 'contentType', 'audience', 'language']) {
    if (!isNonEmptyString(brief[key])) {
      pushIssue(issues, { code: 'brief.invalid', path: `brief.${key}`, message: `${key} 必须是非空字符串` })
    }
  }
  if (!isFiniteNumber(brief.duration)) {
    pushIssue(issues, { code: 'brief.invalid', path: 'brief.duration', message: 'duration 必须是数字（秒）' })
  } else if (brief.duration < BRIEF_DURATION_MIN || brief.duration > BRIEF_DURATION_MAX) {
    pushIssue(issues, {
      code: 'brief.invalid',
      path: 'brief.duration',
      message: `duration 需在 ${BRIEF_DURATION_MIN}–${BRIEF_DURATION_MAX} 秒（收到 ${brief.duration}）`,
    })
  }
  if (!isPositiveInteger(brief.fps) || brief.fps > 120) {
    pushIssue(issues, { code: 'brief.invalid', path: 'brief.fps', message: `fps 必须是 1–120 的整数（收到 ${brief.fps}）` })
  }
  if (!ASPECTS.includes(brief.aspect)) {
    pushIssue(issues, {
      code: 'brief.invalid',
      path: 'brief.aspect',
      message: `aspect 必须是 ${ASPECTS.join(' / ')} 之一（收到 ${JSON.stringify(brief.aspect)}）`,
    })
  } else if (brief.aspect === 'custom' && !resolveAspectSize('custom', brief)) {
    pushIssue(issues, {
      code: 'brief.invalid',
      path: 'brief.width',
      message: 'aspect=custom 时 brief.width/height 必须是正偶数',
    })
  }
  for (const key of ['tone', 'mustInclude', 'styleRefs']) {
    if (brief[key] === undefined) continue
    if (!Array.isArray(brief[key]) || brief[key].some((item) => typeof item !== 'string')) {
      pushWarning(issues, {
        code: 'brief.invalid',
        path: `brief.${key}`,
        message: `${key} 建议是字符串数组（当前 ${JSON.stringify(brief[key])}）`,
      })
    }
  }
  if (brief.notes !== undefined && typeof brief.notes !== 'string') {
    pushWarning(issues, { code: 'brief.invalid', path: 'brief.notes', message: 'notes 建议是字符串' })
  }
}

function validatePlan(plan, brief, issues) {
  if (!isPlainObject(plan)) {
    pushIssue(issues, { code: 'plan.invalid', path: 'plan', message: 'plan.json 必须是 JSON 对象' })
    return
  }
  if (plan.schema !== 1) {
    pushIssue(issues, {
      code: 'plan.invalid',
      path: 'plan.schema',
      message: `plan.schema 必须是 1（收到 ${JSON.stringify(plan.schema)}）`,
    })
  }
  if (!isFiniteNumber(plan.duration) || plan.duration <= 0) {
    pushIssue(issues, { code: 'plan.invalid', path: 'plan.duration', message: 'plan.duration 必须是正数（秒）' })
  }
  if (!isPositiveInteger(plan.fps) || plan.fps > 120) {
    pushIssue(issues, { code: 'plan.invalid', path: 'plan.fps', message: `plan.fps 必须是 1–120 的整数（收到 ${plan.fps}）` })
  }
  if (!ASPECTS.includes(plan.aspect)) {
    pushIssue(issues, {
      code: 'plan.invalid',
      path: 'plan.aspect',
      message: `plan.aspect 必须是 ${ASPECTS.join(' / ')} 之一（收到 ${JSON.stringify(plan.aspect)}）`,
    })
  } else if (plan.aspect === 'custom' && !resolveAspectSize('custom', plan)) {
    pushIssue(issues, {
      code: 'plan.invalid',
      path: 'plan.width',
      message: 'aspect=custom 时 plan.width/height 必须是正偶数',
    })
  }

  const fps = isPositiveInteger(plan.fps) ? plan.fps : 30
  const frameTolerance = 1 / fps + 1e-9

  if (isPlainObject(brief)) {
    if (isPositiveInteger(plan.fps) && isPositiveInteger(brief.fps) && plan.fps !== brief.fps) {
      pushIssue(issues, {
        code: 'plan.invalid',
        path: 'plan.fps',
        message: `plan.fps=${plan.fps} 与 brief.fps=${brief.fps} 不一致`,
      })
    }
    if (ASPECTS.includes(plan.aspect) && ASPECTS.includes(brief.aspect) && plan.aspect !== brief.aspect) {
      pushIssue(issues, {
        code: 'plan.invalid',
        path: 'plan.aspect',
        message: `plan.aspect=${plan.aspect} 与 brief.aspect=${brief.aspect} 不一致`,
      })
    }
    if (plan.aspect === 'custom' && brief.aspect === 'custom') {
      const a = resolveAspectSize('custom', plan)
      const b = resolveAspectSize('custom', brief)
      if (a && b && (a.width !== b.width || a.height !== b.height)) {
        pushIssue(issues, {
          code: 'plan.invalid',
          path: 'plan.width',
          message: `plan 自定义尺寸 ${a.width}x${a.height} 与 brief ${b.width}x${b.height} 不一致`,
        })
      }
    }
    if (isFiniteNumber(plan.duration) && isFiniteNumber(brief.duration) && isPositiveInteger(brief.fps)
      && Math.abs(plan.duration - brief.duration) > 1 / brief.fps + 1e-9) {
      pushIssue(issues, {
        code: 'plan.invalid',
        path: 'plan.duration',
        message: `plan.duration=${plan.duration}s 与 brief.duration=${brief.duration}s 相差超过 1 帧`,
      })
    }
  }

  const scenes = plan.scenes
  if (!Array.isArray(scenes) || scenes.length === 0) {
    pushIssue(issues, { code: 'plan.invalid', path: 'plan.scenes', message: 'plan.scenes 必须是非空数组' })
    return
  }

  let cursor = 0
  const ids = new Set()
  for (const [index, scene] of scenes.entries()) {
    const path = `plan.scenes[${index}]`
    if (!isPlainObject(scene)) {
      pushIssue(issues, { code: 'plan.invalid', path, message: 'scene 必须是对象' })
      continue
    }
    if (!isNonEmptyString(scene.id)) {
      pushIssue(issues, { code: 'plan.invalid', path: `${path}.id`, message: 'scene.id 必须是非空字符串' })
    } else if (ids.has(scene.id)) {
      pushIssue(issues, { code: 'plan.invalid', path: `${path}.id`, message: `scene.id 重复：${scene.id}` })
    } else {
      ids.add(scene.id)
    }
    if (scene.role !== undefined && typeof scene.role !== 'string') {
      pushWarning(issues, {
        code: 'plan.invalid',
        path: `${path}.role`,
        message: `scene.role 是可选自由字符串；收到非字符串，按 scene 处理`,
      })
      scene.role = 'scene'
    }
    if (!isFiniteNumber(scene.start) || scene.start < 0) {
      pushIssue(issues, { code: 'plan.invalid', path: `${path}.start`, message: 'scene.start 必须是非负数（秒）' })
      continue
    }
    if (!isFiniteNumber(scene.duration) || scene.duration <= 0) {
      pushIssue(issues, { code: 'plan.invalid', path: `${path}.duration`, message: 'scene.duration 必须是正数（秒）' })
      continue
    }
    const startTolerance = 0.5 / fps + 1e-9
    if (index === 0) {
      if (Math.abs(scene.start) > startTolerance) {
        pushIssue(issues, {
          code: 'plan.invalid',
          path: `${path}.start`,
          message: `首个 scene 必须从 0 开始（收到 ${scene.start}）`,
        })
      }
    } else if (Math.abs(scene.start - cursor) > startTolerance) {
      pushIssue(issues, {
        code: 'plan.invalid',
        path: `${path}.start`,
        message: `scene.start=${scene.start} 与前序累计 ${cursor.toFixed(4)} 不连续（容差 0.5 帧）`,
      })
    }
    cursor = scene.start + scene.duration
  }

  if (isFiniteNumber(plan.duration) && Math.abs(cursor - plan.duration) > frameTolerance) {
    pushIssue(issues, {
      code: 'plan.invalid',
      path: 'plan.scenes',
      message: `scenes 总时长 ${cursor.toFixed(4)}s 与 plan.duration ${plan.duration}s 不一致（需 ±1 帧内）`,
    })
  }
}

function validateSceneSources(rawScenes, plan, dir, fps, issues) {
  const planScenes = Array.isArray(plan?.scenes) ? plan.scenes : []
  const byId = new Map()
  for (const scene of rawScenes) {
    if (isPlainObject(scene) && isNonEmptyString(scene.id)) byId.set(scene.id, scene)
  }

  const entries = []
  const seen = new Set()
  for (const [index, planScene] of planScenes.entries()) {
    const id = planScene?.id
    const path = `scenes[${index}]`
    if (!isNonEmptyString(id)) continue
    if (seen.has(id)) continue
    seen.add(id)
    const raw = byId.get(id)
    if (!raw) {
      pushIssue(issues, {
        code: 'scene.missing',
        path,
        message: `plan.scenes 里的 "${id}" 在 scenes.json 没有对应条目（缺 source）`,
      })
      continue
    }
    const entry = { ...raw, id }

    if (typeof entry.role !== 'string' || !entry.role.trim()) {
      entry.role = typeof planScene.role === 'string' && planScene.role.trim() ? planScene.role : 'scene'
    }
    if (!isFiniteNumber(entry.start)) {
      pushWarning(issues, {
        code: 'scenes.invalid',
        path: `${path}.start`,
        message: `"${id}" 缺 start，回退 plan.start=${planScene.start}`,
      })
      entry.start = planScene.start
    } else if (isFiniteNumber(planScene.start) && Math.abs(entry.start - planScene.start) > 1 / fps + 1e-9) {
      pushIssue(issues, {
        code: 'plan.invalid',
        path: `${path}.start`,
        message: `"${id}" scenes.start=${entry.start} 与 plan.start=${planScene.start} 相差超过 1 帧`,
      })
    }
    if (!isFiniteNumber(entry.duration)) {
      pushWarning(issues, {
        code: 'scenes.invalid',
        path: `${path}.duration`,
        message: `"${id}" 缺 duration，回退 plan.duration=${planScene.duration}`,
      })
      entry.duration = planScene.duration
    } else if (isFiniteNumber(planScene.duration)
      && Math.abs(entry.duration - planScene.duration) > 1 / fps + 1e-9) {
      pushIssue(issues, {
        code: 'plan.invalid',
        path: `${path}.duration`,
        message: `"${id}" scenes.duration=${entry.duration} 与 plan.duration=${planScene.duration} 相差超过 1 帧`,
      })
    }

    if (!isNonEmptyString(entry.source)) {
      pushIssue(issues, {
        code: 'scene.missing',
        path: `${path}.source`,
        message: `"${id}" 缺少 source（相对项目根的 HTML 路径）`,
      })
      continue
    }
    const source = entry.source.split(/[\\/]/).join('/')
    if (isAbsolute(entry.source) || /^[a-zA-Z]:[\\/]/.test(entry.source)) {
      pushIssue(issues, {
        code: 'scene.contract',
        path: `${path}.source`,
        message: `"${id}" source 必须是相对项目根的路径（收到绝对路径 ${entry.source}）`,
      })
      continue
    }
    const sourcePath = resolve(dir, source)
    if (sourcePath !== dir && !sourcePath.startsWith(dir + sep)) {
      pushIssue(issues, {
        code: 'scene.missing',
        path: `${path}.source`,
        message: `"${id}" source 越出项目目录：${entry.source}`,
      })
      continue
    }
    if (!/\.html?$/i.test(source)) {
      pushIssue(issues, {
        code: 'scene.contract',
        path: `${path}.source`,
        message: `"${id}" source 必须是 .html 文件（收到 ${entry.source}）`,
      })
      continue
    }
    if (!existsSync(sourcePath) || !statSync(sourcePath).isFile()) {
      pushIssue(issues, {
        code: 'scene.missing',
        path: `${path}.source`,
        message: `scene 页面不存在：${sourcePath}`,
        source,
      })
      continue
    }
    entry.source = source
    entry.sourcePath = sourcePath
    entries.push(entry)
  }

  const extras = rawScenes
    .filter((scene) => isPlainObject(scene) && isNonEmptyString(scene.id) && !seen.has(scene.id))
    .map((scene) => scene.id)
  for (const id of extras) {
    pushIssue(issues, {
      code: 'plan.invalid',
      path: 'scenes',
      message: `scenes.json 里的 "${id}" 不在 plan.scenes 中`,
    })
  }
  return entries
}

/**
 * 校验项目并按 plan 顺序返回 scene 时间线（frame-exact）。
 *
 * @param {string|object} project 项目名/路径/readProject 结果/已校验对象
 * @param {{workspace?:string}} [options]
 * @returns {{
 *   __validated:true,
 *   ok:true, dir:string, name:string, workspace:string|null, given:string,
 *   brief:object, plan:object, scenes:Array<{id:string,role:string,source:string,sourcePath:string,
 *     start:number,duration:number,frames:number,frameStart:number}>,
 *   fps:number, width:number, height:number, aspect:string,
 *   duration:number, totalFrames:number, planFrames:number, warnings:string[]
 * }}
 * @throws {MotionError}
 */
export function validateProject(project, options = {}) {
  if (project && typeof project === 'object' && project.__validated === true) return project

  let raw
  if (project && typeof project === 'object' && project.plan && project.brief && Array.isArray(project.scenes)) {
    if (typeof project.dir !== 'string' || !project.dir) {
      throw new MotionError('project.missing', '内联项目对象缺少 dir：无法确定项目根目录。', { hint: PROJECT_HINT })
    }
    const dir = resolve(project.dir)
    raw = { ...project, dir, name: project.name ?? basename(dir), workspace: project.workspace ?? null, given: project.given ?? dir }
  } else {
    raw = readProject(project, options)
  }

  const issues = []
  validateBrief(raw.brief, issues)
  validatePlan(raw.plan, raw.brief, issues)

  const plan = isPlainObject(raw.plan) ? raw.plan : {}
  const fps = isPositiveInteger(plan.fps) ? plan.fps : 30
  const aspect = ASPECTS.includes(plan.aspect)
    ? plan.aspect
    : (ASPECTS.includes(raw.brief?.aspect) ? raw.brief.aspect : '16:9')
  const size = resolveAspectSize(aspect, {
    width: plan.width ?? raw.brief?.width,
    height: plan.height ?? raw.brief?.height,
  }) ?? ASPECT_SIZES['16:9']
  const entries = validateSceneSources(raw.scenes, plan, raw.dir, fps, issues)

  // frame-exact 时间线（与 v2 planRenderJobs 相同的取整方式）
  let cursor = 0
  const scenes = []
  for (const entry of entries) {
    const start = cursor
    const frameStart = Math.round(start * fps)
    const frameEnd = Math.round((start + entry.duration) * fps)
    scenes.push({
      id: entry.id,
      role: entry.role,
      source: entry.source,
      sourcePath: entry.sourcePath,
      start,
      duration: entry.duration,
      frames: Math.max(0, frameEnd - frameStart),
      frameStart,
    })
    cursor += entry.duration
  }

  const totalFrames = scenes.reduce((sum, scene) => sum + scene.frames, 0)
  const planFrames = isFiniteNumber(plan.duration) ? Math.round(plan.duration * fps) : totalFrames
  if (scenes.length && Math.abs(totalFrames - planFrames) > 1) {
    pushWarning(issues, {
      code: 'plan.invalid',
      path: 'plan.duration',
      message: `按 scene 取整后共 ${totalFrames} 帧，plan.duration 换算为 ${planFrames} 帧（差 ${totalFrames - planFrames}）`,
    })
  }

  const errors = issues.filter((issue) => issue.severity !== 'warning')
  if (errors.length > 0) {
    const first = errors[0]
    throw new MotionError(first.code, formatIssuesMessage(first, errors), { issues })
  }

  const warnings = issues
    .filter((issue) => issue.severity === 'warning')
    .map((issue) => `${issue.path}: ${issue.message}`)

  return {
    __validated: true,
    ok: true,
    dir: raw.dir,
    name: raw.name,
    workspace: raw.workspace ?? null,
    given: raw.given ?? raw.dir,
    brief: raw.brief,
    plan,
    scenes,
    fps,
    width: size.width,
    height: size.height,
    aspect,
    duration: isFiniteNumber(plan.duration) ? plan.duration : cursor,
    totalFrames,
    planFrames,
    warnings,
  }
}

/** validateProject 的别名（QA 兼容）。 */
export const loadProject = validateProject

function formatIssuesMessage(first, errors) {
  if (errors.length === 1) return `${first.path}: ${first.message}`
  return [
    `${errors.length} 个项目契约错误（第一个：${first.path}: ${first.message}）`,
    ...errors.slice(0, 8).map((issue) => `- ${issue.path}: ${issue.message}`),
    errors.length > 8 ? `… 还有 ${errors.length - 8} 条` : '',
  ].filter(Boolean).join('\n')
}

/**
 * 工具输出用的项目摘要（不含绝对路径细节之外的大对象）。
 * @param {string|object} project
 * @param {{workspace?:string}} [options]
 */
export function summarizeProject(project, options = {}) {
  const validated = validateProject(project, options)
  return {
    ok: true,
    name: validated.name,
    dir: validated.dir,
    id: validated.brief?.id,
    subject: validated.brief?.subject,
    duration: validated.duration,
    fps: validated.fps,
    aspect: validated.aspect,
    width: validated.width,
    height: validated.height,
    totalFrames: validated.totalFrames,
    planFrames: validated.planFrames,
    scenes: validated.scenes.map((scene) => ({
      id: scene.id,
      role: scene.role,
      start: scene.start,
      duration: scene.duration,
      frames: scene.frames,
      source: scene.source,
    })),
    warnings: validated.warnings,
  }
}

/** summarizeProject 的别名（QA 兼容）。 */
export const projectSummary = summarizeProject
