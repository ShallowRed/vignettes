/**
 * Delete an account of the instance: its memberships and its grants in every
 * space, its tokens and its sessions. Its comments stay, without an author.
 * The owner of a space takes an account out of the space alone, from the
 * accounts page. An owner of a space stays until another owner of the space takes that role from it,
 * and an account that has a personal space stays with it.
 *
 *   node scripts/account-remove.ts <account id>
 */
import process from 'node:process'
import { Refusal, withDatabase } from './lib/database.ts'

const id = Number(process.argv[2])
if (!Number.isSafeInteger(id) || id <= 0) {
  console.error('Usage : account-remove <numéro du compte>')
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const { accounts } = database.instance
  const account = await accounts.getAccount(id)
  if (!account)
    throw new Refusal(`Aucun compte ne porte le numéro ${id} dans ${place}.`)
  const owned = (await accounts.spaces(id)).filter(space => space.role === 'owner')
  const personal = owned.find(space => space.kind === 'personal')
  if (personal)
    throw new Refusal(`Le compte ${id} (${account.login}) a l'espace personnel ${personal.slug}, que cette commande ne supprime pas.`)
  if (owned.length > 0)
    throw new Refusal(`Le compte ${id} (${account.login}) est propriétaire de ${owned.map(space => space.slug).join(', ')} : un autre propriétaire de cet espace doit d'abord lui retirer ce rôle.`)
  await accounts.remove(id)
  console.log(`compte ${id} (${account.login}) supprimé de ${place}`)
})
