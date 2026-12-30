/**
 * Suspend an account of the instance (`on`): its sessions and its tokens open
 * nothing in any space, and the login page gives it the reason with the contact
 * address of the instance. `off` opens it again. Its spaces stay open to their
 * other members: scripts/space-suspension.ts suspends a space. The owner of the
 * first space stays open.
 *
 *   node scripts/account-suspension.ts <account id> on <reason>
 *   node scripts/account-suspension.ts <account id> off
 */
import process from 'node:process'
import { FIRST_SPACE } from '../layers/studio/shared/spaces/index.ts'
import { Refusal, withDatabase } from './lib/database.ts'
import { readSuspension } from './lib/suspension.ts'

const isOpen = (account: { suspension: string | null, closing: Date | null } | null) => account?.suspension === null && account.closing === null

const id = Number(process.argv[2])
const suspension = readSuspension(process.argv.slice(3))
if (!Number.isSafeInteger(id) || id <= 0 || !suspension) {
  console.error('Usage : account-suspension <numéro du compte> on <motif>, ou <numéro du compte> off')
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const { accounts } = database.instance
  const account = await accounts.getAccount(id)
  if (!account)
    throw new Refusal(`Aucun compte ne porte le numéro ${id} dans ${place}.`)
  const owned = (await accounts.spaces(id)).filter(space => space.role === 'owner')
  if (suspension.reason !== null && owned.some(space => space.id === FIRST_SPACE))
    throw new Refusal(`Le compte ${id} (${account.login}) est propriétaire du premier espace de l'instance : un autre propriétaire de cet espace doit d'abord lui retirer ce rôle.`)
  await accounts.setSuspension(id, suspension.reason)
  console.log(`compte ${id} (${account.login}) : ${suspension.reason === null ? 'ouvert' : `suspendu, motif « ${suspension.reason} »`} dans ${place}`)
  for (const space of suspension.reason === null ? [] : owned) {
    if (space.kind === 'personal') {
      console.log(`espace personnel ${space.slug}, suspendu avec le compte`)
      continue
    }
    const others: string[] = []
    for (const member of await database.inSpace(space.id).members.list()) {
      if (member.role === 'owner' && !member.invited && isOpen(await accounts.getAccount(member.id)))
        others.push(member.login)
    }
    console.log(`propriétaire de ${space.slug}, ${others.length > 0 ? `avec ${others.join(', ')}` : 'sans autre propriétaire ouvert'}`)
  }
})
