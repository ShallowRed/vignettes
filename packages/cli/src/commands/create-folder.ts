import type { CommandRun } from '../usage.ts'
import { FOLDER_LIMIT_REFUSAL, folderSegments, parentOf } from '@vignettes/core/deck'
import { CREATE_FOLDER } from '../api.ts'
import { CliError } from '../messages.ts'
import { callInstance } from '../remote.ts'
import { openSpace } from '../space.ts'

/**
 * Creates a folder in a space at the path of the operand, `folder` or
 * `folder/subfolder`, with the title of `--title`, else the last segment. A
 * token of the scope read stops before the creation, and a path that a folder
 * holds stops with `folder-taken`. The instance controls the depth and the
 * number of folders.
 */
export const createFolder: CommandRun = async (input) => {
  const { operands, options, output } = input
  const path = operands[0]!
  const segments = folderSegments(path)
  if (!segments)
    throw new CliError('invalid-folder-slug', path)
  const slug = segments.at(-1)!
  const parent = parentOf(path)
  const { call, scope } = await openSpace(input)
  if (scope === 'read')
    throw new CliError('folder-read-scope', call.origin)
  const title = (options.title as string | undefined)?.trim() || slug
  // An instance without subfolders answers 400 to a body that names a parent.
  const created = await callInstance(CREATE_FOLDER, call, {
    json: { title, ...(parent && { parent }), slug },
    reasons: { [FOLDER_LIMIT_REFUSAL]: 'folder-limit' },
    refusals: { 409: 'folder-taken', ...(parent && { 400: 'folder-parent-refused' as const }) },
  })
  const result = { slug: created.slug, title: created.title ?? title }
  output.print(`Created the folder ${result.slug} on ${call.address}: ${result.title}`)
  output.finish([result])
}
