/** The origin of the studio for a page of the deck origin, which the server reads in its settings; null on an instance of one origin. */
export function useStudioOrigin() {
  return useState<string | null>('studio-origin', () => (import.meta.server ? useRequestEvent()?.context.studioOrigin : undefined) ?? null)
}
