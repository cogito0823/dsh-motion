/**
 * 成片评审：客观检查 + 写 REVIEW.md / review.json。
 *
 * 只看“能不能交付”的机器事实（PLAN §2 motion_review）：
 *   probe（时长/帧数/CFR/分辨率）+ 空镜（全片采样）+ 首帧非空
 *   + plan/scene 一致性 + scene 静态契约审计。
 *
 * **不评审美分**。审美判断交给 agent 的 skill（抽帧目检），插件只给 P0/P1/P2 级事实。
 */
import { existsSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import { MotionError } from './errors.js'
import { validateProject } from './project.js'
import { auditProject } from './audit.js'
import { readApprovals } from './brief-gate.js'
import { probeVideo } from './render.js'

export const REVIEW_JSON = 'review.json'
export const REVIEW_MARKDOWN = 'REVIEW.md'

function toPosix(path) {
  return path.split(sep).join('/')
}

function formatSeconds(value) {
  return `${Number(value).toFixed(3)}s`
}

/**
 * 评审一个已经渲染好的项目，写 `<project>/review.json` + `<project>/REVIEW.md`。
 *
 * @param {string|object} project 项目名/路径/已校验项目
 * @param {{mp4?:string, allowPartial?:boolean, workspace?:string,
 *          sampleFps?:number}} [options]
 * @returns {Promise<{
 *   ok:boolean, project:string, dir:string, verdict:'PASS'|'WARN'|'FAIL',
 *   partial:boolean, reviewPath:string, reviewJsonPath:string,
 *   checks:Array<object>, issues:Array<object>, probe:object, blank:object,
 *   video:string, elapsedMs:number
 * }>}
 */
export async function reviewProject(project, options = {}) {
  const startedAt = Date.now()
  const validated = validateProject(project, { workspace: options.workspace })
  const audit = auditProject(validated)

  const video = options.mp4
    ? (isAbsolute(String(options.mp4)) ? String(options.mp4) : resolve(validated.dir, String(options.mp4)))
    : join(validated.dir, 'out', 'final.mp4')
  if (!existsSync(video)) {
    throw new MotionError('review.failed', `成片不存在，无法评审：${video}`, {
      hint: '先调用 motion_html_render 出片（默认写 <project>/out/final.mp4），再调 motion_review。',
    })
  }

  const probed = await probeVideo(video, { sampleFps: options.sampleFps })
  const { probe, blank } = probed
  const fps = validated.fps
  const expectedFrames = validated.planFrames
  const expectedDuration = validated.duration
  const frameTolerance = 1
  const partial = probe.frames < expectedFrames - frameTolerance

  const checks = []
  const issues = []
  const addCheck = ({ id, ok, severity = 'error', message, detail = undefined }) => {
    checks.push({ id, ok: Boolean(ok), ...(detail === undefined ? {} : { detail }), message })
    if (!ok) {
      issues.push({ code: severity === 'warning' ? 'review.failed' : 'review.failed', severity, message })
    }
  }

  addCheck({
    id: 'project.contract',
    ok: true,
    message: `plan/scenes 契约通过（${validated.scenes.length} scenes / ${validated.totalFrames} 帧计划）`,
  })
  if (validated.warnings.length > 0) {
    checks.push({
      id: 'project.warnings',
      ok: true,
      message: `${validated.warnings.length} 条项目 warning`,
      detail: validated.warnings,
    })
  }
  addCheck({
    id: 'scene.audit',
    ok: audit.errorCount === 0,
    message: audit.errorCount === 0
      ? `静态审计 0 error / ${audit.warningCount} warning`
      : `静态审计 ${audit.errorCount} error（scene 契约未过）`,
    detail: audit.issues.filter((item) => item.severity === 'error').map((item) => `${item.scene}: ${item.message}`),
  })
  addCheck({
    id: 'video.cfr',
    ok: probe.cfr === true,
    message: probe.cfr ? `CFR ${probe.fps}fps` : `非 CFR（nominal ${probe.fps} / avg ${probe.avgFps}）`,
  })
  addCheck({
    id: 'video.frames',
    ok: !partial || options.allowPartial === true,
    severity: options.allowPartial === true ? 'warning' : 'error',
    message: partial
      ? `短样本：${probe.frames}/${expectedFrames} 帧${options.allowPartial === true ? '（allowPartial 放行）' : ''}`
      : `帧数 ${probe.frames} ≈ 计划 ${expectedFrames}`,
    detail: { rendered: probe.frames, expected: expectedFrames, partial },
  })
  addCheck({
    id: 'video.duration',
    ok: Math.abs(probe.duration - expectedDuration) <= 1.5 / fps || (partial && options.allowPartial === true),
    severity: partial && options.allowPartial === true ? 'warning' : 'error',
    message: `时长 ${formatSeconds(probe.duration)} / plan ${formatSeconds(expectedDuration)}`,
    detail: { probe: probe.duration, expected: expectedDuration },
  })
  addCheck({
    id: 'video.resolution',
    ok: probe.width === validated.width && probe.height === validated.height,
    message: `分辨率 ${probe.width}x${probe.height} / 期望 ${validated.width}x${validated.height}`,
  })
  addCheck({
    id: 'video.codec',
    ok: probe.codec === 'h264' && probe.pixFmt === 'yuv420p',
    severity: 'warning',
    message: `编码 ${probe.codec ?? '?'} / ${probe.pixFmt ?? '?'}（期望 h264 / yuv420p）`,
  })
  let plannedAudio = null
  try {
    plannedAudio = readApprovals(validated.dir).brief ?? null
  } catch {
    plannedAudio = null
  }
  const audioPlan = plannedAudio ?? validated.brief ?? {}
  const expectsAudio = audioPlan.delivery === 'narrated'
    || (typeof audioPlan.bgm === 'string' && audioPlan.bgm !== 'none')
  const hasAudio = probe.audio?.present === true
  addCheck({
    id: 'video.audio',
    ok: hasAudio || !expectsAudio,
    severity: expectsAudio && !hasAudio ? 'error' : undefined,
    message: hasAudio
      ? `音轨 ${probe.audio.codec ?? '?'} ${probe.audio.sampleRate ?? '?'}Hz ${probe.audio.channels ?? '?'}ch`
        + `（${formatSeconds(probe.audio.duration ?? 0)}）`
      : expectsAudio
        ? '缺少音轨：门禁要求旁白/背景音，但成片是静音的；先跑 motion_narrate / motion_audio_mix'
        : '无音轨（静音底片；用 motion_audio_mix 压入 bgm/旁白/音效）',
    detail: probe.audio ?? null,
  })
  addCheck({
    id: 'blank.frames',
    ok: blank.blankCount === 0,
    message: blank.blankCount === 0
      ? `空镜 0（采样 ${blank.sampledFrames} @ ${blank.sampleFps}fps）`
      : `空镜 ${blank.blankCount} 处：${blank.blankTimes.slice(0, 6).map((time) => `${time}s`).join(', ')}`,
    detail: blank.blankTimes.slice(0, 20),
  })
  addCheck({
    id: 'blank.first',
    ok: blank.firstFrameBlank === false,
    message: blank.firstFrameBlank ? '首帧是空镜' : '首帧非空',
  })

  for (const issue of audit.issues) {
    issues.push({ ...issue, origin: 'audit' })
  }

  const errorCount = issues.filter((item) => item.severity === 'error').length
  const warningCount = issues.filter((item) => item.severity === 'warning').length
  const verdict = errorCount > 0 ? 'FAIL' : (warningCount > 0 || partial ? 'WARN' : 'PASS')

  const review = {
    schema: 1,
    project: {
      name: validated.name,
      dir: validated.dir,
      id: validated.brief?.id ?? null,
      subject: validated.brief?.subject ?? null,
    },
    generatedAt: new Date().toISOString(),
    verdict,
    ok: verdict !== 'FAIL',
    partial,
    video: {
      path: video,
      probe,
      blank: {
        sampleFps: blank.sampleFps,
        sampledFrames: blank.sampledFrames,
        blankCount: blank.blankCount,
        blankTimes: blank.blankTimes,
        firstFrameBlank: blank.firstFrameBlank,
        blankRatio: blank.blankRatio,
      },
    },
    expected: {
      duration: expectedDuration,
      fps,
      frames: expectedFrames,
      totalFrames: validated.totalFrames,
      width: validated.width,
      height: validated.height,
      aspect: validated.aspect,
    },
    checks,
    issues,
    scenes: validated.scenes.map((scene) => ({
      id: scene.id,
      role: scene.role,
      start: scene.start,
      duration: scene.duration,
      frames: scene.frames,
      source: scene.source,
    })),
    warnings: validated.warnings,
    note: '本报告只做客观检查（probe/空镜/契约/一致性），不评审美分。',
  }

  const reviewJsonPath = join(validated.dir, REVIEW_JSON)
  const reviewPath = join(validated.dir, REVIEW_MARKDOWN)
  writeFileSync(reviewJsonPath, `${JSON.stringify(review, null, 2)}\n`, 'utf8')
  writeFileSync(reviewPath, renderReviewMarkdown(review), 'utf8')

  return {
    ok: review.ok,
    project: validated.name,
    dir: validated.dir,
    verdict,
    partial,
    reviewPath,
    reviewJsonPath,
    video,
    checks,
    issues,
    probe,
    blank: review.video.blank,
    elapsedMs: Date.now() - startedAt,
  }
}

function renderReviewMarkdown(review) {
  const videoRel = toPosix(relative(review.project.dir, review.video.path))
  const lines = []
  lines.push(`# REVIEW · ${review.project.id ?? review.project.name}`)
  lines.push('')
  lines.push(`- project: \`${toPosix(review.project.dir)}\``)
  lines.push(`- subject: ${review.project.subject ?? '—'}`)
  lines.push(`- 视频: \`${videoRel}\``)
  lines.push(`- 生成: ${review.generatedAt}`)
  lines.push(`- 结论: **${review.verdict}**${review.partial ? '（短样本，未覆盖全片）' : ''}`)
  lines.push('')
  lines.push('## 规格')
  lines.push('')
  lines.push(`- 时长: ${formatSeconds(review.video.probe.duration)} / plan ${formatSeconds(review.expected.duration)}`)
  lines.push(`- 帧率: ${review.video.probe.fps}fps（CFR: ${review.video.probe.cfr ? 'yes' : 'NO'}）`)
  lines.push(`- 帧数: ${review.video.probe.frames} / 计划 ${review.expected.frames}`)
  lines.push(`- 分辨率: ${review.video.probe.width}x${review.video.probe.height} / 期望 ${review.expected.width}x${review.expected.height}（${review.expected.aspect}）`)
  lines.push(`- 编码: ${review.video.probe.codec ?? '?'} / ${review.video.probe.pixFmt ?? '?'}`)
  const audioProbe = review.video.probe.audio
  lines.push(`- 音轨: ${audioProbe?.present
    ? `${audioProbe.codec ?? '?'} ${audioProbe.sampleRate ?? '?'}Hz ${audioProbe.channels ?? '?'}ch`
    : '无（静音；用 motion_audio_mix 压入旁白/bgm/音效）'}`)
  lines.push('')
  lines.push('## 空镜')
  lines.push('')
  lines.push(`- 采样: ${review.video.blank.sampledFrames} 帧 @ ${review.video.blank.sampleFps}fps`)
  lines.push(`- 空镜数: ${review.video.blank.blankCount}`)
  lines.push(`- 首帧非空: ${review.video.blank.firstFrameBlank ? 'NO' : 'yes'}`)
  if (review.video.blank.blankTimes.length > 0) {
    lines.push(`- 空镜时间: ${review.video.blank.blankTimes.slice(0, 20).map((time) => `${time}s`).join(', ')}`)
  }
  lines.push('')
  lines.push('## 检查')
  lines.push('')
  lines.push('| 检查 | 结果 | 说明 |')
  lines.push('|---|---|---|')
  for (const check of review.checks) {
    lines.push(`| ${check.id} | ${check.ok ? 'PASS' : (check.message?.includes('短样本') || check.id === 'video.codec' ? 'WARN' : 'FAIL')} | ${escapeCell(check.message)} |`)
  }
  lines.push('')
  if (review.scenes.length) {
    lines.push('## 时间线')
    lines.push('')
    lines.push('| scene | role | start | duration | frames | source |')
    lines.push('|---|---|---|---|---|---|')
    for (const scene of review.scenes) {
      lines.push(`| ${scene.id} | ${scene.role} | ${scene.start}s | ${scene.duration}s | ${scene.frames} | \`${scene.source}\` |`)
    }
    lines.push('')
  }
  lines.push('## 问题')
  lines.push('')
  const errors = review.issues.filter((item) => item.severity === 'error')
  const warnings = review.issues.filter((item) => item.severity !== 'error')
  if (errors.length === 0 && warnings.length === 0) {
    lines.push('- 无。')
  } else {
    if (errors.length > 0) {
      lines.push(`### P0（阻塞交付，${errors.length}）`)
      lines.push('')
      for (const issue of errors) lines.push(`- ${issue.message}`)
      lines.push('')
    }
    if (warnings.length > 0) {
      lines.push(`### P1/P2（可修，${warnings.length}）`)
      lines.push('')
      for (const issue of warnings) lines.push(`- ${issue.message}`)
      lines.push('')
    }
  }
  if (review.warnings?.length) {
    lines.push('## 项目 warning')
    lines.push('')
    for (const warning of review.warnings) lines.push(`- ${warning}`)
    lines.push('')
  }
  lines.push('> 本报告只做客观检查（probe/空镜/契约/一致性），不评审美分。审美自检见 skills/motion-review。')
  lines.push('')
  return lines.join('\n')
}

/**
 * 转义 Markdown 表格单元格：先转义反斜杠（否则 `\|` 会被后续规则二次转义），
 * 再转义竖线、换行，并把 `<`/`>` 变成 HTML 实体，避免报告里的文本被当成 HTML 渲染。
 * @param {unknown} text
 * @returns {string}
 */
function escapeCell(text) {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n?|\n/g, ' ')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** 测试用：断言 Markdown 表格转义（反斜杠 / 竖线 / 换行 / HTML）。 */
export { escapeCell as _escapeCell }
