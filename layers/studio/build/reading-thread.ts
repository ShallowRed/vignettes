import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildStandalone } from './standalone.ts'

// `#imports` in the thread: MDC reads there the route that colors code, which
// the application does not serve.
const NUXT_IMPORTS = '\0nuxt-imports'

/**
 * Builds the thread that reads the decks into `<serverDir>/reading-thread/`.
 * `aliases` are those of Nuxt, which name the configuration of MDC and the theme
 * that colors the code.
 */
export async function buildReadingThread(serverDir: string, aliases: Record<string, string>): Promise<void> {
  await buildStandalone({ thread: fileURLToPath(new URL('../server/reading/thread.ts', import.meta.url)) }, join(serverDir, 'reading-thread'), {
    alias: Object.fromEntries(Object.entries(aliases).filter(([name]) => /^(?:#mdc-|@shikijs\/)/.test(name))),
    plugins: [{
      name: 'nuxt-imports',
      resolveId: (id: string) => id === '#imports' ? NUXT_IMPORTS : undefined,
      load: (id: string) => id === NUXT_IMPORTS ? 'export const useRuntimeConfig = () => ({ public: {}, app: {} })' : undefined,
    }],
  })
}
