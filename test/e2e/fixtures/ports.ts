import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/**
 * The first of the four ports of the browser tests, those of the studio and of
 * the site: 3210 in a clone, and in a worktree, whose `.git` is a file, a port
 * drawn from its path between 20000 and 29996, below those that macOS and Linux
 * lend to outgoing connections. Two worktrees rarely draw the same port:
 * Playwright then stops a run that starts while the servers of the other answer.
 */
export function firstPort(): number {
  const worktree = statSync(resolve(ROOT, '.git'), { throwIfNoEntry: false })?.isFile()
  return worktree ? 20000 + 4 * (createHash('sha256').update(ROOT).digest().readUInt32BE() % 2500) : 3210
}
