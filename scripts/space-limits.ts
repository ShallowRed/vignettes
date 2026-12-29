/**
 * Set what a space holds at most: its decks, trash included, and the weight of
 * its images in megabytes; `none` lifts a limit. A limit left out stays as it
 * is. A space past a lower limit keeps what it holds, and takes no new deck or
 * image. The first space has no limit.
 *
 *   node scripts/space-limits.ts <current or earlier name> [--decks=<number|none>] [--images=<megabytes|none>]
 */
import process from 'node:process'
import { parseArgs } from 'node:util'
import { describeDatabase } from '../layers/studio/server/db/config.ts'
import { openDatabaseFile } from '../layers/studio/server/db/open.ts'
import { FIRST_SPACE, weightLabel } from '../layers/studio/shared/spaces/index.ts'
import { scriptDatabaseConfig } from './lib/database.ts'

const { positionals: [name], values } = parseArgs({ allowPositionals: true, options: { decks: { type: 'string' }, images: { type: 'string' } } })
const isLimit = (value: string | undefined) => value === undefined || value === 'none' || /^\d{1,9}$/.test(value)
if (!name || (values.decks === undefined && values.images === undefined) || !isLimit(values.decks) || !isLimit(values.images)) {
  console.error('Usage : node scripts/space-limits.ts <nom> [--decks=<nombre|none>] [--images=<Mo|none>], avec au moins une des deux limites')
  process.exit(2)
}
const limit = (value: string, unit: number) => value === 'none' ? null : Number(value) * unit

const config = scriptDatabaseConfig([])
const database = await openDatabaseFile(config, { readonly: false })
try {
  const { spaces } = database.instance
  const space = await spaces.bySlug(name)
  if (!space)
    throw new Error(`Aucun espace ne porte le nom ${name} dans ${describeDatabase(config)}.`)
  if (space.id === FIRST_SPACE)
    throw new Error(`${name} est le premier espace de l'instance, qui n'a pas de limite.`)
  await spaces.setLimits(space.id, {
    ...(values.decks !== undefined && { deckLimit: limit(values.decks, 1) }),
    ...(values.images !== undefined && { mediaLimitBytes: limit(values.images, 1024 ** 2) }),
  })
  const { deckLimit, mediaLimitBytes } = (await spaces.bySlug(name))!
  const decks = deckLimit === null ? 'présentations sans limite' : `${deckLimit} présentations au plus, corbeille comprise`
  const images = mediaLimitBytes === null ? 'images sans limite' : `${weightLabel(mediaLimitBytes, 'fr')} d'images au plus`
  console.log(`espace ${space.id} « ${space.name} » : ${decks}, ${images}, dans ${describeDatabase(config)}`)
}
finally {
  await database.close()
}
