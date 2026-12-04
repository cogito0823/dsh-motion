#!/usr/bin/env node
/**
 * APPROVALS.json CLI（恢复 v0.10.x 的阶段门禁）。
 *
 *   node scripts/approvals.mjs init <project> --mode light
 *   node scripts/approvals.mjs set <project> requirements approved \
 *     --duration 30s --aspect 1920x1080 --fps 30fps --delivery silent \
 *     --style blueprint --audience high --narration none \
 *     --confirmation q_123 --note "用户确认"
 *   node scripts/approvals.mjs set <project> start approved --confirmation q_456
 *   node scripts/approvals.mjs check <project>
 *   node scripts/approvals.mjs show <project>
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { briefFromAnswers, buildBriefQuestions, checkApprovals, initApprovals, readApprovals, setStage } from '../lib/html/brief-gate.js'

function fail(message) { console.error(message); process.exit(1) }

function parse(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) { positional.push(arg); continue }
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) { flags[key] = true; continue }
    flags[key] = next
    i++
  }
  return { positional, flags }
}

const { positional, flags } = parse(process.argv.slice(2))
const [command, projectArg] = positional
if (!command || !projectArg) fail('用法: node scripts/approvals.mjs init|set|check|show <project> [选项]')
const project = resolve(projectArg)

if (command === 'init') {
  try {
    const mode = flags.mode ?? 'standard'
    const result = initApprovals(project, mode)
    console.log(`created ${result.path} (${mode})`)
    console.log(`stages: ${Object.keys(result.data.stages).join(' → ')}`)
  } catch (error) { fail(error.message) }
  process.exit(0)
}

if (command === 'set') {
  const [stage, status] = positional.slice(2)
  if (!stage || !status) fail('set 需要 <stage> <pending|approved|rejected>')
  try {
    const options = { confirmation: flags.confirmation, note: flags.note }
    if (stage === 'requirements' && status === 'approved') {
      const answers = {
        audience: flags.audience,
        style: flags.style,
        styleText: flags['style-text'],
        delivery: flags.delivery,
        duration: flags.duration,
        aspect: flags.aspect,
        fps: flags.fps,
        narration: flags.narration,
        captions: flags.captions,
      }
      options.brief = briefFromAnswers({ questions: buildBriefQuestions(flags.brief ?? '') }, answers)
    }
    const result = setStage(project, stage, status, options)
    console.log(`${stage} → ${status} (mode ${result.data.mode})`)
  } catch (error) { fail(error.message) }
  process.exit(0)
}

if (command === 'check') {
  try {
    const { report } = checkApprovals(project)
    console.log(JSON.stringify({ status: report.status, missing: report.missing, brief: report.brief, path: report.path }, null, 2))
    process.exit(report.status === 'approved' ? 0 : 1)
  } catch (error) { fail(error.message) }
}

if (command === 'show') {
  const path = join(project, 'APPROVALS.json')
  if (!existsSync(path)) fail(`${path} 不存在`)
  console.log(readFileSync(path, 'utf8'))
  process.exit(0)
}

fail(`未知命令: ${command}`)
