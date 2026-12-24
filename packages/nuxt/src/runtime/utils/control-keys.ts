const MENU = '[role="menu"], [role="listbox"]'
const PRESSED_BY_SPACE = 'button, summary, [role="button"]'

/**
 * Tells which keys the controls of the page use themselves, so the deck leaves
 * them alone: a menu takes them all, and a button reached with the keyboard takes
 * the space bar. A button clicked with the mouse keeps the focus, and leaves the
 * space bar to the deck.
 */
export function watchControlKeys() {
  // Read as the focus arrives: the next key makes a clicked button `:focus-visible` too.
  let reachedWithKeyboard = false
  const readFocus = ({ target }: FocusEvent) => {
    reachedWithKeyboard = (target as Element).matches(':focus-visible')
  }
  document.addEventListener('focusin', readFocus)

  return {
    controlTakesKey({ key, target }: Partial<Pick<KeyboardEvent, 'key' | 'target'>>): boolean {
      // The speaker view gives Reveal the code of a key, without an event of the page.
      if (!(target instanceof Element))
        return false
      return target.closest(MENU) !== null
        || (key === ' ' && reachedWithKeyboard && target.closest(PRESSED_BY_SPACE) !== null)
    },
    stop: () => document.removeEventListener('focusin', readFocus),
  }
}
