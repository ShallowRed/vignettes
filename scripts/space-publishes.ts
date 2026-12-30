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
import { readArgs } from './lib/args.ts'
import { namedSpace, withDatabase } from './lib/database.ts'

const { positionals: [name, state] } = readArgs({})
if (!name || (state !== 'on' && state !== 'off')) {
  console.error('Usage : space-publishes <nom> <on|off>')
  process.exit(2)
}

await withDatabase(async (database, place) => {
  const { spaces } = database.instance
  const space = await namedSpace(database, name, place)
  const publishes = state === 'on'
  const changed = await spaces.setPublishes(space.id, publishes)
  const access = publishes ? 'accès public et mot de passe autorisés' : 'présentations privées'
  console.log(`espace ${space.id} « ${space.name} » : ${access}${changed ? '' : ', déjà le cas'} dans ${place}`)
  if (changed && !publishes)
    console.log('La commande avec « on » rendra ensuite chaque présentation privée et effacera les mots de passe.')
  if (changed && publishes)
    console.log('Chaque présentation de l\'espace est privée : son accès se change dans ses réglages.')
})
