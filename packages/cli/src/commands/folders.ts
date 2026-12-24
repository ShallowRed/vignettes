import type { CommandRun } from '../usage.ts'
import { PROJECTS } from '../api.ts'
import { noFolderMessage } from '../messages.ts'
import { oneLine } from '../output.ts'
import { callInstance } from '../remote.ts'
import { openSpace } from '../space.ts'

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
  /** The folder is the default folder of the space on this machine. */
  default: boolean
}

/** `create`, `read`, or `-` on an instance that does not say whether the account may create a deck in the folder. */
const createText = ({ canCreateDeck }: ListedFolder) => canCreateDeck === null ? '-' : canCreateDeck ? 'create' : 'read'

/** Lists the folders the account of the token sees in a space, in the order of the answer. */
export const folders: CommandRun = async (input) => {
  const { output } = input
  const { call, key, storage } = await openSpace(input)
  const fallback = await storage.defaultFolder(key)
  const listed: ListedFolder[] = (await callInstance(PROJECTS, call)).map(folder => ({
    slug: folder.slug,
    parent: folder.parent ?? null,
    title: folder.title || folder.slug,
    grant: folder.myGrant ?? null,
    canCreateDeck: folder.canCreateDeck ?? null,
    default: folder.slug === fallback,
  }))
  output.print(listed.length
    ? listed.map(folder => [folder.slug, createText(folder), oneLine(folder.title), ...(folder.default ? ['(default)'] : [])].join('  ')).join('\n')
    : noFolderMessage(call.address))
  output.finish(listed)
}
