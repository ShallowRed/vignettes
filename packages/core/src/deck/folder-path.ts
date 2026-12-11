import { isDeckSlug } from './source.ts'

/** The segments of a folder path such as `folder` or `folder/subfolder`, or null when the value is empty or a segment is empty or not a slug. */
export function folderSegments(value: string): string[] | null {
  if (typeof value !== 'string' || value === '')
    return null
  const segments = value.split('/')
  return segments.every(isDeckSlug) ? segments : null
}

export function rootFolderOf(path: string): string {
  const end = path.indexOf('/')
  return end === -1 ? path : path.slice(0, end)
}

export function parentOf(path: string): string | null {
  const end = path.lastIndexOf('/')
  return end === -1 ? null : path.slice(0, end)
}

export function joinFolderPath(parent: string | null | undefined, slug: string): string {
  return parent ? `${parent}/${slug}` : slug
}
