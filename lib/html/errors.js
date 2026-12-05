/**
 * v4 统一错误。
 *
 * 契约错误码（docs/plugin/SCHEMA.md §Errors）：
 *   brief.invalid / plan.invalid / scene.missing / scene.contract /
 *   render.failed / review.failed
 *
 * 审计级错误码（由 assertAuditClean 从 issue 列表透出，仍与 scene.contract 同族）：
 *   scene.script.missing
 *
 * 本模块额外补充（SCHEMA 未列，但项目解析/环境检查需要）：
 *   project.missing / project.io / scenes.invalid / doctor.failed / library.missing
 *
 * 结构固定为 `{ code, message, issues?, hint? }`，工具层 catch 后原样回给模型，
 * 让 agent 按码修，而不是 grep 一坨 stack。
 */

const ERROR_CODES = Object.freeze([
  // docs/plugin/SCHEMA.md
  'brief.invalid',
  'plan.invalid',
  'scene.missing',
  'scene.contract',
  'scene.script.missing',
  'render.failed',
  'review.failed',
  // 本层扩展
  'project.missing',
  'project.io',
  'scenes.invalid',
  'doctor.failed',
  'library.missing',
])

/** @typedef {{code:string, severity:'error'|'warning', message:string,
 *             scene?:string, source?:string, line?:number}} MotionIssue */

export class MotionError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{issues?:MotionIssue[], hint?:string, cause?:unknown, details?:object}} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'MotionError'
    this.code = code
    this.issues = Array.isArray(options.issues) ? options.issues : []
    this.hint = options.hint
    this.details = options.details
  }

  toJSON() {
    return toErrorPayload(this)
  }
}

/** 判断某个错误是不是本插件的契约错误。 */
export function isMotionError(error) {
  return error instanceof MotionError
    || (error && typeof error === 'object' && typeof error.code === 'string'
      && typeof error.message === 'string' && ERROR_CODES.includes(error.code))
}

/** 把任意错误转成工具输出用的稳定结构。 */
export function toErrorPayload(error) {
  if (!error) return { code: 'render.failed', message: '未知错误' }
  if (isMotionError(error)) {
    const payload = { code: error.code, message: error.message }
    if (error.issues?.length) payload.issues = error.issues
    if (error.hint) payload.hint = error.hint
    if (error.details) payload.details = error.details
    return payload
  }
  return { code: 'render.failed', message: String(error?.message ?? error) }
}

/** 从 issue 列表里取第一个 error 级问题的码（没有就 fallback）。 */
export function codeOfIssues(issues, fallback = 'plan.invalid') {
  const first = (issues ?? []).find((issue) => issue?.severity !== 'warning' && issue?.code)
  return first?.code ?? fallback
}

export { ERROR_CODES }
