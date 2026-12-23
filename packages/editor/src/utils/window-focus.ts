import type { Place } from './focus-place'
import { focusPlace, placesOfFocus } from './focus-place'

/** Where the focus was when each window opened, by the content of the window. */
const openers = new WeakMap<EventTarget, Place[]>()

const content = {
  // The menu that opens a window closes when the window opens.
  onOpenAutoFocus({ target }: Event) {
    if (target)
      openers.set(target, placesOfFocus())
  },
  onCloseAutoFocus({ target }: Event) {
    const { activeElement, body } = document
    // The window that closes may have given the focus itself, to the text of the editor for example.
    if (target instanceof Element && (activeElement === body || target.contains(activeElement)))
      focusPlace(openers.get(target) ?? [])
  },
}

/**
 * The windows that a host opens without a button of their own give the focus
 * back to what opened them. Nuxt UI does so for a window that holds its button
 * alone. The host passes these props to a `UTheme` around its pages.
 */
export const WINDOWS_RETURN_FOCUS = { modal: { content }, slideover: { content } }
