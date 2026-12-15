/**
 * Minimal in-memory fixed-window rate limiter. Enough for a single-instance
 * deployment (the whole app already runs off one SQLite file); a multi-instance
 * setup would need a shared store instead.
 */

interface Window {
  count: number
  resetAt: number
}

const windows = new Map<string, Window>()

/**
 * Record one attempt for `key`, or an attempt of another `weight`. Returns true
 * while the key stays within `limit` per `windowMs`, false once it is over. Expired windows reset on the
 * next attempt, and stale entries are pruned opportunistically so the map cannot
 * grow without bound.
 */
export function hitRateLimit(key: string, limit: number, windowMs: number, now: number = Date.now(), weight = 1): boolean {
  const current = windows.get(key)

  if (!current || now >= current.resetAt) {
    if (windows.size > 10_000)
      prune(now)
    windows.set(key, { count: weight, resetAt: now + windowMs })
    return weight <= limit
  }

  current.count += weight
  return current.count <= limit
}

/** Whether `key` used up its `limit` in the current window, without recording an attempt. */
export function rateLimitReached(key: string, limit: number, now: number = Date.now()): boolean {
  const current = windows.get(key)
  return current !== undefined && now < current.resetAt && current.count >= limit
}

function prune(now: number): void {
  for (const [key, window] of windows) {
    if (now >= window.resetAt)
      windows.delete(key)
  }
}

/** Test-only: drop all recorded windows. */
export function resetRateLimits(): void {
  windows.clear()
}
