import type { CommandInput, CommandName, CommandRun } from '../../../packages/cli/src/usage.ts'
import process from 'node:process'
import { vi } from 'vitest'
import manifest from '../../../packages/cli/package.json' with { type: 'json' }
import { check } from '../../../packages/cli/src/commands/check.ts'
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

const RUNS: Record<CommandName, CommandRun> = { check, login, logout, whoami, list, 'folders': folders, 'create-folder': createFolder, 'default-folder': defaultFolder, push, pull, freeze, unfreeze, set }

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
