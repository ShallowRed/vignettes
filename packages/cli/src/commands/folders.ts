import type { CommandRun } from '../usage.ts'
import { PROJECTS } from '../api.ts'
import { CliError, noFolderMessage } from '../messages.ts'
import { callInstance } from '../remote.ts'
import { resolveTarget } from '../target.ts'

/** A folder in the `--json` document of `folders`. */
export interface ListedFolder {
  /** The path of the folder, `folder` or `folder/subfolder`. */
  slug: string
  /** The top-level folder of a subfolder; null for a top-level folder. */
  parent: string | null
  /** The title of the folder, else its slug. */
  title: string
  /** The grant of the account on the folder; null when the account holds no grant on the folder, as an account of a global role. */
  grant: string | null
  /** The account may create a deck in the folder; null on an instance that does not say so. */
  canCreateDeck: boolean | null
  /** The folder is the default folder of the instance on this machine. */
  default: boolean
}

/** `create`, `read`, or `-` on an instance that does not say whether the account may create a deck in the folder. */
const createText = ({ canCreateDeck }: ListedFolder) => canCreateDeck === null ? '-' : canCreateDeck ? 'create' : 'read'

/** Lists the folders the account of the token sees on the instance, in the order of the answer. */
export const folders: CommandRun = async ({ options, environment, output, keyring, fetch }) => {
  const { origin, token, storage } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const fallback = await storage.defaultFolder(origin)
  const listed: ListedFolder[] = (await callInstance(PROJECTS, { origin, token, fetch })).map(folder => ({
    slug: folder.slug,
    parent: folder.parent ?? null,
    title: folder.title || folder.slug,
    grant: folder.myGrant ?? null,
    canCreateDeck: folder.canCreateDeck ?? null,
    default: folder.slug === fallback,
  }))
  output.print(listed.length
    ? listed.map(folder => [folder.slug, createText(folder), folder.title, ...(folder.default ? ['(default)'] : [])].join('  ')).join('\n')
    : noFolderMessage(origin))
  output.finish(listed)
}
