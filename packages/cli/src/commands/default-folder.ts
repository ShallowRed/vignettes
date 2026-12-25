import type { CommandRun } from '../usage.ts'
import { folderSegments } from '@vignettes/core/deck'
import { PROJECTS } from '../api.ts'
import { CliError, noDefaultFolderMessage } from '../messages.ts'
import { canCreateDeckIn } from '../push-plan.ts'
import { callInstance } from '../remote.ts'
import { openSpace } from '../space.ts'

/**
 * Shows, sets or removes the default folder of a space on this machine, in
 * `folders.json`. With a path, it keeps a folder the space lists and where the
 * account may create a deck.
 */
export const defaultFolder: CommandRun = async (input) => {
  const { operands, options, output } = input
  const [slug] = operands
  if (slug !== undefined && options.clear)
    throw new CliError('unexpected-operand', slug)
  if (slug !== undefined && !folderSegments(slug))
    throw new CliError('invalid-folder-slug', slug)
  const { call, key, role, storage } = await openSpace(input)

  if (slug === undefined) {
    if (options.clear)
      await storage.setDefaultFolder(key, undefined)
    const folder = await storage.defaultFolder(key)
    output.print(folder ? `The default folder of ${call.address} on this machine is ${folder}.` : noDefaultFolderMessage(call.address))
    return output.finish([{ folder: folder ?? null }])
  }

  const folder = (await callInstance(PROJECTS, call)).find(project => project.slug === slug)
  if (!folder || !canCreateDeckIn(folder, role === 'editor'))
    throw new CliError('folder-refused', call.address, slug)
  await storage.setDefaultFolder(key, slug)
  output.print(`The default folder of ${call.address} on this machine is ${slug}: push creates in it each deck whose folder neither --folder nor the project key names.`)
  output.finish([{ folder: slug }])
}
