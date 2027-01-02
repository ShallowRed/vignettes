import type { SpaceOpening } from '#shared/spaces'
import type { CreateSpace, RenameSpace } from '#shared/spaces/creation'
import type { Fetcher } from './http'

/** The spaces of the signed-in account. */
export const spacesApi = {
  /** What the account may still create. */
  opening: (fetch: Fetcher) => fetch<SpaceOpening>('/api/spaces'),
  create: (fetch: Fetcher, space: CreateSpace) =>
    fetch<{ slug: string }>('/api/spaces', { method: 'POST', body: space }),
  rename: (fetch: Fetcher, id: number, change: RenameSpace) => fetch(`/api/spaces/${id}`, { method: 'PATCH', body: change }),
  leave: (fetch: Fetcher, id: number) => fetch(`/api/spaces/${id}/leave`, { method: 'POST' }),
  close: (fetch: Fetcher, id: number) => fetch(`/api/spaces/${id}/close`, { method: 'POST' }),
  reopen: (fetch: Fetcher, id: number) => fetch(`/api/spaces/${id}/reopen`, { method: 'POST' }),
}
