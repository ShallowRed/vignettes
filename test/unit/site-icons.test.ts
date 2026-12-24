import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'

const root = join(import.meta.dirname, '../..')

let bundled: string[]
beforeAll(async () => {
  vi.stubGlobal('defineNuxtConfig', (config: unknown) => config)
  const { default: site } = await import('../../site/nuxt.config') as unknown as { default: { icon: { clientBundle: { icons: string[] } } } }
  bundled = site.icon.clientBundle.icons
})

// The scan of @nuxt/icon reads the `.vue` files; an icon outside the bundle of
// the site draws nothing in the sandbox, which asks no other server for it.
it('bundles the icons of the interface that the editor and the extensions name in their TypeScript files', () => {
  const named = ['core', 'editor', 'charts', 'schemas', 'storybook'].map(name => `packages/${name}/src`).flatMap(dir => (readdirSync(join(root, dir), { recursive: true }) as string[])
    .filter(file => file.endsWith('.ts'))
    .flatMap(file => [...readFileSync(join(root, dir, file), 'utf8').matchAll(/i-lucide-([a-z0-9-]+)/g)].map(match => `lucide:${match[1]}`)))
  expect([...new Set(named)].sort()).toEqual([...bundled].sort())
})
