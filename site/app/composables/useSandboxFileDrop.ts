import type { Ref } from 'vue'
import { draggedFileTypes } from '@vignettes/editor/file-drop'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { isDeckFile } from './useSandboxArchive'

// The types a browser gives, during the gesture, to the files the sandbox
// opens. It may give another one, or none: the name, which comes at the drop, decides.
const DECK_TYPES = ['text/markdown', 'application/zip', 'application/x-zip-compressed']

/**
 * Takes a deck file dropped anywhere on the page, the text included, before the
 * editor sees it, and a lone file of another type dropped outside the text, which
 * `take` refuses; the images stay to the editor. `over` says that a deck file is
 * above the page.
 */
export function useSandboxFileDrop({ active, take }: { active: Readonly<Ref<boolean>>, take: (file: File) => void }) {
  const over = ref(false)
  const inText = (event: DragEvent) => Boolean((event.target as Element).closest?.('.cm-content'))

  function onDragOver(event: DragEvent) {
    const [type, ...others] = draggedFileTypes(event)
    if (!active.value || type === undefined || others.length || type.startsWith('image/'))
      return
    // A file of an unknown type may be an image: the text shows where it would go, and takes the drop of any file.
    if (!type && inText(event))
      return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'copy'
    over.value = DECK_TYPES.includes(type)
  }
  function onDragLeave(event: DragEvent) {
    if (!event.relatedTarget)
      over.value = false
  }
  function onDrop(event: DragEvent) {
    over.value = false
    const [file, ...others] = event.dataTransfer?.files ?? []
    if (!active.value || !file || others.length)
      return
    if (!isDeckFile(file) && (file.type.startsWith('image/') || inText(event)))
      return
    event.preventDefault()
    take(file)
  }

  // The capture comes before the listeners of the editor, which leave an event already taken.
  const listeners = { dragenter: onDragOver, dragover: onDragOver, dragleave: onDragLeave, drop: onDrop } as const
  onMounted(() => {
    for (const [name, listener] of Object.entries(listeners))
      window.addEventListener(name, listener as EventListener, true)
  })
  onBeforeUnmount(() => {
    for (const [name, listener] of Object.entries(listeners))
      window.removeEventListener(name, listener as EventListener, true)
  })

  return { over }
}
