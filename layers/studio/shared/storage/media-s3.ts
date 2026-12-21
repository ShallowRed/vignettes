import { FIRST_SPACE } from '../spaces'

// Uploaded media (images) live in the same S3 bucket as frozen bundles, under a
// `media/` prefix for the first space and `spaces/<id>/media/` for the others.
// Keys are content-hashed → immutable and deduplicated; the
// rules of an image and its name are in `@vignettes/core/media`.
// Nuxt/Nitro-free so both the media store and the serving route reuse it.

/** Object key for an uploaded media asset of a space. */
export function mediaObjectKey(space: number, name: string): string {
  const key = `media/${name.split('/').filter(Boolean).join('/')}`
  return space === FIRST_SPACE ? key : `spaces/${space}/${key}`
}
