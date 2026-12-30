import { FIRST_SPACE } from '../spaces/index.ts'

// Uploaded media (images) are under `media/` for the first space, in the S3
// bucket of the frozen bundles, and under `spaces/<id>/media/` for the others, in
// the bucket of the spaces when the instance has one (server/storage/space-images.ts).
// Keys are content-hashed → immutable and deduplicated; the
// rules of an image and its name are in `@vignettes/core/media`.
// Nuxt/Nitro-free so both the media store and the serving route reuse it.

/** The folder of the bucket that holds the images of a space other than the first, and nothing else. */
export function spaceMediaFolder(space: number): string {
  if (!Number.isSafeInteger(space) || space <= FIRST_SPACE)
    throw new Error(`The space ${space} has no folder of its own for its images`)
  return `spaces/${space}/media/`
}

/** Object key for an uploaded media asset of a space. */
export function mediaObjectKey(space: number, name: string): string {
  const key = `media/${name.split('/').filter(Boolean).join('/')}`
  return space === FIRST_SPACE ? key : `spaces/${space}/${key}`
}
