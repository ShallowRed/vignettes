import type { NuxtPage } from 'nuxt/schema'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildNuxt, loadNuxt } from 'nuxt/kit'
import { beforeAll, describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { locales } from '../../site/locales.ts'
import { redirects } from '../../site/redirects.ts'

const SITE = fileURLToPath(new URL('../../site', import.meta.url))

/** The pages of the site once its modules and @nuxtjs/i18n have declared them, as `nuxt prepare` resolves them. */
async function sitePages(): Promise<NuxtPage[]> {
  const nuxt = await loadNuxt({ cwd: SITE, dev: false, overrides: { _prepare: true } })
  let pages: NuxtPage[] = []
  nuxt.hook('pages:resolved', (resolved) => {
    pages = resolved
  })
  try {
    await buildNuxt(nuxt)
  }
  finally {
    await nuxt.close()
  }
  return pages
}

describe('the routes of the documentation site', () => {
  let resolve: (path: string) => string | undefined

  beforeAll(async () => {
    const pages = await sitePages()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: pages.map(({ name, path }) => ({ name, path, component: {} })),
    })
    resolve = path => String(router.resolve(path).name)
  }, 120_000)

  it('give each language its landing page and the index of its documentation', () => {
    for (const { code } of locales) {
      expect(resolve(`/${code}`), code).toMatch(/^lang-index___/)
      expect(resolve(`/${code}/docs`), code).toMatch(/^lang-slug___/)
      expect(resolve(`/${code}/docs/writing/syntax`), code).toMatch(/^lang-slug___/)
    }
  })
  it('give the sandbox its address in each language', () => {
    expect(resolve('/fr/bac-a-sable')).toBe('bac-a-sable___fr')
    expect(resolve('/en/playground')).toBe('bac-a-sable___en')
    expect(resolve('/fr/bac-a-sable/presenter')).toBe('bac-a-sable-presenter___fr')
    expect(resolve('/en/playground/presenter')).toBe('bac-a-sable-presenter___en')
    expect(redirects['/bac-a-sable']).toBe('/fr/bac-a-sable')
  })
  it('lead to the sandbox in the language of the page, from the landing page and the first tutorial', () => {
    for (const [code, sandbox] of [['fr', '/fr/bac-a-sable'], ['en', '/en/playground']]) {
      for (const page of ['index.md', 'docs/1.getting-started/1.first-presentation.md'])
        expect(readFileSync(`${SITE}/content/${code}/${page}`, 'utf8').match(/\/(?:fr|en)\/(?:bac-a-sable|playground)/g), `${code}/${page}`).toEqual([sandbox])
    }
  })
})
