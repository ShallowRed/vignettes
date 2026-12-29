/**
 * Give a space another name in its addresses, and with `--title`, the title the
 * studio shows. The earlier names stay its own: their addresses keep answering,
 * and no other space takes them. The current name as the new one changes the
 * title alone. The script needs NUXT_STUDIO_URL and NUXT_PUBLIC_DECKS_URL, which
 * give the name of the studio under the deck domain, a name that no space takes.
 *
 *   node scripts/space-rename.ts <current or earlier name> <new name> [--title="Équipe design"]
 */
import process from 'node:process'
import { isSpaceName } from '../layers/studio/shared/origins/space-address.ts'
import { readArgs } from './lib/args.ts'
import { namedSpace, withDatabase } from './lib/database.ts'
import { refusedSpaceName } from './lib/space-name.ts'

const { positionals: [from, to], values } = readArgs({ title: { type: 'string' } })
const title = values.title?.trim()
if (!from || !to || title === '') {
  console.error('Usage : space-rename <nom> <nouveau nom> [--title="<titre>"]')
  process.exit(2)
}

const refused = refusedSpaceName(to)
if (refused) {
  console.error(refused)
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const { spaces } = database.instance
  const space = await namedSpace(database, from, place)
  await spaces.rename(space.id, to, title)
  const renamed = to !== space.slug
  console.log(`espace ${space.id} « ${title ?? space.name} » : ${renamed ? `${space.slug} devient ${to}` : `garde le nom ${to}`} dans ${place}`)
  if (renamed)
    console.log(`${to}.<domaine des decks> demande un enregistrement DNS et un certificat avant de servir.`)
  // `default`, the name the migration gave, has never been in an address.
  if (renamed && isSpaceName(space.slug))
    console.log(`Garder ceux de ${space.slug} : ses anciennes adresses redirigent.`)
})
