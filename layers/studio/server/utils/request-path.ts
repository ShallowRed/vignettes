import type { H3Event } from 'h3'
import { resolve, sep } from 'node:path'
import { safePathSegments } from '@vignettes/core/paths'

function notFound(): Error {
  return createError({ statusCode: 404, statusMessage: 'Not found' })
}

/**
 * The segments of a path, decoded once; none for a path that could leave the
 * directory or the prefix it is read under, a malformed escape or an empty path.
 */
export function decodedPathSegments(path: string): string[] | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  }
  catch {
    return null
  }
  const segments = safePathSegments(decoded)
  return segments?.length ? segments : null
}

/**
 * The segments of the `path` parameter of a file route, decoded once
 * (`decodedPathSegments`); a path it refuses answers 404, as a missing file does.
 */
export function requestPathSegments(event: H3Event): string[] {
  const segments = decodedPathSegments(getRouterParam(event, 'path') || '')
  if (!segments)
    throw notFound()
  return segments
}

/** The file the segments name under `root`; 404 when the resolved path lands outside it. */
export function fileUnder(root: string, segments: string[]): string {
  const base = resolve(root)
  const path = resolve(base, ...segments)
  if (!path.startsWith(base + sep))
    throw notFound()
  return path
}
