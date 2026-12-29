import type { SpaceOpening } from '#shared/spaces'
import type { CreateSpace } from '#shared/spaces/creation'
import type { Fetcher } from './http'

/** The spaces of the signed-in account. */
export const spacesApi = {
  /** What the account may still create. */
  opening: (fetch: Fetcher) => fetch<SpaceOpening>('/api/spaces'),
  create: (fetch: Fetcher, space: CreateSpace) =>
    fetch<{ slug: string }>('/api/spaces', { method: 'POST', body: space }),
}
