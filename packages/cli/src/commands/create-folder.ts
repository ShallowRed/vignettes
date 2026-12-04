import type { CommandRun } from '../usage.ts'
import { isDeckSlug } from '@vignettes/core/deck'
import { CREATE_FOLDER, CURRENT_TOKEN } from '../api.ts'
import { CliError } from '../messages.ts'
import { callInstance } from '../remote.ts'
import { resolveTarget } from '../target.ts'

/**
 * Creates a folder on the instance under the slug of the operand, with the
 * title of `--title`, else the slug. A token of the scope read stops before
 * the creation, and a slug that a folder holds stops with `folder-taken`.
 */
export const createFolder: CommandRun = async ({ operands, options, environment, output, keyring, fetch }) => {
  const slug = operands[0]!
  if (!isDeckSlug(slug))
    throw new CliError('invalid-folder-slug', slug)
  const { origin, token } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const call = { origin, token, fetch }
  if ((await callInstance(CURRENT_TOKEN, call)).scope === 'read')
    throw new CliError('folder-read-scope', origin)
  const title = (options.title as string | undefined)?.trim() || slug
  const created = await callInstance(CREATE_FOLDER, call, { json: { title, slug }, refusals: { 409: 'folder-taken' } })
  const result = { slug: created.slug, title: created.title ?? title }
  output.print(`Created the folder ${result.slug} on ${origin}: ${result.title}`)
  output.finish([result])
}
