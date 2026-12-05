// ESLint flat config for dsh-motion.
//
// The plugin has no runtime dependencies; ESLint and TypeScript are dev-only.
// Scope: repository JavaScript (Node ESM). Generated or local-only trees
// (rendered projects, caches, npm pack scratch dirs) are ignored.

import js from '@eslint/js'
import globals from 'globals'

/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    ignores: [
      'node_modules/**',
      '.cache/**',
      '.tmp-npm-pack/**',
      'coverage/**',
      'dsh-motion-projects/**',
      'v2/out/**',
      'v2/projects/**',
      '**/__pycache__/**',
      '**/*.d.ts',
    ],
  },
  js.configs.recommended,
  {
    // Scene fixtures are page code: they intentionally use browser globals.
    files: ['test/fixtures/**/*.{js,mjs}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        ...globals.node,
        // Node >= 22 exposes these, but `globals` may not list them.
        fetch: 'readonly',
        WebSocket: 'readonly',
        AbortSignal: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrors: 'none',
      }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
]
