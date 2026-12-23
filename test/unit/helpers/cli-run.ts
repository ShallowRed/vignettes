import type { CommandInput, CommandName, CommandRun } from '../../../packages/cli/src/usage.ts'
import process from 'node:process'
import { vi } from 'vitest'
import manifest from '../../../packages/cli/package.json' with { type: 'json' }
import { check } from '../../../packages/cli/src/commands/check.ts'
import { comments, replyComment, resolveComment } from '../../../packages/cli/src/commands/comments.ts'
import { createFolder } from '../../../packages/cli/src/commands/create-folder.ts'
import { defaultFolder } from '../../../packages/cli/src/commands/default-folder.ts'
import { folders } from '../../../packages/cli/src/commands/folders.ts'
import { freeze, unfreeze } from '../../../packages/cli/src/commands/freeze.ts'
import { list } from '../../../packages/cli/src/commands/list.ts'
import { login } from '../../../packages/cli/src/commands/login.ts'
import { logout } from '../../../packages/cli/src/commands/logout.ts'
import { pull } from '../../../packages/cli/src/commands/pull.ts'
import { push } from '../../../packages/cli/src/commands/push.ts'
import { set } from '../../../packages/cli/src/commands/set.ts'
import { whoami } from '../../../packages/cli/src/commands/whoami.ts'
import { createOutput } from '../../../packages/cli/src/output.ts'

const RUNS: Record<CommandName, CommandRun> = {
  'check': check,
  'login': login,
  'logout': logout,
  'whoami': whoami,
  'list': list,
  'folders': folders,
  'create-folder': createFolder,
  'default-folder': defaultFolder,
  'push': push,
  'pull': pull,
  'freeze': freeze,
  'unfreeze': unfreeze,
  'set': set,
  'comments': comments,
  'comments reply': replyComment,
  'comments resolve': resolveComment,
}

/** The answer of `GET /api/tokens/current` for the token of ann, on an instance whose addresses name no space. */
export function currentTokenAnswer({ role = 'editor', scope = 'write' }: { role?: string, scope?: string } = {}) {
  return { login: 'ann', role, name: 'CLI', prefix: 'vgt_witness-', scope, expiresAt: '2027-01-01T00:00:00.000Z' }
}

export type RunInput = Partial<Omit<CommandInput, 'output' | 'environment'>> & { environment?: Partial<CommandInput['environment']> }

/** Runs a command in the process as the entry point does, and gives its outputs and its exit code. */
export async function runCommand(name: CommandName, input: RunInput = {}) {
  let stdout = ''
  let stderr = ''
  const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout += String(chunk)
    return true
  })
  const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk)
    return true
  })
  const options = input.options ?? {}
  const output = createOutput({ cli: manifest.version, json: Boolean(options.json), command: name })
  try {
    await RUNS[name]({ operands: [], interactive: false, ...input, options, environment: { ci: false, ...input.environment }, output })
  }
  catch (error) {
    output.fail(error)
  }
  finally {
    out.mockRestore()
    err.mockRestore()
  }
  const code = process.exitCode
  process.exitCode = undefined
  return { code, stdout, stderr }
}
