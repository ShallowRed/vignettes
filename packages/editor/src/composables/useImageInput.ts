import type { Extension } from '@codemirror/state'
import type { Ref } from 'vue'
import { dropCursor, EditorView } from '@codemirror/view'
import { imageDirectiveInsertion } from '../utils/editor-commands'

/** The gesture that brings an image file into the deck. */
export type ImageGesture = 'toolbar' | 'drop' | 'paste'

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
}

/** The image files among those a person brings. */
export function imageFilesFrom(list: Iterable<File> | null | undefined): File[] {
  return [...(list ?? [])].filter(file => file.type.startsWith('image/'))
}

/**
 * The image files a person brings into the text of a deck, by a drop, a paste
 * or the file chooser of the toolbar: the host keeps each one, and an `::Image`
 * directive cites it at the caret, or at the point of the drop, which a bar
 * shows during the gesture. `inputHandlers` goes to the prop of `DeckEditor`,
 * and `insertImages` takes the files of its `upload-images`, with their gesture.
 */
export function useImageInput({ writable, keep, refused, notInserted, inserted }: ImageInputOptions) {
  const toast = useToast()
  const warn = (notice: ImageNotice) => toast.add({ ...notice, icon: 'i-lucide-triangle-alert', color: 'error' })

  async function insertImages(view: EditorView, files: readonly File[], gesture: ImageGesture): Promise<void> {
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
      view.dispatch(imageDirectiveInsertion(view.state, view.state.selection.main.head, src))
      view.focus()
      some = true
    }
    if (some)
      inserted?.(gesture)
  }

  const inputHandlers: Extension = [
    dropCursor(),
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
        insertImages(view, files, 'drop')
        return true
      },
    }),
  ]

  return { inputHandlers, insertImages }
}
