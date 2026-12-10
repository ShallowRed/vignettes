import type { CommandRun } from '../usage.ts'
import { folderSegments, parentOf } from '@vignettes/core/deck'
import { CREATE_FOLDER, CURRENT_TOKEN } from '../api.ts'
import { CliError } from '../messages.ts'
import { callInstance } from '../remote.ts'
import { resolveTarget } from '../target.ts'

/**
 * Creates a folder on the instance at the path of the operand, `folder` or
 * `folder/subfolder`, with the title of `--title`, else the last segment. A
 * token of the scope read stops before the creation, and a path that a folder
 * holds stops with `folder-taken`. The instance controls the depth.
 */
export const createFolder: CommandRun = async ({ operands, options, environment, output, keyring, fetch }) => {
  const path = operands[0]!
  const segments = folderSegments(path)
  if (!segments)
    throw new CliError('invalid-folder-slug', path)
  const slug = segments.at(-1)!
  const parent = parentOf(path)
  const { origin, token } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const call = { origin, token, fetch }
  if ((await callInstance(CURRENT_TOKEN, call)).scope === 'read')
    throw new CliError('folder-read-scope', origin)
  const title = (options.title as string | undefined)?.trim() || slug
  // An instance without subfolders answers 400 to a body that names a parent.
  const created = await callInstance(CREATE_FOLDER, call, {
    json: { title, ...(parent && { parent }), slug },
    refusals: { 409: 'folder-taken', ...(parent && { 400: 'folder-parent-refused' as const }) },
  })
  const result = { slug: created.slug, title: created.title ?? title }
  output.print(`Created the folder ${result.slug} on ${origin}: ${result.title}`)
  output.finish([result])
}
