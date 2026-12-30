/**
 * Name an owner of a team: the account of this GitHub username or Google email,
 * invited when it never logged in. A person who has opened the space owns it at
 * once, another one from their first visit. The present owners stay. The owners
 * of the first space, who have rights on the instance, are named in the studio.
 *
 *   node scripts/space-owner.ts <current or earlier name> --owner=github:octocat
 *   node scripts/space-owner.ts <current or earlier name> --owner=google:ann@example.org
 */
import process from 'node:process'
import { FIRST_SPACE } from '../layers/studio/shared/spaces/index.ts'
import { readArgs } from './lib/args.ts'
import { namedSpace, Refusal, withDatabase } from './lib/database.ts'
import { inviteOwner, readHandle } from './lib/owner.ts'

const { positionals: [name], values } = readArgs({ owner: { type: 'string' } })
const identity = readHandle(values.owner)
if (!name || !identity) {
  console.error('Usage : space-owner <nom> --owner=<github:identifiant|google:adresse>')
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const space = await namedSpace(database, name, place)
  if (space.id === FIRST_SPACE)
    throw new Refusal(`${name} est le premier espace de l'instance : ses propriétaires se nomment dans le studio.`)
  if (space.kind === 'personal')
    throw new Refusal(`${name} est un espace personnel, qui a un seul propriétaire.`)
  // Another owner ends the wait for a suspended one (`waitsForSuspendedOwner`): a team closed long ago would be erased at the next pass.
  if (space.closing)
    throw new Refusal(`L'espace ${name} est supprimé : un de ses propriétaires doit d'abord le restaurer. La fin de la suspension d'un propriétaire lui redonne 30 jours pour le faire.`)

  const { members } = database.inSpace(space.id)
  const { id } = await inviteOwner(database, identity)
  const invitedAs = identity.handle.trim().toLowerCase()
  if (!await members.invite({ userId: id, role: 'owner', invitedAs, grantedBy: 'unknown' }))
    await members.setRole(id, 'owner')
  const member = (await members.list()).find(entry => entry.id === id)!
  console.log(`espace ${space.id} « ${space.name} » : ${member.login} (compte ${id}) est propriétaire${member.invited ? ' à partir de sa première visite' : ''}, dans ${place}`)
})
