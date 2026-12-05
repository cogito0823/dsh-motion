/**
 * 仓库结构契约的单一事实来源。
 *
 * 以前 test/run-all.mjs、scripts/smoke.mjs、scripts/check-package.mjs 各自维护一份
 * “必需文件 / 模块”清单，新增或改名时容易漏改其中一处。这里统一导出清单；
 * 检查脚本只读这里，不再重复写死路径。
 *
 * 本模块只含数据，不做任何 I/O。
 */

/** lib/html 下必须存在的契约模块（不含旧渲染器）。 */
export const LIB_HTML_MODULES = [
  'project.js',
  'render.js',
  'audit.js',
  'review.js',
  'doctor.js',
  'library.js',
  'brief-gate.js',
  'errors.js',
]

/** 插件入口。 */
export const LIB_INDEX = 'lib/index.js'

/** 至少需要注册的 skills。 */
export const REQUIRED_SKILLS = [
  'skills/motion-director/SKILL.md',
  'skills/motion-review/SKILL.md',
]

/** 发布必需文件（仓库内检查，label 用于报错）。 */
export const PACKAGE_REQUIRED_FILES = [
  ['README.md', 'English README'],
  ['docs/README.zh.md', 'Simplified Chinese README (translation)'],
  ['LICENSE', 'license text'],
  ['NOTICE.md', 'third-party notices'],
  ['ARCHITECTURE.md', 'architecture document'],
  ['cordis.patch.yml', 'DSH bundle patch'],
  [LIB_INDEX, 'plugin entry'],
  ['locale/en.json', 'English locale'],
  ['locale/zh.json', 'Chinese locale'],
  ['skills', 'skills directory'],
]

/** tarball 里必须出现的文件。 */
export const PACKAGE_REQUIRED_PACK_FILES = [
  'README.md',
  'docs/README.zh.md',
  'LICENSE',
  'NOTICE.md',
  'ARCHITECTURE.md',
  'cordis.patch.yml',
  LIB_INDEX,
  'locale/en.json',
  'locale/zh.json',
  'package.json',
]

/** 文档门禁必须存在的文档。 */
export const REQUIRED_DOCS = [
  'README.md',
  'ARCHITECTURE.md',
  'NOTICE.md',
  'LICENSE',
  'docs/plugin/PLAN.md',
  'docs/plugin/SCHEMA.md',
]

/** 验收项目（test/fixtures/acceptance/<slug>/）。 */
export const ACCEPTANCE_PROJECTS = ['sky-blue', 'matrix']

/** 每个验收项目必须有的项目文件。 */
export const ACCEPTANCE_PROJECT_FILES = ['brief.json', 'plan.json', 'scenes.json']

/** 个别验收项目的额外文件（storyboard 目前只有 sky-blue 有）。 */
export const ACCEPTANCE_PROJECT_EXTRA = {
  'sky-blue': ['storyboard.json'],
}

/** `npm test` 运行的测试文件，顺序即输出顺序（与 test/run-all.mjs、覆盖率脚本一致）。 */
export const TEST_FILES = [
  'test/plugin-html.test.mjs',
  'test/render-hardening.test.mjs',
  'test/audio.test.mjs',
  'test/music.test.mjs',
]
