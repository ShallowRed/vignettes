import type { PresentationData } from '../types/presentation.ts'
import type { PresentationReading } from '../utils/presentation-data.ts'
import { createError, useAsyncData, useRequestEvent, useRequestFetch } from '#imports'
import { longTable } from '@vignettes/core/deck'
import { defaultMetadata } from '../config/presentation.ts'
import { buildPresentationData, COSTLY_DRAFT, presentationOf } from '../utils/presentation-data.ts'

declare module 'h3' {
  interface H3EventContext {
    /** Reads the text of a deck for the server render in place of the process that draws it, when the host provides it. */
    readPresentation?: (raw: string, options: { draft: boolean }) => Promise<PresentationReading>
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
  const event = import.meta.server ? useRequestEvent() : undefined
  const { data, error, status, refresh } = useAsyncData(
    `presentation-${slug}${draft ? '-draft' : ''}`,
    async (): Promise<PresentationData> => {
      const response = apiUrl
        ? await (apiUrl.startsWith('/') && !apiUrl.startsWith('//') ? requestFetch : $fetch)<{ content: string }>(apiUrl)
        : await requestFetch<{ content: string }>(`/api/presentations/${slug}`, draft ? { query: { draft: '' } } : {})

      if (import.meta.server && draft && longTable(response.content))
        throw createError({ statusCode: 422, statusMessage: 'The server does not render a draft this costly to read', data: { reason: COSTLY_DRAFT } })

      const read = event?.context.readPresentation
      return read ? presentationOf(await read(response.content, { draft })) : buildPresentationData(response.content)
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
