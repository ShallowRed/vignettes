import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import englishStudio from '../../layers/studio/i18n/locales/en/deck.json'
import frenchStudio from '../../layers/studio/i18n/locales/fr/deck.json'
import { report } from '../../packages/cli/src/commands/check.ts'
import { pushActionMessage } from '../../packages/cli/src/messages.ts'
import { LANDING_DECKS, landingCopy } from '../../site/app/utils/landing-deck.ts'
import { highlightDeck } from '../../site/app/utils/landing-highlight.ts'
import { STUDIO_LABELS, STUDIO_PEER_COLORS } from '../../site/app/utils/landing-studio.ts'
import { locales } from '../../site/locales.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

describe('the lines of the landing page', () => {
  // The registry imports the components of the gestures, which Vitest does not compile: its keys are read from its text.
  it('name in `gesture` a gesture of `LANDING_GESTURES`', () => {
    const registry = read('site/app/utils/landing-gestures.ts')
    const keys = [...registry.slice(registry.indexOf('LANDING_GESTURES')).matchAll(/^ {2}(\w+): \{ is:/gm)].map(match => match[1])
    for (const { code } of locales) {
      const named = [...read(`site/content/${code}/index.md`).matchAll(/^\s+gesture: (\S+)$/gm)].map(match => match[1])
      expect(named.length).toBeGreaterThan(0)
      expect(named.filter(name => !keys.includes(name))).toEqual([])
    }
  })
})

describe('the colors of a deck source', () => {
  const kinds = (line: string) => highlightDeck(line)[0]!.map(token => `${token.kind}:${token.text}`)

  it('keep every character of the source', () => {
    for (const deck of LANDING_DECKS)
      expect(highlightDeck(deck).map(tokens => tokens.map(token => token.text).join('')).join('\n')).toBe(deck)
  })

  it('set the marks of Markdown apart from the text', () => {
    expect(kinds('## Le point du lundi')).toEqual(['mark:##', 'heading: Le point du lundi'])
    expect(kinds('- 560 demandes')).toEqual(['mark:-', 'text: 560 demandes'])
  })

  it('color a component, its attributes and their values, on an unfinished line too', () => {
    expect(kinds('::Node{id="a" at="1,1"}')).toEqual(['component:::Node', 'mark:{', 'text:id', 'mark:=', 'value:"a"', 'text: at', 'mark:=', 'value:"1,1"', 'mark:}'])
    expect(kinds('::Node{id="a')).toEqual(['component:::Node', 'mark:{', 'text:id', 'mark:=', 'value:"a'])
    expect(kinds(':::')).toEqual(['component::::'])
  })

  it('read YAML in the header of the deck and under the line that opens a component', () => {
    const header = highlightDeck('---\ntheme: dsfr\n---\n\ntheme: dsfr')
    expect(header[1]!.map(token => token.kind)).toEqual(['key', 'mark', 'text', 'text'])
    expect(header[4]!.map(token => token.kind)).toEqual(['text'])
    const head = highlightDeck('::Chart\n---\nmarginLeft: 90\nalt: "Demandes"\n---')
    expect(head[2]!.map(token => `${token.kind}:${token.text}`)).toEqual(['key:marginLeft', 'mark::', 'text: ', 'literal:90'])
    expect(head[3]!.at(-1)).toEqual({ kind: 'value', text: '"Demandes"' })
  })

  it('leave the lines of a code block as they are', () => {
    const block = highlightDeck('```csv\n::Node{id="a"}\n```')
    expect(block.map(tokens => tokens.map(token => token.kind))).toEqual([['mark'], ['text'], ['mark']])
  })
})

describe('what the landing page copies from the studio', () => {
  it('writes the labels of the history as the studio does, in each language', () => {
    for (const [code, messages] of [['en', englishStudio], ['fr', frenchStudio]] as const) {
      const { versionOnline, detailVersion, version } = messages.deck.history
      expect(STUDIO_LABELS[code]).toEqual({ versionOnline, detailVersion, version })
    }
  })

  it('gives its two carets the first two colors of the editor', () => {
    const colors = /PEER_COLORS = \[([^\]]+)\]/.exec(read('layers/studio/src/utils/editor-peers.ts'))![1]!.match(/#\w+/g)!
    expect([...STUDIO_PEER_COLORS]).toEqual(colors.slice(0, 2))
  })

  it('colors a source with the palette of the editor, light and dark', () => {
    const theme = read('packages/editor/src/utils/editor-theme.ts')
    const palette = (name: string) => Object.fromEntries(['component', 'value', 'literal'].map(key => [key, new RegExp(`const ${name}: Palette = \\{[^}]*?\\b${key}: '(#\\w+)'`).exec(theme)![1]]))
    const css = read('site/app/landing.css')
    const written = (selector: string) => Object.fromEntries(['component', 'value', 'literal'].map(key => [key, new RegExp(`${selector} \\{[^}]*?--landing-code-${key}: (#\\w+);`).exec(css)![1]]))
    expect(written(':root')).toEqual(palette('LIGHT'))
    expect(written('\\.dark')).toEqual(palette('DARK'))
  })
})

describe('what the landing page copies from the command line and from the mark', () => {
  it('prints what `vignettes check` prints for a deck without problems, in each language', () => {
    for (const { code } of locales) {
      const { file, commands } = landingCopy(code)
      expect(commands[0]!.output).toBe(report([{ file: `${file}.md`, problems: [] }]))
    }
  })

  it('prints what `vignettes push` prints for a published deck, in each language', () => {
    for (const { code } of locales) {
      const { file: slug, address, commands } = landingCopy(code)
      const space = address.split('.')[0]
      expect(commands[1]!.output).toBe(pushActionMessage('published', { slug, url: `https://app.vignettes.io/${space}/edit/${slug}`, origin: 'https://app.vignettes.io', cli: 'vignettes' }))
    }
  })

  it('cuts its width in the parts of the mark', () => {
    const widths = [...read('layers/studio/src/components/VignettesIcon.vue').matchAll(/width: (\d+), color/g)].map(match => match[1])
    const parts = [...read('site/app/landing.css').matchAll(/--landing-part-\d: (\d+);/g)].map(match => match[1])
    expect(parts).toEqual(widths)
  })
})
