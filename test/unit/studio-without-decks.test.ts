import { describe, expect, it } from 'vitest'
import { kebab, sources, withoutComments } from './helpers/sources'

const STUDIO = 'layers/studio/src'
const files = sources(STUDIO, /\.(?:ts|vue)$/).map(([file, source]) => [file.slice(STUDIO.length + 1), withoutComments(source)] as const)
const names = (dir: string) => sources(dir, /\.vue$/).map(([file]) => file.split('/').pop()!.replace('.vue', ''))

/** The files whose code holds one of these names, written as in a script or as a tag. */
function filesWith(...components: string[]): string[] {
  const spellings = components.flatMap(name => [name, kebab(name)])
  return files.filter(([, code]) => spellings.some(name => new RegExp(`(?<![\\w-])(?:Lazy|lazy-)?${name}(?![\\w-])`).test(code))).map(([file]) => file).sort()
}

// The components of the editor that draw nothing of a deck: any other one, or one
// to come, stays in the frame of the editor.
const WITHOUT_DECK = ['BarButton', 'ChoiceRow', 'CodeText', 'DeckEditorPending', 'PanelNotice', 'PreviewControls']

// A page of the studio runs with the session of the person, who may read a deck
// that someone else wrote: the decks are drawn on the deck origin.
describe('the pages of the studio', () => {
  it('leave the drawing of a deck to the page of the deck and to the frame of the editor', () => {
    const editor = names('packages/editor/src/components')
    expect(editor).toEqual(expect.arrayContaining(['DeckEditor', 'LayoutProbe', 'OutlineThumbnail', ...WITHOUT_DECK]))
    expect(filesWith('RevealPresentation', 'RevealSlides', 'SlideContent', ...editor.filter(name => !WITHOUT_DECK.includes(name)))).toEqual([
      'components/FramedEditor.vue',
      'components/StudioDeck.vue',
    ])
  })

  it('leave these two to the addresses of the deck origin', () => {
    expect(filesWith('StudioDeck')).toEqual(['pages/p/[alias].vue', 'pages/slides/[slug].vue'])
    expect(filesWith('FramedEditor')).toEqual(['pages/editor-frame.vue'])
  })

  it('write no HTML of a deck', () => {
    expect(filesWith('v-html', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'MDC', 'MDCCached', 'MDCRenderer', 'MDCSlot', 'ContentRenderer')).toEqual([])
  })
})
