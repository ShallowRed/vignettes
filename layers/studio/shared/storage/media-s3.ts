import { FIRST_SPACE } from '../spaces'

// Uploaded media (images) are under `media/` for the first space, in the S3
// bucket of the frozen bundles, and under `spaces/<id>/media/` for the others, in
// the bucket of the spaces when the instance has one (server/utils/media-store.ts).
// Keys are content-hashed → immutable and deduplicated; the
// rules of an image and its name are in `@vignettes/core/media`.
// Nuxt/Nitro-free so both the media store and the serving route reuse it.

/** Object key for an uploaded media asset of a space. */
export function mediaObjectKey(space: number, name: string): string {
  const key = `media/${name.split('/').filter(Boolean).join('/')}`
  return space === FIRST_SPACE ? key : `spaces/${space}/${key}`
}
