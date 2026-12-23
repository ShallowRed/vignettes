/** What held the focus when each window opened, by the content of the window. */
const openers = new WeakMap<EventTarget, HTMLElement>()

/** `element`, or the button of the menu that holds it: the menu closes when the window opens. */
function openerOf(element: Element | null): HTMLElement | null {
  let opener = element
  for (let menu = opener?.closest('[role="menu"]'); menu; menu = opener?.closest('[role="menu"]'))
    opener = document.getElementById(menu.getAttribute('aria-labelledby') ?? '')
  return opener instanceof HTMLElement && opener !== document.body ? opener : null
}

const content = {
  onOpenAutoFocus({ target }: Event) {
    const opener = openerOf(document.activeElement)
    if (target && opener)
      openers.set(target, opener)
  },
  onCloseAutoFocus({ target }: Event) {
    const { activeElement, body } = document
    // The window that closes may have given the focus itself, to the text of the editor for example.
    if (target instanceof Element && (activeElement === body || target.contains(activeElement)))
      openers.get(target)?.focus()
  },
}

/**
 * The windows that a host opens without a button of their own give the focus
 * back to what opened them. Nuxt UI does so for a window that holds its button
 * alone. The host passes these props to a `UTheme` around its pages.
 */
export const WINDOWS_RETURN_FOCUS = { modal: { content }, slideover: { content } }
