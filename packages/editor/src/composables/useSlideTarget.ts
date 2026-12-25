import type { ParserId } from '@vignettes/core/deck'
import type { Ref } from 'vue'
import { EditorView } from '@codemirror/view'
import { deckOutline } from '@vignettes/core/deck'
import { watch } from 'vue'

interface SlideTargetOptions {
  /** The `h/v` of the slide to open first, from the `slide` query of the page. */
  initial: unknown
  view: Readonly<Ref<EditorView | undefined>>
  /** Whether the view holds the text of the deck. */
  ready: Readonly<Ref<boolean>>
  parser: Readonly<Ref<ParserId>>
  /** Called once the caret is on the slide, with its number and the number of slides. */
  opened: (slide: number, total: number) => void
}

/**
 * Opens the editor on the slide that the page of the deck shows, `h/v`: the
 * caret goes to its title, or to its text. That of `initial` opens once the view
 * holds the text, and `openSlide` opens another one later.
 */
export function useSlideTarget(options: SlideTargetOptions) {
  function openSlide(slide: string) {
    const [h, v = 0] = slide.split('/').map(Number)
    const view = options.view.value
    if (!view)
      return
    const text = view.state.doc.toString()
    const outline = deckOutline(text, options.parser.value)
    // A deck without text keeps one slide, at its end.
    const slides = outline.length ? outline : [{ h: 0, v: 0, from: text.length, contentFrom: text.length }]
    const index = slides.findIndex(slide => slide.h === h && slide.v === v)
    if (index === -1)
      return
    const { from, contentFrom } = slides[index]!
    view.dispatch({ selection: { anchor: contentFrom }, effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 48 }) })
    view.focus()
    options.opened(index + 1, slides.length)
  }

  const { initial } = options
  if (typeof initial === 'string' && initial) {
    const stop = watch(options.ready, (ready) => {
      if (!ready || !options.view.value)
        return
      stop()
      openSlide(initial)
    })
  }

  return { openSlide }
}
