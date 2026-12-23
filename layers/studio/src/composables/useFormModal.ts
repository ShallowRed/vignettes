import type { Ref } from 'vue'

/**
 * Shared modal-form plumbing: reactive state reset to `initial()` every time the
 * modal opens, an error-message slot, and a submit gate. Components keep their
 * own mutation, validation and any extra fields — this only removes the repeated
 * open-watch and the "bail if invalid, clear error, run" dance.
 *
 * `initial` is called on each open, so a modal that edits an entity can read the
 * current props there. The callbacks given to `onReset` run after the reset, for
 * any extra per-open bookkeeping (e.g. a slug derived from the title).
 * `openSinceSent` tells a request that ends whether the modal stayed open since
 * the form was last sent, and `showRefusal` says why the server refused it.
 */
export function useFormModal<T extends object>(open: Ref<boolean>, initial: () => T) {
  const state = reactive(initial()) as T
  const errorMessage = ref('')
  const resets: Array<() => void> = []
  const toast = useToast()
  const { markSent, openSinceSent } = useSentWindow(open)

  watch(open, (now) => {
    if (!now)
      return
    Object.assign(state, initial())
    errorMessage.value = ''
    for (const reset of resets)
      reset()
  })

  /** Run `callback` each time the modal opens, after the reset. */
  function onReset(callback: () => void) {
    resets.push(callback)
  }

  /** Clear the error, then run `action` when `valid`. */
  function runIfValid(valid: boolean, action: () => void) {
    if (!valid)
      return
    errorMessage.value = ''
    markSent()
    action()
  }

  /** Shows a refusal in the modal that sent the form or, once it has closed, in a toast that names `subject`. */
  function showRefusal(message: string, subject: string) {
    if (openSinceSent())
      errorMessage.value = message
    else
      toast.add({ title: message, description: subject, icon: 'i-lucide-triangle-alert', color: 'error' })
  }

  return { state, errorMessage, runIfValid, onReset, openSinceSent, showRefusal }
}

/**
 * Tells a request that ends whether the window that sent it stayed open since: by
 * then the window may show another item, or have gone with its page.
 */
export function useSentWindow(open: Readonly<Ref<boolean>>) {
  let closings = 0
  let sentAt = -1
  watch(open, (now) => {
    if (!now)
      closings++
  })
  onScopeDispose(() => {
    closings++
  })
  return {
    markSent: () => { sentAt = closings },
    openSinceSent: () => open.value && sentAt === closings,
  }
}
