import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'tsdown'

// `#imports` in the thread: MDC reads there the route that colors code, which
// the application does not serve.
const NUXT_IMPORTS = '\0nuxt-imports'

/**
 * Builds the thread that reads the decks into `<serverDir>/reading-thread/`, as
 * files that import nothing of the server. A chunk of the build of Nitro would
 * import its main file, which starts the server. `aliases` are those of Nuxt,
 * which name the configuration of MDC and the theme that colors the code.
 */
export async function buildReadingThread(serverDir: string, aliases: Record<string, string>): Promise<void> {
  const alias = Object.fromEntries(Object.entries(aliases).filter(([name]) => /^(?:#mdc-|@shikijs\/)/.test(name)))
  await build({
    config: false,
    entry: { thread: fileURLToPath(new URL('../server/reading/thread.ts', import.meta.url)) },
    outDir: join(serverDir, 'reading-thread'),
    format: 'esm',
    platform: 'node',
    target: 'node22',
    dts: false,
    logLevel: 'error',
    alias,
    deps: { alwaysBundle: [/.*/], onlyBundle: false },
    plugins: [{
      name: 'nuxt-imports',
      resolveId: (id: string) => id === '#imports' ? NUXT_IMPORTS : undefined,
      load: (id: string) => id === NUXT_IMPORTS ? 'export const useRuntimeConfig = () => ({ public: {}, app: {} })' : undefined,
    }],
  })
}
