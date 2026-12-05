#!/usr/bin/env node
/**
 * 自动配乐 CLI：
 *   node scripts/music.mjs pick <project>        检索/复用并落到 audio/bgm/selection.json
 *   node scripts/music.mjs discover <project>    只列候选，不下载（用来扩用户库/人工过目）
 *   node scripts/music.mjs show <project>        看当前快照
 *
 * 插件不维护曲目清单；检索走 Openverse（CC0 / 免 key），选中后快照到项目。
 * pick 失败时返回 ok:false（退出码 0），由 mix 回退合成垫。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import {
  detectMoods,
  isUsableTrack,
  pickTrack,
  queryForMood,
  readSelection,
  resolveAutoMusic,
  scoreTrack,
  searchTracks,
} from './lib/music.mjs'

const HELP = `用法: node scripts/music.mjs <pick|discover|show> <project> [选项]

  --json              输出机器可读结果
  --no-network        只用快照/用户库，不联网（pick）
  --mood <key>        覆盖情绪：calm / tension / uplift / tech / documentary / minimal
  --duration <sec>    覆盖成片时长
  --limit <n>         候选条数，默认 8（discover）
`

function parseArgs(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      args._.push(token)
      continue
    }
    const eq = token.indexOf('=')
    if (eq >= 0) {
      args[token.slice(2, eq)] = token.slice(eq + 1)
      continue
    }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) {
      args[key] = next
      i++
    } else {
      args[key] = true
    }
  }
  return args
}

function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function projectContext(project, args) {
  const brief = readJson(join(project, 'brief.json'), {})
  const plan = readJson(join(project, 'plan.json'), {})
  const duration = Number(args.duration ?? plan?.duration ?? brief?.duration ?? 30) || 30
  return { brief, plan, duration }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || args._.length < 2) {
    console.log(HELP)
    return
  }
  const [command, projectArg] = args._
  const project = resolve(projectArg)
  const { brief, duration } = projectContext(project, args)
  const moods = args.mood ? [String(args.mood)] : detectMoods(brief)

  if (command === 'show') {
    const selection = readSelection(project)
    if (!selection) throw new Error(`没有 selection.json：${join(project, 'audio/bgm/selection.json')}`)
    if (args.json) {
      console.log(JSON.stringify({ ok: true, selection }, null, 2))
      return
    }
    console.log(`${selection.title} — ${selection.creator}  [${selection.license}]`)
    console.log(`file   ${selection.file}`)
    console.log(`score  ${selection.score}  ${(selection.detail ?? []).join(' ')}`)
    console.log(`source ${selection.landingUrl || selection.sourceUrl}`)
    return
  }

  if (command === 'discover') {
    const queries = [...new Set(moods.map(queryForMood))].slice(0, 2)
    const { tracks, warnings } = await searchTracks(queries, { log: (line) => console.error(line) })
    const ctx = { moods, duration, seed: `${project}:${brief?.subject ?? ''}:${duration}` }
    const usable = tracks.filter((track) => isUsableTrack(track, ctx))
    const scored = usable
      .map((track) => ({ track, ...scoreTrack(track, ctx) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Number(args.limit ?? 8))
    const result = {
      ok: true,
      moods,
      queries,
      considered: tracks.length,
      usable: usable.length,
      candidates: scored.map((item) => ({
        id: item.track.id,
        title: item.track.title,
        creator: item.track.creator,
        license: item.track.license,
        duration: item.track.duration,
        score: item.score,
        detail: item.detail,
        url: item.track.landingUrl || item.track.url,
      })),
      warnings,
    }
    if (args.json) {
      console.log(JSON.stringify(result, null, 2))
      return
    }
    console.log(`moods ${moods.join(', ')}  queries ${queries.join(' / ')}  候选 ${result.considered} → 可用 ${usable.length}`)
    for (const item of result.candidates) {
      console.log(`${String(item.score).padStart(5)}  ${(item.duration / 1000).toFixed(0).padStart(4)}s  ${item.title.slice(0, 46)}  — ${item.creator}`)
      console.log(`       ${item.url}`)
    }
    for (const warning of warnings) console.error(`warn   ${warning}`)
    return
  }

  if (command === 'pick') {
    const picked = await resolveAutoMusic({
      projectDir: project,
      brief,
      duration,
      moods: args.mood ? [String(args.mood)] : undefined,
      noNetwork: Boolean(args['no-network']),
      log: (line) => console.error(line),
    })
    const selection = picked.selection ?? null
    const result = {
      ok: picked.ok,
      source: picked.source,
      moods: picked.moods,
      file: picked.file ?? null,
      selection: selection
        ? {
            id: selection.id,
            title: selection.title,
            creator: selection.creator,
            license: selection.license,
            licenseUrl: selection.licenseUrl,
            sourceUrl: selection.sourceUrl,
            landingUrl: selection.landingUrl,
            duration: selection.duration,
            score: selection.score,
            detail: selection.detail,
          }
        : null,
      warnings: picked.warnings ?? [],
      candidates: (picked.candidates ?? []).map((item) => ({
        id: item.track.id,
        title: item.track.title,
        creator: item.track.creator,
        score: item.score,
      })),
    }
    if (args.json) {
      console.log(JSON.stringify(result, null, 2))
      return
    }
    if (picked.ok) {
      console.log(`music  ${result.selection.title} — ${result.selection.creator}  [${result.selection.license}]  score=${result.selection.score}`)
      console.log(`file   ${result.file}`)
    } else {
      console.log('music  没选中（将回退合成垫）')
    }
    for (const warning of result.warnings) console.error(`warn   ${warning}`)
    return
  }

  throw new Error(`未知命令：${command}（可用 pick / discover / show）`)
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
