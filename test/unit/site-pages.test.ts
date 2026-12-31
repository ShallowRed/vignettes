import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultLocale, locales } from '../../site/locales.ts'
import { redirects } from '../../site/redirects.ts'
import { pageSource } from './helpers/documentation.ts'

const CONTENT = join(import.meta.dirname, '../../site/content')

/** The files of the pages and of the navigation of `code`, by their path under its folder. */
function pages(code: string): string[] {
  return readdirSync(join(CONTENT, code), { recursive: true, encoding: 'utf8' }).filter(file => /\.(?:md|ya?ml)$/.test(file)).sort()
}

describe('the pages of the documentation site', () => {
  it('exist in each language, at the same path', () => {
    const all = [...new Set(locales.flatMap(({ code }) => pages(code)))].sort()
    expect(all.length).toBeGreaterThan(20)
    for (const { code } of locales)
      expect(all.filter(file => !existsSync(join(CONTENT, code, file))), code).toEqual([])
  })

  it.each(['terms', 'legal-notice', 'report'])('give %s the same sections in each language', (name) => {
    const [first, ...others] = locales.map(({ code }) => readFileSync(join(CONTENT, code, `docs/${name}.md`), 'utf8').match(/^(?:#+|-|::\S*)(?=\s|$)/gm))
    expect(first!.length).toBeGreaterThan(1)
    for (const other of others)
      expect(other).toEqual(first)
  })

  it('redirect each earlier French address to a French page', () => {
    // `site-routes.test.ts` reads the short address of the sandbox, which is no page of the documentation.
    for (const [from, to] of Object.entries(redirects).filter(([from]) => from !== '/bac-a-sable')) {
      const path = /^\/fr\/docs(\/.*)?$/.exec(to)?.[1] ?? ''
      expect(to, from).toMatch(/^\/fr\/docs/)
      expect(() => pageSource(path, 'fr'), from).not.toThrow()
    }
  })
})

describe('a help address of a studio under `/docs`', () => {
  it('leads to the French page of each path of the site', () => {
    const files = pages('fr').filter(file => file.startsWith('docs/') && file.endsWith('.md') && file !== 'docs/index.md')
    const paths = files.map(file => file.replace(/^docs|\.md$/g, '').replace(/\/\d+\./g, '/'))
    expect(paths.length).toBeGreaterThan(15)
    for (const path of paths)
      expect(redirects[`/docs${path}`], path).toBe(`/fr/docs${path}`)
  })
})

describe('the page of `/`', () => {
  it('sends its visitor to a language of the site, the default one when the browser asks for none', () => {
    const root = readFileSync(join(CONTENT, '../public/index.html'), 'utf8')
    expect(JSON.parse(/var locales = (\[[^\]]*\])/.exec(root)![1]!.replaceAll('\'', '"'))).toEqual(locales.map(({ code }) => code))
    expect(/var fallback = '(\w+)'/.exec(root)![1]).toBe(defaultLocale)
    expect(root).toContain('i18n_redirected')
  })
})
