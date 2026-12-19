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
 * the form was last sent.
 */
export function useFormModal<T extends object>(open: Ref<boolean>, initial: () => T) {
  const state = reactive(initial()) as T
  const errorMessage = ref('')
  const resets: Array<() => void> = []
  let closings = 0
  let sentAt = -1

  watch(open, (now) => {
    if (now) {
      Object.assign(state, initial())
      errorMessage.value = ''
      for (const reset of resets)
        reset()
    }
    else {
      closings++
    }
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
    sentAt = closings
    action()
  }

  /** Whether the modal is open and has not closed since the form was last sent. */
  function openSinceSent() {
    return open.value && sentAt === closings
  }

  return { state, errorMessage, runIfValid, onReset, openSinceSent }
}
