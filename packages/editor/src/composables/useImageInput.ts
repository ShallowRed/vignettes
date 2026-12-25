import type { EditorState, Extension, TransactionSpec } from '@codemirror/state'
import type { Ref } from 'vue'
import { hasNextSnippetField } from '@codemirror/autocomplete'
import { dropCursor, EditorView } from '@codemirror/view'
import { parserIdFor, slideOpenings, splitFrontmatter } from '@vignettes/core/deck'
import { imageDirectiveInsertion } from '../utils/editor-commands'
import { caretImagePlace, layoutImagePlace, selectedText } from '../utils/editor-layout'
import { lastFilledLine } from '../utils/editor-slides'
import { writeStep } from './useEditorHistory'

/** The gesture that brings an image file into the deck. */
export type ImageGesture = 'toolbar' | 'drop' | 'paste'

/** Where the images of a gesture go: a place of the text, and the change that brings the first one there, by the address the host keeps it at. */
export interface ImagePlace {
  at: number
  change: (state: EditorState, at: number, src: string) => TransactionSpec
}

/** What a toast says of an image that stays out of the deck. */
export interface ImageNotice { title: string, description?: string }

interface ImageInputOptions {
  /** A paste or a drop brings no image while the person may not write. */
  writable: Readonly<Ref<boolean>>
  /** Keeps an image file for the host and gives the address the deck cites it by; it throws when it refuses the image. */
  keep: (file: File) => Promise<string>
  /** Says why `keep` refused an image. */
  refused: (file: File, error: unknown) => ImageNotice
  /** Says that an image is kept, but that the text did not take it: the editor became read-only, or `closed`, meanwhile. A host that leaves its page then says nothing. */
  notInserted: (file: File, closed: boolean) => ImageNotice | undefined
  /** A gesture inserted one image or more. */
  inserted?: (gesture: ImageGesture) => void
  /** Ends the group of the undo history that the host shares, so that an image is undone on its own. */
  isolateUndo?: () => void
}

/** The image files among those a person brings. */
export function imageFilesFrom(list: Iterable<File> | null | undefined): File[] {
  return [...(list ?? [])].filter(file => file.type.startsWith('image/'))
}

/** The place of a gesture while the host keeps its images, moved by every change of the text. */
interface HeldPlace {
  /** The end of the text before it, above its line or on it, which stays in the slide of the gesture. */
  before: number
  /** The text selected there at the gesture, or what is written there since. */
  from: number
  to: number
}

function holdPlace(state: EditorState, at: number): HeldPlace {
  const selected = selectedText(state)
  const from = selected.to === at ? selected.from : at
  const line = state.doc.lineAt(at)
  const filled = state.doc.line(lastFilledLine(state, 1, line.number))
  return { before: Math.min(Math.max(from, line.from), filled.to), from, to: at }
}

/** Where the images of a held place go now: under what was written there, as far as the slide of the gesture goes. */
function heldAt(state: EditorState, { before, to }: HeldPlace): number {
  const text = state.doc.toString()
  const line = state.doc.lineAt(before).number
  const slides = slideOpenings(text.slice(0, to), parserIdFor(splitFrontmatter(text).data))
  const next = slides.slice(1).map(({ startLine, separatorLine }) => separatorLine ?? startLine).find(start => start > line)
  return next ? state.doc.line(lastFilledLine(state, line, next - 1)).to : to
}

/**
 * The image files a person brings into the text of a deck, by a drop, a paste
 * or the file chooser of the toolbar: the host keeps each one, and it takes the
 * place of the placeholder image of the slide, or of the image whose `:layout`
 * holds the caret, or an `::Image` directive cites it at the caret, as it does
 * each image after the first. A drop in the text writes that directive at its
 * point, which a bar shows during the gesture. The images go where the gesture
 * was made, though the person goes on writing while the host keeps them: after
 * the words typed there, in the slide of the gesture. The editor takes the focus
 * at the gesture alone: a field that the person types in meanwhile keeps it.
 * `inputHandlers` goes to the prop of `DeckEditor`, and `insertImages` takes
 * what its `upload-images` gives.
 */
export function useImageInput({ writable, keep, refused, notInserted, inserted, isolateUndo }: ImageInputOptions) {
  const toast = useToast()
  const warn = (notice: ImageNotice) => toast.add({ ...notice, icon: 'i-lucide-triangle-alert', color: 'error' })

  const places = new Set<HeldPlace>()

  /**
   * Writes an image at its place, which then comes after it. The caret comes
   * after it too, and on screen, when the selection of the gesture is still there
   * and nothing was written there since. The selected words of a template of
   * several texts wait for the text that replaces them.
   */
  function insert(view: EditorView, place: HeldPlace, change: ImagePlace['change'], src: string) {
    const { state } = view
    const { changes, selection } = state.update(change(state, heldAt(state, place), src))
    const { from, to } = selectedText(state)
    const waits = from === place.from && to === place.to && (state.selection.main.empty || !hasNextSnippetField(state))
    writeStep(view, { changes, selection: waits ? selection : undefined, scrollIntoView: waits }, isolateUndo)
    if (selection)
      Object.assign(place, holdPlace(view.state, selection.main.head))
  }

  /** Where an image pasted or picked goes: in the place of the one whose `:layout` holds the caret, else where the caret is. */
  function caretPlace(state: EditorState): ImagePlace {
    const place = caretImagePlace(state)
    return layoutImagePlace(state, place.at) ?? place
  }

  async function insertImages(view: EditorView, files: readonly File[], gesture: ImageGesture, { at, change }: ImagePlace = caretPlace(view.state)): Promise<void> {
    const place = holdPlace(view.state, at)
    places.add(place)
    view.focus()
    let some = false
    for (const file of files) {
      let src: string
      try {
        src = await keep(file)
      }
      catch (error) {
        warn(refused(file, error))
        continue
      }
      const closed = !view.dom.isConnected
      if (view.state.readOnly || closed) {
        const notice = notInserted(file, closed)
        if (notice)
          warn(notice)
        continue
      }
      insert(view, place, some ? imageDirectiveInsertion : change, src)
      some = true
    }
    places.delete(place)
    if (some)
      inserted?.(gesture)
  }

  const inputHandlers: Extension = [
    dropCursor(),
    EditorView.updateListener.of(({ changes }) => {
      for (const place of places) {
        place.before = changes.mapPos(place.before, -1)
        place.from = changes.mapPos(place.from, -1)
        place.to = changes.mapPos(place.to, 1)
      }
    }),
    // A read-only text takes no file.
    EditorView.theme({ '.cm-content[aria-readonly="true"] ~ .cm-dropCursor': { display: 'none' } }),
    EditorView.domEventHandlers({
      paste(event, view) {
        if (!writable.value)
          return false
        const files = imageFilesFrom(event.clipboardData?.files)
        if (!files.length)
          return false
        event.preventDefault()
        insertImages(view, files, 'paste')
        return true
      },
      drop(event, view) {
        if (!writable.value)
          return false
        const files = imageFilesFrom(event.dataTransfer?.files)
        if (!files.length)
          return false
        event.preventDefault()
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        if (pos != null)
          view.dispatch({ selection: { anchor: pos } })
        insertImages(view, files, 'drop', { at: view.state.selection.main.head, change: imageDirectiveInsertion })
        return true
      },
    }),
  ]

  return { inputHandlers, insertImages }
}
