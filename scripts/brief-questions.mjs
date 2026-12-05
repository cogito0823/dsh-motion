#!/usr/bin/env node
/**
 * 需求门禁 CLI：固定八题（只出帧时 7 题，不问背景音）。
 *
 *   node scripts/brief-questions.mjs "双缝衍射科普，竖屏，3 分钟" --json
 */
import { buildBriefQuestions } from '../lib/html/brief-gate.js'

const args = process.argv.slice(2)
const json = args.includes('--json')
const brief = args.filter((arg) => arg !== '--json').join(' ').trim()
if (!brief) {
  console.error('用法: node scripts/brief-questions.mjs "<需求>" [--json]')
  process.exit(1)
}
const questions = buildBriefQuestions(brief)
if (json) {
  console.log(JSON.stringify({ brief, questionCount: questions.length, questions }, null, 2))
  process.exit(0)
}
console.log(`需求: ${brief}`)
console.log(`题数: ${questions.length}（八题；只出帧时 7 题）`)
for (const [index, question] of questions.entries()) {
  console.log(`\n${index + 1}. [${question.header}] ${question.question}`)
  for (const option of question.options) console.log(`   - ${option.label}：${option.description}`)
}
