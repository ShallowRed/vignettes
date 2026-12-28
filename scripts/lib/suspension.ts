/** The arguments `on <reason>` or `off` of a suspension, as the reason to write, null for `off`; undefined for any others. */
export function readSuspension([state, ...words]: string[]): { reason: string | null } | undefined {
  const reason = words.join(' ').trim()
  if (state === 'on' && reason)
    return { reason }
  return state === 'off' && !reason ? { reason: null } : undefined
}
