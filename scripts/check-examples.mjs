#!/usr/bin/env node
/**
 * dsh-motion · example project checker.
 *
 * Validates every examples/<name>/ project with the same project + scene
 * contract used by the renderer. No Chrome/FFmpeg needed: this only parses
 * brief/plan/scenes, resolves scene sources, and runs the static audit.
 *
 * Usage: node scripts/check-examples.mjs
 */
import { readdirSync, existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { validateProject } from '../lib/html/project.js'
import { auditProject } from '../lib/html/audit.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXAMPLES = join(ROOT, 'examples')

function main() {
  if (!existsSync(EXAMPLES) || !statSync(EXAMPLES).isDirectory()) {
    console.log('[check-examples] no examples/ directory; nothing to check')
    return 0
  }
  const names = readdirSync(EXAMPLES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(EXAMPLES, entry.name, 'brief.json')))
    .map((entry) => entry.name)
    .sort()
  if (names.length === 0) {
    console.log('[check-examples] no example projects found; nothing to check')
    return 0
  }
  let failed = 0
  for (const name of names) {
    const dir = join(EXAMPLES, name)
    try {
      const project = validateProject(dir)
      const audit = auditProject(project)
      const errors = audit.errorCount
      const detail = `${project.duration}s · ${project.scenes.length} scenes · ${project.totalFrames} frames · audit ${errors} error(s)`
      if (errors > 0) {
        failed += 1
        console.error(`[check-examples] FAIL ${name}: ${detail}`)
        for (const issue of audit.issues.filter((item) => item.severity === 'error')) {
          console.error(`  - ${issue.scene ?? '?'}: ${issue.message}`)
        }
      } else {
        console.log(`[check-examples] PASS ${name}: ${detail}`)
      }
    } catch (error) {
      failed += 1
      console.error(`[check-examples] FAIL ${name}: ${error?.message ?? error}`)
    }
  }
  const summary = `${names.length - failed}/${names.length} example project(s) passed`
  if (failed > 0) {
    console.error(`[check-examples] FAIL: ${summary}`)
    return 1
  }
  console.log(`[check-examples] PASS: ${summary}`)
  return 0
}

process.exitCode = main()
