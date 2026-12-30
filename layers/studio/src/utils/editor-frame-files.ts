/** The files of the space that a deck shows as images: those people upload and those of the instance. */
const IMAGE_PATH = /^\/(?:media|images)\/[^\\]+$/

/**
 * The path of a file that the frame of the editor may ask the edit page to read
 * with the session of the person, null for any other address. The frame draws a
 * text that another person may have written, so the path is read as the browser
 * and the server read it: `/media/../api/users` names a route of the studio.
 */
export function frameFilePath(path: string): string | null {
  const base = 'https://studio.invalid'
  if (!URL.canParse(path, base))
    return null
  const { origin, pathname, search } = new URL(path, base)
  // An encoded slash, backslash or dot would make another path once decoded.
  return origin === base && IMAGE_PATH.test(pathname) && !/%(?:2e|2f|5c)/i.test(pathname) ? `${pathname}${search}` : null
}
