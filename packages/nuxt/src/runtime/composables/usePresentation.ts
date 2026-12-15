import type { PresentationData } from '../types/presentation.ts'
import type { ReadPresentation } from '../utils/presentation-data.ts'
import { setResponseStatus, useAsyncData, useRequestEvent, useRequestFetch, useRuntimeConfig } from '#imports'
import { defaultMetadata } from '../config/presentation.ts'
import { buildPresentationData, presentationOf } from '../utils/presentation-data.ts'

declare module 'h3' {
  interface H3EventContext {
    readPresentation?: ReadPresentation
  }
}

export function usePresentation(slug: string, apiUrl?: string, options: { draft?: boolean } = {}) {
  // `draft`: the working draft instead of the published version (editors only;
  // the API refuses it otherwise).
  const draft = options.draft === true
  // Must be called in setup scope. useRequestFetch re-emits the session cookie in
  // SSR so a logged-in user can load a PROTECTED deck (else the API sees anonymous).
  // Only for a path of this site: an external apiUrl uses bare $fetch to avoid
  // leaking the cookie to a third party.
  const requestFetch = useRequestFetch()
  // Read in setup too: both need the context of Nuxt, which ends at the first
  // `await` of the handler below. The browser has no event and reads the deck itself.
  const event = useRequestEvent()
  const read = event?.context.readPresentation
  if (event && !read && useRuntimeConfig().vignettes?.hostReading)
    throw new Error('The host reads the decks, and gave no `readPresentation` to this request')
  const { data, error, status, refresh } = useAsyncData(
    `presentation-${slug}${draft ? '-draft' : ''}`,
    async (): Promise<PresentationData> => {
      const response = apiUrl
        ? await (apiUrl.startsWith('/') && !apiUrl.startsWith('//') ? requestFetch : $fetch)<{ content: string }>(apiUrl)
        : await requestFetch<{ content: string }>(`/api/presentations/${slug}`, draft ? { query: { draft: '' } } : {})

      if (read) {
        return presentationOf(await read(response.content, { slug, draft }).catch((error) => {
          setResponseStatus(event!, error.statusCode)
          throw error
        }))
      }
      return buildPresentationData(response.content)
    },
    {
      default: () => ({
        slides: [],
        metadata: defaultMetadata(),
      }),
    },
  )

  return {
    presentationData: data,
    error,
    status,
    refresh,
  }
}
