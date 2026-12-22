/**
 * Give a space another name in its addresses, and with `--title`, the title the
 * studio shows. The earlier names stay its own: their addresses keep answering,
 * and no other space takes them. The current name as the new one changes the
 * title alone.
 *
 *   node scripts/space-rename.ts <current or earlier name> <new name> [--title="Équipe design"]
 */
import process from 'node:process'
import { parseArgs } from 'node:util'
import { describeDatabase } from '../layers/studio/server/db/config.ts'
import { openDatabaseFile } from '../layers/studio/server/db/open.ts'
import { isSpaceName, studioLabel } from '../layers/studio/shared/origins/space-address.ts'
import { scriptDatabaseConfig } from './lib/database.ts'

const { positionals: [from, to], values: { title } } = parseArgs({ allowPositionals: true, options: { title: { type: 'string' } } })
if (!from || !to || title === '') {
  console.error('Usage : node scripts/space-rename.ts <nom> <nouveau nom> [--title="<titre>"]')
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
  await spaces.rename(space.id, to, title)
  const renamed = to !== space.slug
  console.log(`espace ${space.id} « ${title ?? space.name} » : ${renamed ? `${space.slug} devient ${to}` : `garde le nom ${to}`} dans ${describeDatabase(config)}`)
  if (renamed)
    console.log(`${to}.<domaine des decks> demande un enregistrement DNS et un certificat avant de servir.`)
  // `default`, the name the migration gave, has never been in an address.
  if (renamed && isSpaceName(space.slug))
    console.log(`Garder ceux de ${space.slug} : ses anciennes adresses redirigent.`)
}
finally {
  await database.close()
}
