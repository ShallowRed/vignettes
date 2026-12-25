import type { DeckMessages } from '@vignettes/core/render'
import type { RevealApi } from 'reveal.js'
import type { Ref } from 'vue'
import type { RevealConfig } from '../types/presentation.ts'
import { isDeckUrl } from '@vignettes/core/deck'
import { deckMessages, EMBED_REFERRER_POLICY, embedSandbox, frameFocus, inSpeakerViewFrame, localizedNotes, mergeRevealConfig, scrollViewFrames, scrollViewLinks, scrollViewSteps } from '@vignettes/core/render'
import { watchControlKeys } from '../utils/control-keys.ts'

/**
 * Reveal calls its API for the message of any window, and its overlay writes the
 * address that `setState` gives into its HTML. The speaker view drives its
 * frames of the deck with these messages, from the origin of the deck: a message
 * of another origin stops here, before the listener of Reveal.
 */
function refuseForeignMessage(event: MessageEvent) {
  if (event.origin !== window.location.origin)
    event.stopImmediatePropagation()
}

/**
 * The speaker view gives the slide on screen to its two frames once the first
 * one says that it is ready. The frame of the next slide may be ready later, on
 * a page that draws its deck in the browser, and would stay on its first slide:
 * it says so too, as Reveal does in the first one, and the speaker view gives
 * the slide again.
 */
function tellSpeakerView() {
  if (window.parent !== window && inSpeakerViewFrame(window.location.search))
    window.parent.postMessage(JSON.stringify({ namespace: 'reveal', eventName: 'ready' }), window.location.origin)
}

export function useReveal(
  container: Ref<HTMLElement | null>,
  config: Readonly<Ref<Partial<RevealConfig>>>,
  messages: DeckMessages = deckMessages(),
) {
  let revealInstance: RevealApi | null = null
  let overlayObserver: MutationObserver | null = null
  let lateContentObserver: MutationObserver | null = null
  let controlKeys: ReturnType<typeof watchControlKeys> | null = null
  // One listener per deck, so the teardown of one deck leaves the others theirs.
  const refuseMessage = (event: MessageEvent) => refuseForeignMessage(event)

  // Reveal's preview overlay creates its own iframe that escapes the sandbox we
  // put on inline embeds; without this a link clicked inside the lightbox could
  // navigate the whole window away. Apply the sandbox of inline embeds and
  // reload under the policy.
  function sandboxOverlayIframes() {
    const root = container.value
    if (!root)
      return
    const iframes = root.querySelectorAll<HTMLIFrameElement>(
      '.r-overlay iframe:not([data-embed-sandboxed])',
    )
    iframes.forEach((iframe) => {
      const src = iframe.getAttribute('src') ?? ''
      iframe.setAttribute('sandbox', embedSandbox(src, window.location.origin))
      iframe.setAttribute('referrerpolicy', EMBED_REFERRER_POLICY)
      iframe.setAttribute('data-embed-sandboxed', '')
      // Re-trigger the load so the sandbox policy applies to the document.
      if (src && isDeckUrl(src))
        iframe.setAttribute('src', src)
      else
        iframe.removeAttribute('src')
    })
  }

  function observeOverlays() {
    if (typeof window === 'undefined' || !container.value)
      return
    overlayObserver = new MutationObserver(() => sandboxOverlayIframes())
    overlayObserver.observe(container.value, { childList: true, subtree: true })
  }

  // With `fragments: false`, Reveal marks the fragments visible once, when it is
  // configured. Components that lay out after mount (Diagram, JsonTour, Mermaid)
  // add their `fragment` class later, and a Vue re-render resets the class list:
  // those fragments would stay hidden. Mark them visible whenever they appear.
  function showLateFragments() {
    if (revealInstance?.getConfig().fragments !== false)
      return
    revealInstance.getSlidesElement()
      ?.querySelectorAll('.fragment:not(.visible)')
      .forEach((element: Element) => element.classList.add('visible'))
  }

  // Reveal loads the frames of a slide from their `data-src` when it opens the
  // slide. The body of a slide mounts after its section (`MDCRenderer` has an
  // async setup), so a frame of a slide rendered again on screen appears after
  // the host has synced Reveal: Reveal starts the content of the slide again.
  function startLateFrames(records: MutationRecord[]) {
    const slide = revealInstance?.getCurrentSlide()
    if (!slide)
      return
    const isLateFrame = (node: Node) => node instanceof Element && slide.contains(node)
      && (node.matches('iframe[data-src]') || node.querySelector('iframe[data-src]') !== null)
    if (records.some(record => [...record.addedNodes].some(isLateFrame)))
      revealInstance?.startEmbeddedContent()
  }

  // The scroll view of a phone gives each step of a slide its length of scroll
  // when Reveal lays the deck out: the fragments that mount later would never
  // show. Reveal then lays the deck out again, once for each count of fragments,
  // since a layout changes the pages this observer watches.
  let scrolledFragments = 0
  function scrollLateFragments() {
    if (!revealInstance?.isScrollView())
      return
    const { length } = revealInstance.getSlidesElement().querySelectorAll('.fragment')
    if (length === scrolledFragments)
      return
    scrolledFragments = length
    revealInstance.layout()
  }

  function observeLateContent() {
    const slides = revealInstance?.getSlidesElement()
    if (!slides)
      return
    lateContentObserver = new MutationObserver((records) => {
      showLateFragments()
      scrollLateFragments()
      startLateFrames(records)
    })
    lateContentObserver.observe(slides, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
    showLateFragments()
    scrollLateFragments()
  }

  async function initialize() {
    if (!container.value)
      return

    // Dynamic import to avoid SSR issues.
    const { default: Reveal } = await import('reveal.js')
    // Speaker view (key S): reads each slide's `aside.notes`, in the language of the deck.
    const { default: RevealNotes } = await import('reveal.js/plugin/notes/notes.esm.js')

    // The import above yields to the event loop; a fast route change can unmount
    // the deck in that gap, nulling `container.value`. Constructing Reveal then
    // makes it fall back to `document.querySelector('.reveal')` — gone too — which
    // logs "Unable to find presentation root" and crashes reading `.slides`.
    if (!container.value)
      return

    const mergedConfig = mergeRevealConfig(config.value)
    controlKeys = watchControlKeys()
    const { keyboardCondition } = mergedConfig
    const deckTakesKey = (event: KeyboardEvent) => {
      if (controlKeys?.controlTakesKey(event))
        return false
      return typeof keyboardCondition === 'function'
        ? keyboardCondition(event)
        : keyboardCondition !== 'focused' || revealInstance?.isFocused() === true
    }

    window.addEventListener('message', refuseMessage, { capture: true })

    revealInstance = new Reveal(container.value, { ...mergedConfig, keyboardCondition: deckTakesKey, plugins: [localizedNotes(RevealNotes(), messages), scrollViewLinks, scrollViewFrames, scrollViewSteps, frameFocus] })
    await revealInstance.initialize()

    // Sync to pick up Vue-rendered content (lightbox, previews, fragments won't
    // work otherwise since it renders after mount).
    revealInstance.sync()

    observeOverlays()
    observeLateContent()
    tellSpeakerView()

    return revealInstance
  }

  // Call after dynamically adding/removing slides or content.
  //
  // Reveal gives each slide its state (`past`, `present`, `future`) when it
  // opens a slide, and its `sync()` keeps the states it finds. A slide whose
  // text changes is rendered as a new section, without state: it shows over the
  // slide on screen, or in its place while Reveal holds the section that left
  // the document. Reveal opens the slide at the same indices, which gives every
  // section its state and makes the section at these indices the current slide.
  function sync() {
    if (!revealInstance)
      return
    revealInstance.sync()
    const unplaced = revealInstance.getSlidesElement().querySelector(':scope > section:not(.past, .present, .future)')
    if (unplaced || revealInstance.getCurrentSlide()?.isConnected === false) {
      const { h, v } = revealInstance.getIndices()
      revealInstance.slide(h, v)
    }
  }

  // Each sync creates the backgrounds of the deck again, and reads their style
  // one by one. The components that draw after mount ask for one each: the
  // requests of the same moment share a sync.
  let requestedSync: ReturnType<typeof setTimeout> | undefined
  function requestSync() {
    clearTimeout(requestedSync)
    requestedSync = setTimeout(sync)
  }

  function syncSlide(slide: HTMLElement) {
    if (revealInstance) {
      revealInstance.syncSlide(slide)
    }
  }

  function destroy() {
    clearTimeout(requestedSync)
    if (overlayObserver) {
      overlayObserver.disconnect()
      overlayObserver = null
    }
    if (lateContentObserver) {
      lateContentObserver.disconnect()
      lateContentObserver = null
    }
    controlKeys?.stop()
    if (revealInstance) {
      revealInstance.destroy()
      revealInstance = null
    }
    window.removeEventListener('message', refuseMessage, { capture: true })
  }

  function getInstance() {
    return revealInstance
  }

  function slide(indexh: number, indexv?: number, indexf?: number) {
    if (revealInstance) {
      revealInstance.slide(indexh, indexv, indexf)
    }
  }

  function getIndices() {
    return revealInstance?.getIndices() || { h: 0, v: 0, f: 0 }
  }

  function on(event: string, callback: (event: any) => void) {
    if (revealInstance) {
      revealInstance.on(event, callback)
    }
  }

  function off(event: string, callback: (event: any) => void) {
    if (revealInstance) {
      revealInstance.off(event, callback)
    }
  }

  return {
    initialize,
    destroy,
    getInstance,
    sync,
    requestSync,
    syncSlide,
    slide,
    getIndices,
    on,
    off,
  }
}
