import type { CommandRun } from '../usage.ts'
import { folderSegments } from '@vignettes/core/deck'
import { CURRENT_TOKEN, PROJECTS } from '../api.ts'
import { CliError, noDefaultFolderMessage } from '../messages.ts'
import { canCreateDeckIn } from '../push-plan.ts'
import { callInstance } from '../remote.ts'
import { openStorage, resolveInstance, resolveTarget } from '../target.ts'

/**
 * Shows, sets or removes the default folder of the instance on this machine,
 * in `folders.json`. Without a folder path, and with `--clear`, it sends no request
 * and reads no secret; with a path, it keeps a folder the instance lists and
 * where the account may create a deck.
 */
export const defaultFolder: CommandRun = async ({ operands, options, environment, output, keyring, fetch }) => {
  const [slug] = operands
  if (slug !== undefined && options.clear)
    throw new CliError('unexpected-operand', slug)
  const target = { instance: options.instance as string | undefined, environment, keyring }

  if (slug === undefined) {
    const storage = await openStorage(target)
    const origin = await resolveInstance(target, storage)
    output.setInstance(origin)
    if (options.clear)
      await storage.setDefaultFolder(origin, undefined)
    const folder = options.clear ? undefined : await storage.defaultFolder(origin)
    output.print(folder ? `The default folder of ${origin} on this machine is ${folder}.` : noDefaultFolderMessage(origin))
    return output.finish([{ folder: folder ?? null }])
  }

  if (!folderSegments(slug))
    throw new CliError('invalid-folder-slug', slug)
  const { origin, token, storage } = await resolveTarget(target)
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const call = { origin, token, fetch }
  const privileged = (await callInstance(CURRENT_TOKEN, call)).role === 'editor'
  const folder = (await callInstance(PROJECTS, call)).find(project => project.slug === slug)
  if (!folder || !canCreateDeckIn(folder, privileged))
    throw new CliError('folder-refused', origin, slug)
  await storage.setDefaultFolder(origin, slug)
  output.print(`The default folder of ${origin} on this machine is ${slug}: push creates in it each deck whose folder neither --folder nor the project key names.`)
  output.finish([{ folder: slug }])
}
