#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
const res = spawnSync(process.execPath, ['--test', 'v2/test/'], { stdio: 'inherit' })
process.exitCode = res.status ?? 1
