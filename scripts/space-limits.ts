/**
 * Set what a space holds at most: its decks and as many folders, trash
 * included, and the weights of its texts and of its images in megabytes; `none`
 * lifts a limit. A limit left out stays as it is. A space past a lower limit
 * keeps what it holds, and takes no new deck, folder, publication or image. The
 * first space has no limit.
 *
 *   node scripts/space-limits.ts <current or earlier name> [--decks=<number|none>] [--texts=<megabytes|none>] [--images=<megabytes|none>]
 */
import process from 'node:process'
import { FIRST_SPACE, weightLabel } from '../layers/studio/shared/spaces/index.ts'
import { readArgs } from './lib/args.ts'
import { namedSpace, Refusal, withDatabase } from './lib/database.ts'

const { positionals: [name], values } = readArgs({ decks: { type: 'string' }, texts: { type: 'string' }, images: { type: 'string' } })
const isLimit = (value: string | undefined) => value === undefined || value === 'none' || /^\d{1,9}$/.test(value)
const given = [values.decks, values.texts, values.images]
if (!name || given.every(value => value === undefined) || !given.every(isLimit)) {
  console.error('Usage : space-limits <nom> [--decks=<nombre|none>] [--texts=<Mo|none>] [--images=<Mo|none>], avec au moins une des trois limites')
  process.exit(2)
}
const limit = (value: string, unit: number) => value === 'none' ? null : Number(value) * unit

await withDatabase(async (database, place) => {
  const { spaces } = database.instance
  const space = await namedSpace(database, name, place)
  if (space.id === FIRST_SPACE)
    throw new Refusal(`${name} est le premier espace de l'instance, qui n'a pas de limite.`)
  await spaces.setLimits(space.id, {
    ...(values.decks !== undefined && { deckLimit: limit(values.decks, 1) }),
    ...(values.texts !== undefined && { textLimitBytes: limit(values.texts, 1024 ** 2) }),
    ...(values.images !== undefined && { mediaLimitBytes: limit(values.images, 1024 ** 2) }),
  })
  const { deckLimit, textLimitBytes, mediaLimitBytes } = (await spaces.bySlug(name))!
  const decks = deckLimit === null ? 'présentations et dossiers sans limite' : `${deckLimit} présentations et autant de dossiers au plus, corbeille comprise`
  const texts = textLimitBytes === null ? 'textes sans limite' : `${weightLabel(textLimitBytes, 'fr')} de textes au plus, historique compris`
  const images = mediaLimitBytes === null ? 'images sans limite' : `${weightLabel(mediaLimitBytes, 'fr')} d'images au plus`
  console.log(`espace ${space.id} « ${space.name} » : ${decks}, ${texts}, ${images}, dans ${place}`)
})
