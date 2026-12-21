/**
 * Give a space another name in its addresses. The earlier names stay its own:
 * their addresses keep answering, and no other space takes them.
 *
 *   node scripts/space-rename.ts <current or earlier name> <new name>
 */
import process from 'node:process'
import { describeDatabase } from '../layers/studio/server/db/config.ts'
import { openDatabaseFile } from '../layers/studio/server/db/open.ts'
import { isSpaceName, studioLabel } from '../layers/studio/shared/origins/space-address.ts'
import { scriptDatabaseConfig } from './lib/database.ts'

const [from, to] = process.argv.slice(2)
if (!from || !to) {
  console.error('Usage : node scripts/space-rename.ts <nom> <nouveau nom>')
  process.exit(2)
}

if (to === studioLabel(process.env.NUXT_STUDIO_URL, process.env.NUXT_PUBLIC_DECKS_URL)) {
  console.error(`${to} : le studio porte ce nom sous le domaine des decks.`)
  process.exit(2)
}

const config = scriptDatabaseConfig([])
const database = await openDatabaseFile(config, { readonly: false })
try {
  const { spaces } = database.instance
  const space = await spaces.byName(from)
  if (!space)
    throw new Error(`Aucun espace ne porte le nom ${from} dans ${describeDatabase(config)}.`)
  await spaces.rename(space.id, to)
  console.log(`espace ${space.id} « ${space.name} » : ${space.slug} devient ${to} dans ${describeDatabase(config)}`)
  console.log(`${to}.<domaine des decks> demande un enregistrement DNS et un certificat avant de servir.`)
  // `default`, the name the migration gave, has never been in an address.
  if (isSpaceName(space.slug))
    console.log(`Garder ceux de ${space.slug} : ses anciennes adresses redirigent.`)
}
finally {
  await database.close()
}
