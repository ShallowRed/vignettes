import type { Locator } from '@playwright/test'

// The properties a host page reaches through the rules it sets on every
// element, read on each element of the fixture deck `styles-du-deck`.
const STYLE_PROPERTIES = ['display', 'list-style-type', 'margin', 'padding', 'font-size', 'font-weight', 'line-height', 'border', 'border-bottom', 'max-width', 'color']
const STYLED_ELEMENTS = {
  'heading': 'h2',
  'paragraph': 'p',
  'link': 'p a',
  'inline code': 'p code',
  'bulleted list': 'ul',
  'bulleted item': 'ul > li',
  'numbered list': 'ol',
  'numbered item': 'ol > li',
  'image': 'img',
  'table': 'table',
  'header cell': 'th',
  'cell': 'td',
  'code block': 'pre',
  'code': 'pre code',
  'code line': 'pre .line',
}

/** The computed styles of the slide on screen in `deck`, a `.reveal` element, which the hosts of a deck compare to `deck-styles.json`. */
export function slideStyles(deck: Locator) {
  return deck.evaluate(async (reveal, { properties, elements }) => {
    // The arrow of Reveal changes color over a transition. Its bounce, a CSS
    // animation, lasts longer than a test.
    const transitions = reveal.querySelector('.controls .navigate-right')!.getAnimations().filter(animation => animation instanceof CSSTransition)
    await Promise.all(transitions.map(transition => transition.finished))
    // A width in pixels follows the system font of the machine: `ch` counts the characters.
    const inCharacters = (element: Element, width: string) => {
      const ruler = document.createElement('span')
      ruler.style.cssText = 'display: block; box-sizing: content-box; width: 100ch; max-width: none'
      element.append(ruler)
      const characters = Number.parseFloat(width) * 100 / Number.parseFloat(getComputedStyle(ruler).width)
      ruler.remove()
      return `${Math.round(characters * 10) / 10}ch`
    }
    const read = (element: Element | null) => element && Object.fromEntries(properties.map((property) => {
      const value = getComputedStyle(element).getPropertyValue(property)
      return [property, property === 'max-width' && value.endsWith('px') ? inCharacters(element, value) : value]
    }))
    const slide = reveal.querySelector('.slides section.present')!
    const styles = {
      ...Object.fromEntries(Object.entries(elements).map(([name, selector]) => [name, read(slide.querySelector(selector))])),
      'code tokens': [...slide.querySelectorAll('pre .line span')].map(token => ({ token: token.textContent, ...read(token) })),
      'command': read(reveal.querySelector('.controls .navigate-right')),
    }
    return `${JSON.stringify(styles, null, 2)}\n`
  }, { properties: STYLE_PROPERTIES, elements: STYLED_ELEMENTS })
}

/** The display of each slide and each stack of `deck`, those off the screen included, which Reveal marks `hidden` and moves during a transition. */
export function slideDisplays(deck: Locator) {
  return deck.locator('.slides section').evaluateAll(sections => `${JSON.stringify(sections
    .map(section => `${section.classList.contains('stack') ? 'stack' : [...section.classList].filter(name => /^(?:slide-h|layout-media)/.test(name)).join(' ')}${section.hasAttribute('hidden') ? ', hidden' : ''}: ${getComputedStyle(section).display}`), null, 2)}\n`)
}
