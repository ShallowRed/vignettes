import type { SandboxEvent } from '../utils/sandbox-events'
import { currentVisit, deckViewCounts, pageViewEvent, routeTemplate, sendToUmami, studioEventPayload } from '../../../layers/studio/src/utils/page-view'
import { sandboxEventData } from '../utils/sandbox-events'

/**
 * What the pages of the sandbox send to Umami, on a build that sets
 * `NUXT_PUBLIC_UMAMI_HOST`. `track` sends an event of the catalog
 * (`sandbox-events.ts`): call it after the action succeeds. The address sent is
 * the one of the page, without its query and its fragment, which name a slide.
 */
export function useSandboxEvent() {
  const { host, websiteId } = useRuntimeConfig().public.umami
  const page = routeTemplate(useRoute().matched.at(-1)!.path)
  const counts = Boolean(host && websiteId)

  function track(...event: SandboxEvent): void {
    const data = counts && sandboxEventData(...event)
    if (data)
      sendToUmami(host, studioEventPayload(event[0], data, page, websiteId))
  }

  /**
   * Sends the page view of a presentation that opens, once Nuxt has hydrated the
   * page: a generated page has no query before. The speaker view shows the deck
   * in two frames, and the print view, its way back and a reload show again a
   * presentation already counted.
   */
  function trackPresentation(speakerViewFrame: boolean): void {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    const opens = navigation?.type === 'navigate' && !document.referrer.startsWith(`${location.origin}${location.pathname}`)
    if (counts && opens && deckViewCounts({ publicDeck: true, draft: false, speakerViewFrame, search: location.search }))
      sendToUmami(host, pageViewEvent({ url: page, title: page }, currentVisit(websiteId)))
  }

  return { track, trackPresentation }
}
