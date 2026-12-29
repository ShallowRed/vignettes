import { databaseReady } from '../../utils/db'
import { purgeSpaces } from '../../utils/space-purge'

/** Erases the spaces and the accounts that people closed more than `CLOSING_DAYS` ago, and the unused images of the open spaces; `nuxt.config.ts` of the layer gives its hours. */
export default defineTask({
  meta: { name: 'spaces:purge', description: 'Erase the spaces and the accounts closed long ago, and the unused images' },
  async run() {
    await databaseReady()
    await purgeSpaces()
    return {}
  },
})
