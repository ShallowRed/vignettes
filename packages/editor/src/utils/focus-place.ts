/** A page without a control in its content gives its title a `tabindex`. */
const FOCUSABLE = 'a[href], button:enabled, h1[tabindex="-1"]'
/** The content of a page, of a window or of a layer over the page: the focus stays inside. */
const BOUNDARY = 'main, [role="dialog"], body, body > *'

/** An element of the page and its place in what holds it. */
export interface Place { element: HTMLElement, parent: Element, index: number }

/** `element`, or the button of the menu or of the list of options that holds it. */
function buttonOf(element: Element | null): Element | null {
  let button = element
  for (let popup = button?.closest('[role="menu"], [role="listbox"]'); popup; popup = button?.closest('[role="menu"], [role="listbox"]')) {
    button = popup.matches('[role="menu"]')
      ? document.getElementById(popup.getAttribute('aria-labelledby') ?? '')
      : document.querySelector(`[aria-controls="${CSS.escape(popup.id)}"]`)
  }
  return button
}

/** The place of the element that has the focus, then of what holds it, up to the content of its window or of its page. */
export function placesOfFocus(): Place[] {
  const places: Place[] = []
  let element = buttonOf(document.activeElement)
  while (element instanceof HTMLElement && element.parentElement && !element.matches(BOUNDARY)) {
    places.push({ element, parent: element.parentElement, index: [...element.parentElement.children].indexOf(element) })
    element = element.parentElement
  }
  return places
}

/**
 * Gives the focus back to the first of these places. When its element is
 * disabled, the focus goes to the first control around it. When it left the
 * page, with its row or its card for example, the focus goes to the same control
 * of what took its place, or else to the first one there.
 */
export function focusPlace(places: Place[]) {
  const [origin] = places
  if (origin?.element.isConnected && !origin.element.matches(':disabled'))
    return origin.element.focus()
  for (const [level, { parent, index }] of places.entries()) {
    const heir = parent.isConnected ? parent.children[index] ?? parent.lastElementChild : null
    if (!heir)
      continue
    const twin = places.slice(0, level).reduceRight<Element | undefined>((element, place) => element?.children[place.index], heir)
    const target = [twin, heir, ...heir.querySelectorAll(FOCUSABLE)].find(element => element?.matches(FOCUSABLE))
    if (target)
      return (target as HTMLElement).focus()
  }
}
