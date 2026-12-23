/**
 * Add a space to the database of the environment, with its owner: the account
 * of this GitHub username or Google email, invited when it never logged in. The
 * first space has its owner already: on a new instance, the first person who
 * logs in becomes it, and an account this script invites would take that rank.
 * A PGlite database takes one process at a time, so the development server
 * stops first; a SQLite database holds a single space.
 *
 *   node scripts/space-create.ts <name> --title="Équipe design" --owner=github:octocat
 *   node scripts/space-create.ts <name> --title="Équipe design" --owner=google:ann@example.org
 */
import process from 'node:process'
import { parseArgs } from 'node:util'
import { describeDatabase } from '../layers/studio/server/db/config.ts'
import { firstSpace, openDatabaseFile } from '../layers/studio/server/db/open.ts'
import { ProviderHandleSchema } from '../layers/studio/shared/access/handles.ts'
import { isSpaceName, studioLabel } from '../layers/studio/shared/origins/space-address.ts'
import { scriptDatabaseConfig } from './lib/database.ts'

function refuse(reason: string): never {
  console.error(reason)
  process.exit(2)
}

const { positionals: [slug], values } = parseArgs({ allowPositionals: true, options: { title: { type: 'string' }, owner: { type: 'string' } } })
const [provider, ...handle] = (values.owner ?? '').split(':')
const identity = ProviderHandleSchema.safeParse({ provider, handle: handle.join(':') })
if (!slug || !values.title || !identity.success)
  refuse('Usage : node scripts/space-create.ts <nom> --title="<titre>" --owner=<github:identifiant|google:adresse>')
if (!isSpaceName(slug))
  refuse(`${slug} : un nom d'espace s'écrit en minuscules, chiffres et tirets, et n'est pas réservé à l'instance.`)
if (slug === studioLabel(process.env.NUXT_STUDIO_URL, process.env.NUXT_PUBLIC_DECKS_URL))
  refuse(`${slug} : le studio porte ce nom sous le domaine des decks.`)
// Without the setting, the server refuses to start on a database of several spaces.
if (process.env.NUXT_SPACE_ADDRESSES !== '1')
  refuse('NUXT_SPACE_ADDRESSES=1 manque : sans ce réglage, le serveur refuse de démarrer sur une base de plusieurs espaces.')
const config = scriptDatabaseConfig([])
if (config.driver === 'sqlite')
  refuse('Une base SQLite contient un seul espace.')

const database = await openDatabaseFile(config, { readonly: false })
try {
  const { accounts, spaces } = database.instance
  // A run stopped between the space and its owner left a space without an owner, which this run completes.
  const earlier = await spaces.bySlug(slug)
  if (earlier && (earlier.slug !== slug || (await database.inSpace(earlier.id).members.list()).some(member => member.role === 'owner')))
    throw new Error(`Un espace porte ou a porté le nom ${slug}.`)
  if (!(await firstSpace(database).members.list()).some(member => member.role === 'owner'))
    throw new Error('Le premier espace n\'a pas de propriétaire : se connecter une première fois au studio.')
  const owner = await accounts.invite(identity.data)
  const space = earlier ?? await spaces.create({ slug, name: values.title })
  await database.inSpace(space.id).members.setRole(owner.id, 'owner')
  console.log(`espace ${space.id} « ${space.name} » ${earlier ? 'complété' : 'créé'} sous le nom ${space.slug} dans ${describeDatabase(config)}, propriétaire ${owner.login}${owner.invited ? ' (invité, première connexion attendue)' : ''}`)
}
finally {
  await database.close()
}
