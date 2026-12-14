import type { DeckMetaPatch } from '#shared/presentations'

/**
 * The fields of `after` that differ from `before`, so that a save leaves alone
 * a setting another request changed while the panel was open.
 */
export function changedMeta(before: DeckMetaPatch, after: DeckMetaPatch): DeckMetaPatch {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key as keyof DeckMetaPatch])) as DeckMetaPatch
}
