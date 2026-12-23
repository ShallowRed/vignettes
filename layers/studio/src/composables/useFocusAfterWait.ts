import { focusPlace, placesOfFocus } from '@vignettes/editor/focus-place'

/**
 * A button is disabled while it waits for an answer, so the page loses the
 * focus. The focus comes back to the place of the button after the answer.
 */
export function useFocusAfterWait(waiting: () => boolean | undefined) {
  let places: ReturnType<typeof placesOfFocus> = []
  // Before the page disables the button.
  watch(waiting, (now) => {
    if (now)
      places = placesOfFocus()
  }, { flush: 'sync' })
  watch(waiting, (now) => {
    if (!now && document.activeElement === document.body)
      focusPlace(places)
  }, { flush: 'post' })
}
