/**
 * Suspend a space (`on`): it answers nobody, and its owner reads the reason with
 * the contact address of the instance. `off` opens it again as it was. The decks,
 * the drafts and the members stay. The server reads the state at each request,
 * and closes an open editor within 30 seconds. The first space stays open.
 *
 *   node scripts/space-suspension.ts <current or earlier name> on <reason>
 *   node scripts/space-suspension.ts <current or earlier name> off
 */
import process from 'node:process'
import { FIRST_SPACE } from '../layers/studio/shared/spaces/index.ts'
import { namedSpace, Refusal, withDatabase } from './lib/database.ts'
import { readSuspension } from './lib/suspension.ts'

const [name, ...state] = process.argv.slice(2)
const suspension = readSuspension(state)
if (!name || !suspension) {
  console.error('Usage : space-suspension <nom> on <motif>, ou <nom> off')
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const { spaces } = database.instance
  const space = await namedSpace(database, name, place)
  if (space.id === FIRST_SPACE)
    throw new Refusal(`${name} est le premier espace de l'instance, qui reste ouvert.`)
  await spaces.setSuspension(space.id, suspension.reason)
  const { suspension: inForce } = await spaces.state(space.id)
  const state = suspension.reason === null && inForce !== null ? 'suspendu avec le compte qui l\'a créé' : 'suspendu'
  console.log(`espace ${space.id} « ${space.name} » : ${inForce === null ? 'ouvert' : `${state}, motif « ${inForce} »`} dans ${place}`)
})
