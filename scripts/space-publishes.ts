/**
 * Let a space open its decks to people without a named right, by a public
 * status or a password (`on`), or keep them all private (`off`). `on` first
 * turns each deck of the space private, trash included, so that an access
 * written before opens nothing: its members then open the decks they choose. A
 * space that publishes already keeps its decks as they are. The server reads
 * the setting at each request.
 *
 *   node scripts/space-publishes.ts <current or earlier name> <on|off>
 */
import process from 'node:process'
import { parseArgs } from 'node:util'
import { describeDatabase } from '../layers/studio/server/db/config.ts'
import { openDatabaseFile } from '../layers/studio/server/db/open.ts'
import { scriptDatabaseConfig } from './lib/database.ts'

const { positionals: [name, state] } = parseArgs({ allowPositionals: true })
if (!name || (state !== 'on' && state !== 'off')) {
  console.error('Usage : node scripts/space-publishes.ts <nom> <on|off>')
  process.exit(2)
}

const config = scriptDatabaseConfig([])
const database = await openDatabaseFile(config, { readonly: false })
try {
  const { spaces } = database.instance
  const space = await spaces.bySlug(name)
  if (!space)
    throw new Error(`Aucun espace ne porte le nom ${name} dans ${describeDatabase(config)}.`)
  const publishes = state === 'on'
  const changed = await spaces.setPublishes(space.id, publishes)
  const access = publishes ? 'accès public et mot de passe autorisés' : 'présentations privées'
  console.log(`espace ${space.id} « ${space.name} » : ${access}${changed ? '' : ', déjà le cas'} dans ${describeDatabase(config)}`)
  if (changed && !publishes)
    console.log('La commande avec « on » rendra ensuite chaque présentation privée et effacera les mots de passe.')
  if (changed && publishes)
    console.log('Chaque présentation de l\'espace est privée : son accès se change dans ses réglages.')
}
finally {
  await database.close()
}
