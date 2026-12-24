// The members of the object Reveal passes to a plugin's `init` that the plugin uses;
// `scroll` is the scroll view controller.
interface RevealDeck {
  getConfig: () => { hash?: boolean, history?: boolean }
  configure: (options: Record<string, unknown>) => void
  on: (type: string, listener: () => void) => void
  getViewportElement: () => HTMLElement
  getSlidesElement: () => HTMLElement
  getCurrentSlide: () => HTMLElement | undefined
  setCurrentScrollPage: (slide: HTMLElement, h: number, v: number) => void
  scroll: {
    slideTriggers: (ScrollTrigger & { page: ScrollPage })[]
    scrollTriggerHeight: number
    setTriggerRanges: () => void
    deactivateTrigger: (trigger: ScrollTrigger) => void
    activate: () => void
    isActive: () => boolean
    layout: () => void
    scrollToSlide: (slide: HTMLElement) => void
    syncScrollPosition: () => void
    restoreScrollPosition: () => void
  }
}

/** A length of the scroll that opens a slide or shows one of its steps, from 0 to 1. */
interface ScrollTrigger {
  range: [start: number, end: number]
  activate: () => void
}

/** The page of a slide. A slide with steps has a trigger for each, after the one that hides them all. */
interface ScrollPage {
  pageHeight: number
  totalHeight: number
  scrollTriggers: ScrollTrigger[]
  fragments?: HTMLElement[]
}

/**
 * Reveal plugin that opens a link to a slide on that slide in the scroll view, the
 * view Reveal switches to below `scrollActivationWidth` (435px by default).
 *
 * Reveal switches to the scroll view while it lays the deck out, before it reads
 * the URL hash, and writes the first slide's hash over the link. The plugin turns
 * the URL writing off until Reveal is ready.
 *
 * Reveal scrolls to a slide at its share of the scroll triggers, which lies above
 * the slide's page by up to a viewport height, and scroll snapping settles on the
 * previous page (hakimel/reveal.js#3815). The plugin scrolls to the page itself,
 * centered as the snapping does when it is shorter than the screen, and goes back
 * to it after each layout until the reader moves: the pages above take their
 * length as their content mounts.
 *
 * Reveal finds the current slide from the scroll position alone, and several
 * slides share the one at each end of the deck. The slide the plugin scrolls to
 * becomes the current one. Reveal also restores the last scroll position of the
 * tab, and then ignores a link to the slide it finds there: the plugin drops that
 * position when the address names a slide.
 *
 * The frozen bundle inlines the source of this function, so its body refers to
 * nothing outside it.
 */
export function scrollViewLinks() {
  return {
    id: 'scroll-view-links',
    init(deck: RevealDeck) {
      const { hash, history } = deck.getConfig()
      deck.configure({ hash: false, history: false })
      deck.on('ready', () => deck.configure({ hash, history }))

      const scrollView = deck.scroll
      const scrollToSlide = scrollView.scrollToSlide.bind(scrollView)
      let opened: HTMLElement | undefined
      let openedAt = 0
      scrollView.scrollToSlide = (slide) => {
        opened = slide
        const page = slide.closest('.scroll-page')
        if (!scrollView.isActive() || !page)
          return scrollToSlide(slide)
        const viewport = deck.getViewportElement()
        const { top, height } = page.getBoundingClientRect()
        viewport.scrollTop += top - viewport.getBoundingClientRect().top - Math.max(viewport.offsetHeight - height, 0) / 2
        openedAt = viewport.scrollTop
        showOpened()
      }
      const syncScrollPosition = scrollView.syncScrollPosition.bind(scrollView)
      scrollView.syncScrollPosition = () => {
        syncScrollPosition()
        if (Math.abs(deck.getViewportElement().scrollTop - openedAt) <= 1)
          showOpened()
      }
      // The later slides of an auto-animation share the page of the first one, which is on screen.
      function showOpened() {
        if (opened && opened !== deck.getCurrentSlide() && opened.closest('.scroll-page')?.querySelector('section') === opened)
          deck.setCurrentScrollPage(opened, Number(opened.dataset.indexH), Number(opened.dataset.indexV))
      }
      const restoreScrollPosition = scrollView.restoreScrollPosition.bind(scrollView)
      scrollView.restoreScrollPosition = () => {
        if (!hash || !window.location.hash)
          restoreScrollPosition()
      }
      const layout = scrollView.layout.bind(scrollView)
      scrollView.layout = () => {
        layout()
        if (scrollView.isActive() && opened?.isConnected)
          scrollView.scrollToSlide(opened)
      }
      deck.on('ready', () => {
        for (const move of ['touchstart', 'wheel', 'pointerdown', 'keydown'])
          deck.getViewportElement().addEventListener(move, () => opened = undefined, { passive: true })
      })
    },
  }
}

/**
 * Reveal plugin that loads every frame of the deck in the scroll view. The
 * frames wait in Reveal's lazy `data-src` until their slide is shown, and the
 * scroll view of Reveal 5.2.1 loads and unloads a page on alternate scroll
 * events: a frame would reload on each scroll, or stay blank. A frame with
 * `src` and without Reveal's `data-src` and `data-lazy-loaded` stays loaded.
 *
 * The frozen bundle inlines the source of this function, so its body refers to
 * nothing outside it.
 */
export function scrollViewFrames() {
  return {
    id: 'scroll-view-frames',
    init(deck: RevealDeck) {
      const scrollView = deck.scroll
      const activate = scrollView.activate.bind(scrollView)
      scrollView.activate = () => {
        activate()
        deck.getSlidesElement().querySelectorAll('iframe[data-src], iframe[data-lazy-loaded]').forEach((frame) => {
          const src = frame.getAttribute('data-src')
          if (src && frame.getAttribute('src') !== src)
            frame.setAttribute('src', src)
          frame.removeAttribute('data-src')
          frame.removeAttribute('data-lazy-loaded')
        })
      }
    },
  }
}

/**
 * Reveal plugin that shows every step of a slide in the scroll view while the
 * scroll holds the slide on screen.
 *
 * Reveal gives an equal share of the scroll to each step and to each slide
 * without steps. In the compact layout, a slide with steps takes the height of
 * the screen on top of the scroll of its steps, and the others their own height:
 * a slide would leave before its last steps, and the deck end before those of
 * its last slide. The plugin computes the ranges from the heights of the pages.
 * Reveal compares the range of a slide with the share of the scroll done, and
 * the range of a step with the position of the middle of the screen.
 *
 * Reveal updates the steps of the current slide alone. A fast scroll or a link
 * can pass a slide before its last step: the plugin shows its remaining steps.
 *
 * The frozen bundle inlines the source of this function, so its body refers to
 * nothing outside it.
 */
export function scrollViewSteps() {
  return {
    id: 'scroll-view-steps',
    init(deck: RevealDeck) {
      const scrollView = deck.scroll
      const setTriggerRanges = scrollView.setTriggerRanges.bind(scrollView)
      scrollView.setTriggerRanges = () => {
        setTriggerRanges()
        const { scrollHeight } = deck.getViewportElement()
        const stepHeight = scrollView.scrollTriggerHeight
        let top = 0
        for (const slide of scrollView.slideTriggers) {
          const { pageHeight, totalHeight, scrollTriggers } = slide.page
          const bottom = top + totalHeight
          slide.range = [top / scrollHeight, bottom / scrollHeight]
          let start = top
          scrollTriggers.forEach((trigger, index) => {
            const end = index === scrollTriggers.length - 1 ? bottom : top + pageHeight / 2 + (index + 0.5) * stepHeight
            trigger.range = [start / scrollHeight, end / scrollHeight]
            start = end
          })
          top = bottom
        }
        // Rounding could end the last slide before the end of the scroll.
        scrollView.slideTriggers.at(-1)!.range[1] = 1
      }
      const syncScrollPosition = scrollView.syncScrollPosition.bind(scrollView)
      scrollView.syncScrollPosition = () => {
        syncScrollPosition()
        const { offsetHeight, scrollHeight, scrollTop } = deck.getViewportElement()
        const middle = (scrollTop + offsetHeight / 2) / scrollHeight
        for (const { page: { fragments, scrollTriggers } } of scrollView.slideTriggers) {
          const last = scrollTriggers.at(-1)
          if (last && middle >= last.range[0] && fragments?.some(fragment => !fragment.classList.contains('visible'))) {
            scrollTriggers.forEach(trigger => scrollView.deactivateTrigger(trigger))
            last.activate()
          }
        }
      }
    },
  }
}
