import type { SpaceRoom } from '#shared/spaces'

/** From which share of a limit, in percent, the studio warns that a space is almost full. */
const ALMOST_FULL = 90

/** The share of its limit that a space holds, in percent. */
export function shareOf({ used, limit }: Pick<SpaceRoom, 'used' | 'limit'>): number {
  return limit > 0 ? Math.min(100, used / limit * 100) : 100
}

export function isAlmostFull(room: Pick<SpaceRoom, 'used' | 'limit'>): boolean {
  return shareOf(room) >= ALMOST_FULL
}
