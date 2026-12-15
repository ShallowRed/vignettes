import type { ParserId } from '@vignettes/core/deck'
import type { Ref } from 'vue'
import { EditorView } from '@codemirror/view'
import { slideRanges } from '@vignettes/core/deck'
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
 * caret goes to the first line of the slide. That of `initial` opens once the
 * view holds the text, and `openSlide` opens another one later.
 */
export function useSlideTarget(options: SlideTargetOptions) {
  function openSlide(slide: string) {
    const [h, v = 0] = slide.split('/').map(Number)
    const view = options.view.value
    if (!view)
      return
    const ranges = slideRanges(view.state.doc.toString(), options.parser.value)
    const index = ranges.findIndex(range => range.h === h && range.v === v)
    if (index === -1)
      return
    const line = view.state.doc.line(ranges[index]!.startLine)
    view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 48 }) })
    view.focus()
    options.opened(index + 1, ranges.length)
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
