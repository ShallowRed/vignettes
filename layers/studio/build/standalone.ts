import type { InlineConfig } from 'tsdown'
import { build } from 'tsdown'

/**
 * Builds programs that run apart from the server, into a folder of its output,
 * as files that import nothing of it: a chunk of the build of Nitro would import
 * its main file, which starts the server.
 */
export async function buildStandalone(entry: Record<string, string>, outDir: string, options: Pick<InlineConfig, 'alias' | 'plugins'> & { external?: RegExp[] } = {}): Promise<void> {
  const { external = [], ...rest } = options
  await build({
    config: false,
    entry,
    outDir,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    dts: false,
    logLevel: 'error',
    deps: { alwaysBundle: [/.*/], neverBundle: external, onlyBundle: false },
    ...rest,
  })
}
