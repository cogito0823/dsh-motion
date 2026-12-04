import { homedir } from 'node:os'
import { join } from 'node:path'

/** Lemo demos are external assets: keep them out of the repo, in a user cache. */
export function lemoCacheRoot(explicit) {
  return explicit ?? process.env.DSH_MOTION_LEMO_CACHE ?? join(homedir(), '.cache', 'dsh-motion', 'lemo')
}

export function lemoCachedStyleDir(slug, options = {}) {
  return join(lemoCacheRoot(options.cacheRoot), slug)
}
