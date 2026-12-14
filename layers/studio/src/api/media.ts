import type { Fetcher } from './http'

/** The images of the decks. */
export const mediaApi = {
  /**
   * Uploads an image to the media of a deck: the server checks it against the
   * rights of the actor on the deck, stores it under the name of its bytes and
   * answers its address, `/media/<name>`.
   */
  upload: (fetch: Fetcher, deck: string, file: File) => {
    const body = new FormData()
    body.append('file', file)
    return fetch<{ src: string }>('/api/media', { method: 'POST', body, query: { deck } })
  },
  /** The bytes of an uploaded image, `/media/<name>`. */
  read: (fetch: Fetcher, name: string) => fetch<ArrayBuffer>(`/media/${name}`, { responseType: 'arrayBuffer' }),
}
