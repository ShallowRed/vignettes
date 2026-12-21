import type { SpaceStores } from '../../layers/studio/server/db/ports'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { joinCurrentSpace } from '../../layers/studio/server/utils/users'
import { ADAPTERS, useAdapter } from './helpers/adapters'

const current = vi.hoisted(() => ({ stores: undefined as SpaceStores | undefined }))
vi.mock('../../layers/studio/server/utils/db', () => ({ useStores: () => current.stores }))

describe.each(ADAPTERS)('joinCurrentSpace ($name)', (adapter) => {
  const db = useAdapter(adapter)
  beforeEach(() => {
    current.stores = db.stores
  })

  it('gives a created account the role it joins with, and keeps it at the next login', async () => {
    const identity = { provider: 'github' as const, providerId: '1', login: 'ann' }
    const { id, created } = await db.instance.accounts.upsertOAuthLogin(identity)
    await expect(joinCurrentSpace({ id, created }, 'owner')).resolves.toBe('owner')

    const again = await db.instance.accounts.upsertOAuthLogin(identity)
    await expect(joinCurrentSpace({ id, created: again.created }, 'viewer')).resolves.toBe('owner')
    await expect(db.stores.members.roleOf(id)).resolves.toBe('owner')
  })
})
