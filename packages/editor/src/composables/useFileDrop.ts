import type { Ref } from 'vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'

/** The types of the files a drag carries, none without a file. A type is empty when the browser keeps it until the drop, as Safari, which lists no file before. */
export function draggedFileTypes({ dataTransfer }: DragEvent): string[] {
  if (!dataTransfer?.types.includes('Files'))
    return []
  const types = [...dataTransfer.items].filter(item => item.kind === 'file').map(item => item.type)
  return types.length ? types : ['']
}

interface FileDropOptions {
  /** The element that takes the files dropped on it. */
  zone: Readonly<Ref<HTMLElement | null>>
  /** The zone takes files of these types at this moment; a type is empty when the browser gives it at the drop alone. */
  accepts: (types: readonly string[]) => boolean
  /** Takes the files dropped on `target`, a node of the zone. */
  take: (files: File[], target: EventTarget | null) => void
}

/**
 * Keeps the page when a file is dropped on it: a browser opens the file a page
 * leaves to it, in place of the page or in a new tab. The source takes its own
 * files, `zone` gives those dropped on it to `take`, and the rest of the window
 * refuses them; without options, the whole window does. `dragging` says that a file is over the window, and `over` that
 * the zone would take it.
 */
export function useFileDrop(options?: FileDropOptions) {
  const dragging = ref(false)
  const over = ref(false)
  // An image dragged from the page itself carries a file too, which the deck holds
  // already. Once this element has left the page, the browser sends no `dragend`.
  let dragged: Node | undefined
  // What the last move decided. Before version 26.5, Safari leaves an element without
  // naming the next one, as it leaves the window, even when the drop follows.
  let taken = false

  const inZone = (event: DragEvent) => !dragged?.isConnected && Boolean(options?.zone.value?.contains(event.target as Node) && options.accepts(draggedFileTypes(event)))

  function stop() {
    dragging.value = false
    over.value = false
  }
  function onDragOver(event: DragEvent) {
    if (!draggedFileTypes(event).length)
      return
    dragging.value = true
    taken = over.value = inZone(event)
    // The source shows where the file lands, and takes it.
    if (event.defaultPrevented || (event.target as Element).closest?.('.cm-content:not([aria-readonly="true"])'))
      return
    event.preventDefault()
    event.dataTransfer!.dropEffect = over.value ? 'copy' : 'none'
  }
  function onDragLeave(event: DragEvent) {
    if (!event.relatedTarget)
      stop()
  }
  function onDrop(event: DragEvent) {
    dragged = undefined
    stop()
    if (!draggedFileTypes(event).length || event.defaultPrevented)
      return
    event.preventDefault()
    if (taken)
      options!.take([...event.dataTransfer!.files], event.target)
  }
  const onDragStart = (event: DragEvent) => {
    dragged = event.target as Node
  }
  const onDragEnd = () => {
    dragged = undefined
    stop()
  }

  // A slide in motion brings another element under a file held in place: the
  // browser then sends `dragenter`, and drops nothing on a page that leaves it.
  const listeners = { dragenter: onDragOver, dragover: onDragOver, dragleave: onDragLeave, drop: onDrop, dragstart: onDragStart, dragend: onDragEnd } as const
  onMounted(() => {
    for (const [name, listener] of Object.entries(listeners))
      window.addEventListener(name, listener as EventListener)
  })
  onBeforeUnmount(() => {
    for (const [name, listener] of Object.entries(listeners))
      window.removeEventListener(name, listener as EventListener)
  })

  return { dragging, over }
}
