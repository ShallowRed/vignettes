import type { Nuxt } from '@nuxt/schema'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadNuxt } from 'nuxt/kit'
import { afterAll, beforeAll, expect, it } from 'vitest'

let nuxt: Nuxt
let buildDir: string
beforeAll(async () => {
  // Its own build directory: the type check of the site writes `site/.nuxt` at the same time under `mise run check`.
  buildDir = await mkdtemp(join(tmpdir(), 'vignettes-site-'))
  nuxt = await loadNuxt({ cwd: fileURLToPath(new URL('../../site', import.meta.url)), ready: true, overrides: { buildDir, _prepare: true } })
}, 60_000)
afterAll(async () => {
  await nuxt?.close()
  await rm(buildDir, { recursive: true, force: true })
})

it('turns off every header and every function of Nuxt Security outside the sandbox', () => {
  // The settings once the module has merged its defaults into those of `site/nuxt.config.ts`.
  const { enabled, strict, headers, ssg, ...functions } = nuxt.options.runtimeConfig.security as unknown as Record<string, unknown>
  expect({ enabled, strict }).toEqual({ enabled: true, strict: false })
  expect(headers).toBe(false)
  expect(functions).toHaveProperty('sri')
  expect(Object.entries(functions).filter(([, value]) => value !== false)).toEqual([])
  expect(ssg).toEqual({ meta: true, hashScripts: true, hashStyles: false, nitroHeaders: false, exportToPresets: false })
  const rules = { ...nuxt.options.routeRules, ...nuxt.options.nitro.routeRules }
  expect(Object.keys(rules).filter(route => rules[route]!.security).sort()).toEqual(['/en/playground/**', '/fr/bac-a-sable/**'])
})

it('sets the content security policy alone on the pages of the sandbox', () => {
  // `test/e2e/site/sandbox.e2e.ts` reads the policy that the generated pages carry.
  for (const route of ['/fr/bac-a-sable/**', '/en/playground/**']) {
    const { headers, ...functions } = nuxt.options.routeRules![route]!.security as { headers: object }
    expect(functions).toEqual({})
    expect(Object.keys(headers)).toEqual(['contentSecurityPolicy'])
  }
})
