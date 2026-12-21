/**
 * Delete an account of the instance: its memberships and its grants in every
 * space, its tokens and its sessions. Its comments stay, without an author.
 * The owner of a space takes an account out of the space alone, from the
 * accounts page.
 *
 *   node scripts/account-remove.ts <account id>
 */
import process from 'node:process'
import { describeDatabase } from '../layers/studio/server/db/config.ts'
import { openDatabaseFile } from '../layers/studio/server/db/open.ts'
import { scriptDatabaseConfig } from './lib/database.ts'

const id = Number(process.argv[2])
if (!Number.isSafeInteger(id) || id <= 0) {
  console.error('Usage : node scripts/account-remove.ts <numéro du compte>')
  process.exit(2)
}

const config = scriptDatabaseConfig([])
const database = await openDatabaseFile(config, { readonly: false })
try {
  const { accounts } = database.instance
  const account = await accounts.getAccount(id)
  if (!account)
    throw new Error(`Aucun compte ne porte le numéro ${id} dans ${describeDatabase(config)}.`)
  await accounts.remove(id)
  console.log(`compte ${id} (${account.login}) supprimé de ${describeDatabase(config)}`)
}
finally {
  await database.close()
}
