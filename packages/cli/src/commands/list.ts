import type { CommandRun } from '../usage.ts'
import { LIST_DECKS } from '../api.ts'
import { CliError } from '../messages.ts'
import { callInstance } from '../remote.ts'
import { resolveTarget } from '../target.ts'

/** A deck in the `--json` document of `list`. */
export interface ListedDeck {
  slug: string
  title: string
  /** The folder of the deck, its `project`. */
  folder: string | null
  status: string
  lifecycle: string | null
  published: boolean | null
  /** The account may edit the deck. */
  editable: boolean
  /** For a deck the account may edit: the draft differs from the published version. */
  unpublishedChanges: boolean | null
  theme: string | null
  family: string | null
  /** The label of the deck among the variants of its family. */
  variant: string | null
  /** The slug of the deck that replaces this one. */
  replacedBy: string | null
  /** The last change the account sees, as an ISO date. */
  updatedAt: string | null
}

/** Lists the decks the account of the token sees in the catalog of the instance, in the order of the catalog. */
export const list: CommandRun = async ({ options, environment, output, keyring, fetch }) => {
  const { origin, token } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const decks: ListedDeck[] = (await callInstance(LIST_DECKS, { origin, token, fetch })).map((deck) => {
    const editable = deck.canEdit === true
    return {
      slug: deck.slug,
      title: deck.title,
      folder: deck.project ?? null,
      status: deck.status,
      lifecycle: deck.lifecycle ?? null,
      published: deck.published ?? null,
      editable,
      unpublishedChanges: editable ? deck.unpublishedChanges === true : null,
      theme: deck.theme ?? null,
      family: deck.family ?? null,
      variant: deck.variantLabel ?? null,
      replacedBy: deck.supersededBy ?? null,
      updatedAt: deck.updatedAt === undefined ? null : new Date(deck.updatedAt).toISOString(),
    }
  })
  output.print(decks.length
    ? decks.map(deck => [deck.slug, deck.status, deck.folder ?? '-', deck.updatedAt?.slice(0, 10) ?? '-', deck.title].join('  ')).join('\n')
    : `The account of this token sees no deck on ${origin}.`)
  output.finish(decks)
}
