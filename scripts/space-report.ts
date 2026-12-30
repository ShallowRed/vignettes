/**
 * List the spaces of the instance, erased ones excepted: number, name, kind,
 * state, owners with the number of their account, decks, and weights. With a
 * name, the members of that space too, whose numbers `account-suspension` and
 * `account-remove` take.
 *
 *   node scripts/space-report.ts [<current or earlier name>]
 */
import type { Database } from '../layers/studio/server/db/open.ts'
import type { Space } from '../layers/studio/server/db/ports.ts'
import process from 'node:process'
import { FIRST_SPACE, weightLabel } from '../layers/studio/shared/spaces/index.ts'
import { namedSpace, withDatabase } from './lib/database.ts'

/** No limit holds the texts of a space, which weigh on the database and its backups. */
const HEAVY_TEXTS = 200 * 1024 ** 2

const day = new Intl.DateTimeFormat('fr', { dateStyle: 'long' })

function stateOf({ suspension, closing }: Pick<Space, 'suspension' | 'closing'>): string {
  const states = [suspension !== null && `suspendu, motif « ${suspension} »`, closing && `supprimé le ${day.format(closing)}`].filter(Boolean)
  return states.join(', ') || 'ouvert'
}

async function describeSpace(database: Database, space: Space): Promise<string> {
  const { archive, members } = database.inSpace(space.id)
  const owners = (await members.list()).filter(member => member.role === 'owner')
  const { decks, textBytes, imageBytes, releasedBytes } = await archive.usage()
  return [
    `espace ${space.id} ${space.slug} « ${space.name} »`,
    space.kind === 'personal' ? 'personnel' : 'équipe',
    stateOf(space),
    space.publishes ? 'présentations publiques autorisées' : 'présentations privées',
    owners.length > 0 ? `propriétaires : ${owners.map(owner => `${owner.login} (compte ${owner.id}${owner.invited ? ', invité' : ''})`).join(', ')}` : 'sans propriétaire',
    `présentations : ${decks}`,
    `textes : ${weightLabel(textBytes, 'fr')}${textBytes > HEAVY_TEXTS ? ' (LOURD)' : ''}`,
    `images : ${weightLabel(imageBytes, 'fr')}${space.id === FIRST_SPACE ? ' (sans les plus anciennes)' : ''}${releasedBytes > 0 ? `, plus ${weightLabel(releasedBytes, 'fr')} d'images inutilisées` : ''}`,
  ].join(' ; ')
}

const [name, ...rest] = process.argv.slice(2)
if (rest.length > 0 || name?.startsWith('-')) {
  console.error('Usage : space-report [<nom>]')
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const { accounts, spaces } = database.instance
  if (!name) {
    for (const space of await spaces.list())
      console.log(await describeSpace(database, space))
    return
  }
  const space = await namedSpace(database, name, place)
  console.log(await describeSpace(database, space))
  for (const { id, login, role, invited } of await database.inSpace(space.id).members.list())
    console.log(`compte ${id} ${login} ; ${role}${invited ? ', invité' : ''} ; ${stateOf((await accounts.getAccount(id))!)}`)
})
