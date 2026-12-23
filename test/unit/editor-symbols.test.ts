import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { registerDeckComponents, resetDeckComponents } from '@vignettes/core/deck'
import { setThemeRegistry } from '@vignettes/core/theme'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { bodySource } from '../../packages/editor/src/utils/editor-completions'
import { categoryLabel, offeredSymbols, symbolChange, symbolsInDeck } from '../../packages/editor/src/utils/editor-symbols'

const t = ((key: string) => key) as Parameters<typeof bodySource>[1]

beforeAll(() => registerDeckComponents(SCHEMA_COMPONENTS))
afterAll(() => resetDeckComponents())

// The text once `name` is written at `|` in `doc`.
function write(doc: string, kind: 'icon' | 'pictogram', name: string) {
  const state = EditorState.create({ doc: doc.replace('|', ''), selection: { anchor: doc.indexOf('|') } })
  return state.update(symbolChange(state, kind, name)).state.doc.toString()
}

describe('a symbol written from the view of all the symbols', () => {
  it('goes into the attribute of the component at the caret that takes its kind', () => {
    expect(write('::Step{n="1"| title="Dépôt"}', 'icon', 'home-line')).toBe('::Step{n="1" title="Dépôt" icon="ri:home-line"}')
    expect(write('::Step{n="1" picto="buildings/house"|}', 'pictogram', 'digital/coding')).toBe('::Step{n="1" picto="digital/coding"}')
    expect(write('Voir :i{name="ri:home-line"|}', 'icon', 'user-line')).toBe('Voir :i{name="ri:user-line"}')
  })

  it('goes at the caret as an inline icon or a pictogram image elsewhere', () => {
    expect(write('Voir | ici', 'icon', 'home-line')).toBe('Voir :i{name="ri:home-line"} ici')
    expect(write('|', 'pictogram', 'digital/coding')).toBe('![](/pictograms/digital/coding.svg)')
  })
})

describe('the symbols a deck names', () => {
  it('lists the icons, in either form, and the pictograms once each', () => {
    const deck = '::Step{icon="ri:home-line"}\n::Node{picto="digital/coding"}\n:i{name="ri-user-line"} :i{name="ri:home-line"}\n::Person{name="Lucie"}\n```md\n:i{name="ri:server-line"}\n```'
    expect(symbolsInDeck(deck)).toEqual({ icon: ['home-line', 'user-line'], pictogram: ['digital/coding'] })
  })
})

describe('the completion of a symbol', () => {
  it('opens the view of all the symbols of its kind first', async () => {
    const browse = vi.fn()
    const doc = '---\ntheme: dsfr\n---\n::Step{picto="'
    const state = EditorState.create({ doc })
    const result = await bodySource({ lang: 'fr', docsUrl: () => undefined, te: () => false, pictograms: async () => ['digital/coding'], browseSymbols: browse }, t)(new CompletionContext(state, doc.length, true))
    const first = result!.options[0]!
    expect(first.label).toBe('editor.symbols.browse.pictogram')
    ;(first.apply as () => void)()
    expect(browse).toHaveBeenCalledWith('pictogram')
  })
})

describe('the symbols the editor offers a deck', () => {
  afterEach(() => setThemeRegistry(null))

  it('offers the icons of a theme that names Remix, and the pictograms of the family of dsfr', () => {
    setThemeRegistry({ tokens: {
      brand: { name: 'brand', icons: ['fluent'] },
      brandDsfr: { name: 'brandDsfr', extends: 'dsfr', icons: ['fluent'] },
    } })
    expect(offeredSymbols('---\ntheme: dsfr\n---\n')).toEqual(['icon', 'pictogram'])
    expect(offeredSymbols('---\ntheme: minimal\n---\n')).toEqual(['icon'])
    expect(offeredSymbols('---\ntheme: brand\n---\n')).toEqual([])
    expect(offeredSymbols('---\ntheme: brandDsfr\n---\n')).toEqual(['pictogram'])
    expect(offeredSymbols('---\ntheme: brand-x\n---\n')).toEqual(['icon'])
  })

  it('completes no icon in a deck whose theme does not name Remix', () => {
    const doc = '---\ntheme: brand\n---\n::Step{icon="'
    setThemeRegistry({ tokens: { brand: { name: 'brand', extends: 'dsfr', icons: ['fluent'] } } })
    expect(bodySource({ lang: 'fr', docsUrl: () => undefined, te: () => false, pictograms: async () => [] }, t)(new CompletionContext(EditorState.create({ doc }), doc.length, true))).toBeNull()
  })
})

describe('the name of a category of symbols', () => {
  const t = ((key: string) => `«${key}»`) as Parameters<typeof categoryLabel>[2]

  it('reads the message of the interface when it has one', () => {
    expect(categoryLabel('icon', 'User Faces', t, key => key === 'editor.symbols.categories.user-faces')).toBe('«editor.symbols.categories.user-faces»')
  })

  it('keeps the name of the set when the interface has no message for it', () => {
    expect(categoryLabel('pictogram', 'Mon dossier', t, () => false)).toBe('Mon dossier')
  })
})
