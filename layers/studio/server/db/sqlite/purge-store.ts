import type { PurgeStore } from '../ports.ts'

/** SQLite adapter for the end of the closed spaces and accounts: a SQLite database holds the first space alone, which nobody closes. */
export function createPurgeStore(): PurgeStore {
  return {
    due: async () => ({ spaces: [], accounts: [] }),
    dueInvitations: async () => [],
    eraseSpace: async () => null,
    eraseAccount: async () => null,
    eraseInvited: async () => false,
    pendingImages: async () => [],
    async imagesErased() {},
    openSpaces: async () => [],
    async releaseUnused() {},
    takeReleased: async () => null,
    async imagesRemoved() {},
  }
}
