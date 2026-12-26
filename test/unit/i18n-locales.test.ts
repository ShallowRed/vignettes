import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'
import { describe, expect, it } from 'vitest'
import { REVEAL_ARROW_KEYS } from '../../packages/editor/src/utils/reveal-arrows.ts'
import { SANDBOX_FILE_PROBLEMS } from '../../site/app/composables/useSandboxArchive.ts'

const LOCALES_DIR = join(import.meta.dirname, '../../layers/studio/i18n/locales')
const EDITOR_DIR = join(import.meta.dirname, '../../packages/editor')
const EDITOR_LOCALES_DIR = join(EDITOR_DIR, 'i18n/locales')

function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null)
    return [prefix]
  return Object.entries(value).flatMap(([key, child]) => keysOf(child, prefix ? `${prefix}.${key}` : key))
}

function messages(locale: string, file: string, dir = LOCALES_DIR): unknown {
  return JSON.parse(readFileSync(join(dir, locale, file), 'utf8'))
}

describe.each([['studio', LOCALES_DIR], ['editor', EDITOR_LOCALES_DIR]])('the locale files of the %s', (_, dir) => {
  const files = readdirSync(join(dir, 'fr'))

  it('exist for every locale', () => {
    expect(readdirSync(join(dir, 'en')).sort()).toEqual([...files].sort())
  })

  it.each(files)('%s carries the same keys in every locale', (file) => {
    expect(keysOf(messages('en', file, dir)).sort()).toEqual(keysOf(messages('fr', file, dir)).sort())
  })
})

describe('the messages of the editor', () => {
  const editorKeys = (locale: string) => readdirSync(join(EDITOR_LOCALES_DIR, locale)).flatMap(file => keysOf(messages(locale, file, EDITOR_LOCALES_DIR)))
  const studioKeys = (locale: string) => readdirSync(join(LOCALES_DIR, locale)).flatMap(file => keysOf(messages(locale, file)))

  it.each(['fr', 'en'])('define each key once, in the editor or in the studio, in %s', (locale) => {
    const keys = [...editorKeys(locale), ...studioKeys(locale)]
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([])
  })

  // The keys written whole in the calls of the sources of the editor, and the
  // keys of the arrows of a Reveal deck, which the editor holds in a table; the
  // end-to-end tests of the editor report the keys built at runtime that a
  // locale lacks.
  const src = join(EDITOR_DIR, 'src')
  const sources = (readdirSync(src, { recursive: true }) as string[])
    .filter(file => /\.(?:ts|vue)$/.test(file))
    .map(file => readFileSync(join(src, file), 'utf8'))
  const written = sources.flatMap(source => [...source.matchAll(/(?:(?<![\w$])\$?t\(|labelKey: |descriptionKey: )'([a-z][\w.]*)'/gi)].map(match => match[1]!))
  const revealArrowKeys = Object.values(REVEAL_ARROW_KEYS)
  const used = [...new Set([...written, ...revealArrowKeys])].sort()

  it('finds the keys the editor writes', () => {
    expect(used.length).toBeGreaterThan(100)
  })

  it.each(['fr', 'en'])('define in %s each key the editor reads', (locale) => {
    const defined = new Set(editorKeys(locale))
    expect(used.filter(key => !defined.has(key))).toEqual([])
  })
})

describe('the files that a host refuses', () => {
  const root = join(import.meta.dirname, '../..')
  const codes = (type: string, file: string) => {
    const [, union] = new RegExp(`export type ${type}\\s+= ([\\s\\S]+?)\\n\\n`).exec(readFileSync(join(root, file), 'utf8'))!
    return [...union!.matchAll(/'([a-z][\w-]+)'/g)].map(match => match[1]!)
  }
  const archive = codes('ArchiveProblem', 'packages/core/src/deck/archive.ts')

  it('have the codes of the type of an archive', () => {
    expect(archive).toContain('image-misnamed')
  })

  it.each(['fr', 'en'])('have one sentence per code, in the editor for an archive and on the site for the others, in %s', (locale) => {
    const { editor } = messages(locale, 'editor.json', EDITOR_LOCALES_DIR) as { editor: { archive: Record<string, string> } }
    expect(Object.keys(editor.archive).sort()).toEqual([...archive].sort())
    const { site } = JSON.parse(readFileSync(join(root, `site/i18n/locales/${locale}.json`), 'utf8')) as { site: { sandbox: { file: { problems: Record<string, string> } } } }
    expect(Object.keys(site.sandbox.file.problems).sort()).toEqual([...SANDBOX_FILE_PROBLEMS].sort())
  })
})

describe('the French messages', () => {
  const siteFile = join(import.meta.dirname, '../../site/i18n/locales/fr.json')
  const files = [LOCALES_DIR, EDITOR_LOCALES_DIR].flatMap(dir => readdirSync(join(dir, 'fr')).map(file => join(dir, 'fr', file)))

  // A colon right before a word is Markdown syntax, such as `:layout`, and the
  // subject of an email keeps its plain spaces.
  it.each([...files, siteFile])('keep the quotes and the double punctuation on the line of their word in %s', (file) => {
    const lines = readFileSync(file, 'utf8').split('\n').filter(line => !line.includes('"contactSubject"'))
    expect(lines.filter(line => /« | (?:[»;?!]|:(?![:\w{]))/.test(line))).toEqual([])
  })
})

describe('the messages of the site', () => {
  const site = (locale: string) => keysOf(JSON.parse(readFileSync(join(import.meta.dirname, `../../site/i18n/locales/${locale}.json`), 'utf8'))).sort()

  it('have the same keys in every locale', () => {
    expect(site('en')).toEqual(site('fr'))
  })
})

describe('the refusals of a change of lifecycle', () => {
  it.each(['fr', 'en'])('have one sentence per code in %s/catalog.json', (locale) => {
    const { catalog } = messages(locale, 'catalog.json') as { catalog: { lifecycle: { refusals: Record<string, string> } } }
    expect(Object.keys(catalog.lifecycle.refusals).sort()).toEqual([...LIFECYCLE_REFUSALS].sort())
  })
})
