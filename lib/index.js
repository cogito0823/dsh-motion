/**
 * dsh-motion v4 —— Agent 为每支 brief 写 HTML/Canvas scene，插件负责校验/渲染/评审。
 *
 * 工具（完整参考：docs/en/TOOLS.md）：
 *   motion_doctor        环境；Node/ffmpeg/Chrome/字体/Lemo 索引（不依赖 Python）
 *   motion_library       搜 Lemo 风格参考（只读索引，不播放 demo）
 *   motion_brief_*       需求门禁：八题 → APPROVALS.json → 分阶段审批
 *   motion_html_frames   scene 工程抽帧 PNG + 静态契约审计
 *   motion_html_render   Chrome 逐帧 JPEG → image2pipe → ffmpeg → MP4（画面，无声；不落帧、不拼接）
 *   motion_narrate       narration.json → TTS + timing.json + captions.srt
 *   motion_audio_mix     bgm/cues/旁白 → master.wav，可 mux 进 MP4
 *   motion_review        probe + 空镜 + 契约一致性 → REVIEW.md / review.json
 *   motion_probe         已有成片的 CFR / 帧数 / 空镜 / 音轨扫描
 *
 * 项目契约见 docs/en/SCHEMA.md：
 *   <project>/{brief,plan,scenes}.json + scenes/<id>/index.html
 * 每个 scene 页面暴露 window.__ready / window.render(t)，禁止时间/随机/网络。
 *
 * 本文件只 import lib/html/**（纯 Node + v2 渲染层）与可选的 skills provider；
 * 不 import manimgx/Python 相关旧模块。
 */
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MotionError, toErrorPayload } from './html/errors.js'
import { doctor } from './html/doctor.js'
import { searchLibrary } from './html/library.js'
import { renderFrames, renderProject, probeVideo } from './html/render.js'
import { reviewProject } from './html/review.js'
import { briefFromAnswers, buildBriefQuestions, checkApprovals, gateModeOf, initApprovals, readApprovals, requireApproval, setStage } from './html/brief-gate.js'

const SCRIPTS_DIR = fileURLToPath(new URL('../scripts/', import.meta.url))

/** 运行包内 Node CLI，返回解析后的 JSON（stdout）或原始文本。 */
function runNodeScript(script, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(SCRIPTS_DIR, script), ...args], {
      cwd: options.cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    const timer = options.timeoutMs ? setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error(`${script} 超时（${options.timeoutMs}ms）`))
    }, options.timeoutMs) : null
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
    child.on('error', (error) => { if (timer) clearTimeout(timer); reject(error) })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      if (code !== 0) {
        reject(new Error(`${script} 退出码 ${code}${stderr.trim() ? `：${stderr.trim().slice(-2000)}` : ''}`))
        return
      }
      try { resolve(JSON.parse(stdout)) } catch { resolve(stdout) }
    })
  })
}

export const name = 'motion'
export const inject = ['tools']

const LOG_DIR = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'logs')

function log(message) {
  try {
    mkdirSync(LOG_DIR, { recursive: true })
    appendFileSync(join(LOG_DIR, 'motion.log'), `${new Date().toISOString()} ${message}\n`)
  } catch {
    // 日志失败不影响工具
  }
}

function asText(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  return [{ type: 'text', text }]
}

const textOutput = { schema: { type: 'string' }, render: (_args, value) => asText(value) }

/**
 * 从 Harness 服务里取会话工作目录；取不到就抛错，绝不回退到插件进程 cwd。
 * （插件进程 cwd 是 profile 目录，不能当项目集根。）
 */
export async function sessionCwd(ctx, exec) {
  const agent = exec?.agent
  const signal = exec?.signal

  try {
    const cwd = agent && ctx?.workingDirectory?.ensure
      ? await ctx.workingDirectory.ensure(agent, signal)
      : undefined
    if (typeof cwd === 'string' && cwd) return cwd
  } catch {
    // 服务没就绪/解析失败时继续走下面的兜底
  }

  const fromHeader = exec?.agent?.session?.header?.cwd
  if (typeof fromHeader === 'string' && fromHeader) return fromHeader

  const fallback = ctx?.workingDirectory?.defaultDirectory
  if (typeof fallback === 'string' && fallback) return fallback

  throw new Error(
    '无法确定会话工作目录：workingDirectory 服务、session.header.cwd、defaultDirectory 都不可用。\n'
      + '项目集需要 <会话 cwd>/dsh-motion-projects；请在会话内调用，或给工具传项目绝对路径。',
  )
}

/**
 * 工具调用时的 workspace：显式 config.workspace 优先，否则会话 cwd。
 * 拿不到时返回不带 workspace 的配置（绝对路径项目仍可工作，工具会给出明确提示）。
 */
export async function toolConfig(config = {}, ctx, exec) {
  if (config.workspace) return config
  try {
    const cwd = await sessionCwd(ctx, exec)
    return { ...config, workspace: cwd }
  } catch (error) {
    log(`workspace unavailable: ${error?.message ?? error}`)
    return config
  }
}

function errorText(error) {
  const payload = toErrorPayload(error)
  log(`tool error ${payload.code}: ${payload.message.split('\n')[0]}`)
  return JSON.stringify({ ok: false, error: payload }, null, 2)
}

/**
 * 注册 bundled skills provider（skills/<name>/SKILL.md）。
 *
 * 走动态 import + try/catch：skills 注册失败不能拖垮插件启动；
 * 该模块是纯 Node（无 Python/旧渲染依赖）。
 */
function registerBundledSkills(ctx) {
  const load = async (targetCtx) => {
    try {
      const moduleUrl = new URL('./skills.js', import.meta.url)
      const { registerSkills } = await import(moduleUrl.href)
      registerSkills(targetCtx, { log })
    } catch (error) {
      log(`skills provider skipped: ${error?.message ?? error}`)
    }
  }
  try {
    // 等 skills 服务就绪再注册；老 Harness 没有 inject 时直接尝试一次。
    if (typeof ctx.inject === 'function') {
      ctx.inject(['skills'], (skillsCtx) => { void load(skillsCtx) })
    } else {
      void load(ctx)
    }
  } catch (error) {
    log(`skills inject failed: ${error?.message ?? error}`)
    void load(ctx)
  }
}

/* -------------------------------------------------------------------------- */
/* 参数 schema 复用                                                            */
/* -------------------------------------------------------------------------- */

const projectProperty = {
  type: 'string',
  description: '项目名（会话内 dsh-motion-projects/<name>）、相对路径或绝对路径；目录需含 brief.json/plan.json/scenes.json',
}

const outputProperty = {
  type: 'string',
  description: '输出路径：抽帧时是帧目录（默认 <project>/out/frames）；渲染时是 MP4 文件或输出目录（默认 <project>/out/final.mp4）',
}

/* -------------------------------------------------------------------------- */
/* apply                                                                       */
/* -------------------------------------------------------------------------- */

export function apply(ctx, config = {}) {
  // skills provider：失败不影响工具（见 docs/en/DECISIONS.md D-010）。
  registerBundledSkills(ctx)

  ctx.tools.register({
    name: 'motion_doctor',
    description:
      '环境预检：Node / ffmpeg / ffprobe / Chrome / 中文字体 / Lemo 风格索引 / 渲染层是否就绪。'
      + '返回 {ok,ready,checks,warnings,hints}；开工前跑一次。v4 管线不需要 Python/venv。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: textOutput,
    timeoutMs: 120_000,
    async execute() {
      const result = await doctor()
      log(`doctor ok=${result.ok} ${result.elapsedMs}ms warnings=${result.warnings.length}`)
      return JSON.stringify(result, null, 2)
    },
  })

  ctx.tools.register({
    name: 'motion_library',
    description:
      '搜索 Lemo 风格参考（只读 v2/library/lemo/index.json，99 个风格；不下载、不播放 demo）。'
      + '返回 top N + 匹配 reasons + STYLE.md/tokens 参考入口；空 query 返回分类概览和 needsInput。'
      + 'agent 用它选 1–3 个风格参考，然后自己写全新 scene，不复制 demo 内容。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词：风格名/中文名/分类/demo 标题，如 "blueprint"、"art deco"、"title"' },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: '返回条数，默认 8' },
      },
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 30_000,
    async execute(args) {
      const result = searchLibrary(args.query ?? '', { limit: args.limit })
      log(`library query=${JSON.stringify(args.query ?? '')} hits=${result.results.length} needsInput=${result.needsInput}`)
      return JSON.stringify(result, null, 2)
    },
  })

  ctx.tools.register({
    name: 'motion_narrate',
    description:
      '旁白 TTS：读项目 narration.json，逐句合成 audio/<provider>/l*.mp3 + timing.json + captions.srt。'
      + '默认走 narration.json 的 provider；macOS 可用 say 离线兜底，edge 需要 Python edge-tts。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        provider: { type: 'string', enum: ['edge', 'say'], description: '覆盖 narration.json 的 provider' },
        voice: { type: 'string', description: '覆盖音色；say 可用 Tingting' },
        rate: { type: 'string', description: '语速；edge 用 +0%，say 用 210' },
        force: { type: 'boolean', description: '忽略缓存重新合成' },
        out: { type: 'string', description: '音频输出目录（默认 <project>/audio/<provider>）' },
        python: { type: 'string', description: 'edge-tts 的 Python 路径' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 15 * 60 * 1000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        const location = (await import('./html/project.js')).resolveProjectPath(args.project, {
          workspace: callConfig.workspace,
          mustExist: true,
        })
        const argv = [location.dir, '--json']
        if (args.provider) argv.push('--provider', args.provider)
        if (args.voice) argv.push('--voice', args.voice)
        if (args.rate) argv.push('--rate', String(args.rate))
        if (args.force) argv.push('--force')
        if (args.out) argv.push('--out', args.out)
        if (args.python) argv.push('--python', args.python)
        const result = await runNodeScript('narrate.mjs', argv, { cwd: callConfig.workspace, timeoutMs: 15 * 60 * 1000 })
        log(`narrate ${location.dir} provider=${result.provider ?? '?'} lines=${result.lines?.length ?? '?'}`)
        return JSON.stringify({ ok: true, ...result }, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_audio_mix',
    description:
      '混音/压片：读 scenes.json 的 audio（bgm + 按 scene 卡点、BPM 量化的 cues）渲染音效层；bgm=auto 时自动检索 CC0 曲目并快照，'
      + '和旁白 timing.json 一起混成 master.wav（-14 LUFS），可把音轨 mux 进已渲染 MP4。'
      + '没有旁白也能用；需要 ffmpeg/ffprobe；默认 python3 + numpy。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        video: { type: 'string', description: '要压入音轨的 MP4；默认 <project>/out/final.mp4（存在才压）' },
        out: { type: 'string', description: '有视频时是输出 MP4（默认 <video>-narrated.mp4）；无视频时是 master.wav 路径' },
        music: { type: 'string', description: '覆盖 audio.bgm.src 的音乐文件' },
        musicGainDb: { type: 'number', description: '音乐叠加增益 dB；默认用 audio.bgm.gainDb，否则自动对齐旁白电平' },
        sfx: { type: 'string', description: '现成音效 stem；默认按 audio.cues 重新渲染' },
        cues: { type: 'boolean', description: '是否读 audio.cues 渲染音效层（默认 true）' },
        duration: { type: 'number', description: '成片时长（秒）；默认读 timing.json / plan.json' },
        python: { type: 'string', description: '带 numpy 的 Python 路径（默认 python3）' },
        lufs: { type: 'number', description: '目标响度 LUFS（默认 -14）' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 15 * 60 * 1000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        const location = (await import('./html/project.js')).resolveProjectPath(args.project, {
          workspace: callConfig.workspace,
          mustExist: true,
        })
        const defaultVideo = join(location.dir, 'out', 'final.mp4')
        const video = args.video ?? (existsSync(defaultVideo) ? defaultVideo : null)
        const argv = [location.dir, '--json']
        if (args.cues !== false) argv.push('--cues')
        if (video) argv.push('--mux', video)
        if (args.out) argv.push(video ? '--mux-out' : '--out', args.out)
        if (args.sfx) argv.push('--sfx', args.sfx)
        if (args.music) argv.push('--music', args.music)
        if (args.musicGainDb !== undefined) argv.push('--music-gain-db', String(args.musicGainDb))
        if (args.duration !== undefined) argv.push('--duration', String(args.duration))
        if (args.python) argv.push('--python', args.python)
        if (args.lufs !== undefined) argv.push('--lufs', String(args.lufs))
        const result = await runNodeScript('mix.mjs', argv, { cwd: callConfig.workspace, timeoutMs: 15 * 60 * 1000 })
        log(`audio mix ${location.dir} mux=${result.mux ?? '?'}`)
        return JSON.stringify({ ok: true, ...result }, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_brief_questions',
    description:
      '需求门禁第 1 步：返回条件题（观众/风格/是否旁白/要旁白才问字幕/背景音/时长/画幅/帧率）。'
      + '只出帧时不问背景音。Agent 必须把适用题全部交给用户确认，不能自己默认；确认后再调 motion_brief_approve。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        briefText: { type: 'string', description: '原始需求文本，用于推断推荐项；不会自动落账' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 60_000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        const questions = buildBriefQuestions(args.briefText ?? '')
        return JSON.stringify({
          ok: true,
          project: args.project,
          questionCount: questions.length,
          questions,
          next: '把适用题交给用户选择；收齐后调 motion_brief_approve({ project, answers })',
          workspace: callConfig.workspace ?? null,
        }, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_brief_approve',
    description:
      '需求门禁第 2 步：把用户确认的条件题答案写入项目 APPROVALS.json。'
      + '未 approved 的项目，motion_html_frames / motion_html_render 会拒绝执行。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        answers: {
          type: 'object',
          description: '答案：audience/style（custom 需 styleText）/narration；要旁白还要 captions；另有 bgm（none/file/auto，synth 为旧值）、duration/aspect/fps',
          additionalProperties: true,
        },
        briefText: { type: 'string', description: '原始需求文本，可选' },
        confirmation: { type: 'string', description: 'ask_user_question 的 id；requirements approved 必须带' },
        note: { type: 'string', description: '确认备注' },
      },
      required: ['project', 'answers', 'confirmation'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 60_000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        const questions = buildBriefQuestions(args.briefText ?? '')
        const answers = args.answers && typeof args.answers === 'object' ? args.answers : {}
        const preview = briefFromAnswers({ questions }, answers)
        const missing = questions
          .filter((question) => !(question.id === 'captions' && preview.delivery !== 'narrated'))
          .map((question) => question.id)
          .filter((id) => answers[id] === undefined || answers[id] === null || answers[id] === '')
        if (preview.style === 'custom' && !String(preview.styleText ?? '').trim()) missing.push('styleText')
        if (missing.length) {
          return JSON.stringify({
            ok: false,
            code: 'approval.required',
            message: `还有题没答完：缺 ${missing.join(', ')}`,
            missing,
            ...(missing.includes('bgm')
              ? { hint: 'bgm 是新增题：none=不要背景音 / file=用 <project>/bgm/ 里的文件 / auto=自动从 CC0 曲库挑（离线用合成垫）' }
              : {}),
            questions,
          }, null, 2)
        }
        const location = (await import('./html/project.js')).resolveProjectPath(args.project, {
          workspace: callConfig.workspace,
          mustExist: false,
        })
        const brief = briefFromAnswers({ questions }, answers)
        const mode = gateModeOf(brief.durationSec, brief.delivery)
        if (!readApprovals(location.dir).path) initApprovals(location.dir, mode)
        const result = setStage(location.dir, 'requirements', 'approved', {
          brief,
          confirmation: args.confirmation,
          note: args.note ?? '需求题已确认',
        })
        log(`brief approved ${location.dir} mode=${result.data.mode}`)
        return JSON.stringify({
          ok: true,
          project: location.name,
          approvalsPath: result.path,
          mode: result.data.mode,
          brief,
          stages: result.data.stages,
          next: '先写 scene；再用 motion_approvals set <stage> approved（requirements/start 需要 confirmation），全部 approved 后 motion_html_render',
        }, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_approvals',
    description:
      '分阶段审批：init/set/check/show。requirements 与 start 必须带 confirmation；'
      + '未全部 approved 时 motion_html_render 拒绝；改 requirements 会重置下游阶段。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        action: { type: 'string', enum: ['init', 'set', 'check', 'show'], description: '操作' },
        mode: { type: 'string', enum: ['light', 'standard', 'full'], description: 'init 模式；省略按 duration/delivery 推导' },
        stage: { type: 'string', description: 'set 的阶段：requirements/script/script_storyboard/storyboard/animatic/look/delivery/start' },
        status: { type: 'string', enum: ['pending', 'approved', 'rejected'], description: 'set 状态' },
        confirmation: { type: 'string', description: 'requirements/start approved 需要的 ask_user_question id' },
        note: { type: 'string', description: '备注' },
      },
      required: ['project', 'action'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 60_000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        const location = (await import('./html/project.js')).resolveProjectPath(args.project, {
          workspace: callConfig.workspace,
          mustExist: false,
        })
        if (args.action === 'init') {
          const current = readApprovals(location.dir)
          const mode = args.mode ?? 'standard'
          if (current.path) throw new MotionError('approval.invalid', `APPROVALS.json 已存在：${current.path}`)
          const result = initApprovals(location.dir, mode)
          return JSON.stringify({ ok: true, project: location.name, mode, approvalsPath: result.path, stages: result.data.stages }, null, 2)
        }
        if (args.action === 'set') {
          if (!args.stage || !args.status) throw new MotionError('approval.invalid', 'set 需要 stage + status')
          const result = setStage(location.dir, args.stage, args.status, {
            confirmation: args.confirmation,
            note: args.note,
          })
          return JSON.stringify({ ok: true, project: location.name, mode: result.data.mode, stage: args.stage, status: args.status, stages: result.data.stages }, null, 2)
        }
        const report = checkApprovals(args.project, { workspace: callConfig.workspace })
        return JSON.stringify({
          ok: report.report.status === 'approved',
          project: report.name,
          status: report.report.status,
          missing: report.report.missing,
          path: report.report.path,
          mode: report.report.data?.mode ?? null,
          brief: report.report.brief,
          stages: report.report.data?.stages ?? null,
        }, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_html_frames',
    description:
      '需求门禁通过后，对 agent 写的 scene 工程抽帧（PNG），同时做静态契约审计（window.render/__ready、禁止 Date.now/Math.random/网络）。'
      + '先看帧再迭代 scene：返回 PNG 路径 + 每 scene 的时间点 + issues。times 支持 "1.5"（全片秒）、'
      + '"title:1.5"（scene 局部秒）、"end"；省略时每个 scene 取中点一帧。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        times: {
          type: 'array',
          items: { type: 'string' },
          description: '抽帧时间点：全片秒 "2.5"、scene 局部 "title:1.0"、或 "end" / "title:end"；省略则每 scene 中点一帧',
        },
        out: outputProperty,
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 300_000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        requireApproval(args.project, { workspace: callConfig.workspace, action: 'motion_html_frames' })
        const result = await renderFrames(args.project, {
          workspace: callConfig.workspace,
          times: args.times,
          out: args.out,
        })
        log(`frames ${result.project} count=${result.frames.length} issues=${result.issues.length} ${result.elapsedMs}ms`)
        return JSON.stringify(result, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_html_render',
    description:
      '渲染 scene 工程为 MP4：headless Chrome 逐帧截 JPEG → ffmpeg image2pipe 直出（不落 PNG、不拼接）→ H.264/yuv420p/faststart → probe。'
      + '渲染前会跑静态审计，有硬契约错误直接拒绝并列出 scene。frames=N 只渲染前 N 帧做短样本调试。'
      + '返回 {mp4,frames,probe,issues,warnings}。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        out: outputProperty,
        frames: { type: 'integer', minimum: 1, description: '只渲染前 N 帧（调试短样本）；省略渲染全片' },
        width: { type: 'integer', minimum: 2, description: '覆盖宽度（默认按 aspect 推导）' },
        height: { type: 'integer', minimum: 2, description: '覆盖高度（默认按 aspect 推导）' },
        fps: { type: 'integer', minimum: 1, maximum: 120, description: '覆盖帧率（默认取 plan.fps）' },
        crf: { type: 'integer', minimum: 0, maximum: 51, description: 'H.264 CRF（默认 18；只影响体积/画质、不提速；交付 18，草稿/上传 20–22 体积约 −25~−43%）' },
        quality: { type: 'integer', minimum: 70, maximum: 100, description: 'JPEG 截图质量（默认 94；交付 90–94，草稿/短样本 80–85 约省 8–14% 时间；低 quality 会略增同 CRF 体积）' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 3_600_000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        requireApproval(args.project, { workspace: callConfig.workspace, action: 'motion_html_render' })
        const result = await renderProject(args.project, {
          workspace: callConfig.workspace,
          out: args.out,
          frames: args.frames,
          width: args.width,
          height: args.height,
          fps: args.fps,
          crf: args.crf,
          quality: args.quality,
        })
        log(`render ${result.mp4} frames=${result.frames}/${result.plannedFrames} ${result.duration}s ${result.elapsedMs}ms`)
        return JSON.stringify(result, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_review',
    description:
      '评审已渲染的成片：probe（时长/帧数/CFR/分辨率）+ 全片空镜采样 + 首帧非空 + plan/scene 一致性 + 静态审计，'
      + '写 <project>/REVIEW.md 和 <project>/review.json。不评审美分；返回 verdict PASS/WARN/FAIL + 检查清单。'
      + '默认检查 <project>/out/final.mp4；短样本渲染请传 video 且允许 partial。',
    parameters: {
      type: 'object',
      properties: {
        project: projectProperty,
        video: { type: 'string', description: '成片 mp4 路径（默认 <project>/out/final.mp4）' },
        allowPartial: { type: 'boolean', description: '允许短样本成片（帧数不足全片时不判 FAIL）；调试时可传 true' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 600_000,
    async execute(args, exec) {
      const callConfig = await toolConfig(config, ctx, exec)
      try {
        const result = await reviewProject(args.project, {
          workspace: callConfig.workspace,
          mp4: args.video,
          allowPartial: args.allowPartial === true,
        })
        log(`review ${result.project} verdict=${result.verdict} issues=${result.issues.length} ${result.elapsedMs}ms`)
        return JSON.stringify(result, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  ctx.tools.register({
    name: 'motion_probe',
    description:
      '成片自检：ffprobe 读时长/帧数/CFR/VFR/分辨率/音轨，再用 signalstats 全片采样查空镜和首帧非空。'
      + '已有 mp4 时用它做客观体检；返回 {probe,blank,issues}。',
    parameters: {
      type: 'object',
      properties: {
        video: { type: 'string', description: '要检查的 mp4 路径（绝对路径或相对当前目录）' },
        sampleFps: { type: 'integer', minimum: 1, maximum: 12, description: '空镜采样帧率，默认 4' },
      },
      required: ['video'],
      additionalProperties: false,
    },
    output: textOutput,
    timeoutMs: 300_000,
    async execute(args) {
      try {
        const result = await probeVideo(args.video, { sampleFps: args.sampleFps })
        log(`probe ${result.video} frames=${result.probe.frames} blank=${result.blank.blankCount} ${result.elapsedMs}ms`)
        return JSON.stringify(result, null, 2)
      } catch (error) {
        return errorText(error)
      }
    },
  })

  log('registered 11 tools: doctor, library, brief_questions, brief_approve, approvals, frames, render, narrate, audio_mix, review, probe')
}
