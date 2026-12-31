import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STOPPING_CLOSES } from '../../layers/studio/shared/collab/close-reasons'
import { stubH3Globals } from './helpers/server-db'

// The actor of a socket comes from the database, and the client speaks first:
// its messages wait for the connection.
stubH3Globals()

let resolveActor: ((actor: { login: string }) => void) | undefined
let suspension = async (): Promise<string | null> => null
let closing: Date | null = null
let nextActor: () => Promise<unknown> = () => new Promise((resolve) => {
  resolveActor = resolve
})
let mayEdit = true
const handled: string[] = []
// The accounts read from the ticket of a socket, the session left aside.
const ticketed: string[] = []
// The space each reading of the edit right ran in.
const checkedIn: number[] = []

vi.spyOn(console, 'warn').mockImplementation(() => {})
vi.mock('../../layers/studio/server/utils/db', async importOriginal => ({
  ...await importOriginal<typeof import('../../layers/studio/server/utils/db')>(),
  useInstanceStores: () => ({ spaces: { state: async () => ({ suspension: await suspension(), closing }) } }),
}))
vi.mock('../../layers/studio/server/utils/actor', () => ({
  getActorFromRequest: () => nextActor(),
  actorOfPass: (identity: { login: string }) => {
    ticketed.push(identity.login)
    return nextActor()
  },
}))
vi.mock('../../layers/studio/server/utils/access', () => ({
  canActorEditDeck: async () => {
    const { currentSpace } = await import('../../layers/studio/server/utils/space')
    checkedIn.push(currentSpace())
    return mayEdit
  },
}))
vi.mock('../../layers/studio/server/utils/space', async importOriginal => ({
  ...await importOriginal<typeof import('../../layers/studio/server/utils/space')>(),
  spaceOfUpgrade: async () => 7,
}))
vi.mock('../../layers/studio/server/utils/collab', () => ({
  MAX_ACCOUNT_PEERS: 2,
  MAX_MESSAGE_BYTES: 1024,
  MAX_PEER_MESSAGES: 3,
  MAX_PEER_BYTES: 2048,
  PEER_WINDOW_MS: 10_000,
  useCollabServer: () => ({
    handleConnection: (_socket: unknown, _request: unknown, context: { user: { login: string } }) => ({
      handleMessage: (data: Uint8Array) => handled.push(`${context.user.login}:${new TextDecoder().decode(data)}`),
      handleClose: () => handled.push('closed'),
    }),
  }),
  useDraftStore: () => ({}),
}))

const { default: collab } = await import('../../layers/studio/server/routes/collab')
const message = (text: string) => ({ uint8Array: () => new TextEncoder().encode(text) })

describe('the collab socket', () => {
  it('hands the messages sent before the actor resolves to the connection, in order', async () => {
    const peer = { id: 'p1', request: { url: 'https://x/collab?deck=deck' }, context: {}, send: () => {}, close: () => {} }
    collab.open!(peer as any)
    collab.message!(peer as any, message('sync') as any)
    collab.message!(peer as any, message('awareness') as any)
    collab.close!(peer as any, {} as any)
    // The route reads the actor once it knows the space of the socket.
    await vi.waitFor(() => expect(resolveActor).toBeDefined())
    resolveActor!({ id: 1, login: 'ana' })
    await vi.waitFor(() => expect(handled).toEqual(['ana:sync', 'ana:awareness', 'closed']))
  })

  describe('every 30 seconds', () => {
    const closed: [number, string][] = []
    const opened = (id: string, context = {}) => {
      const peer = { id, request: { url: 'https://x/collab?deck=deck' }, context, send: () => {}, close: (code: number, reason: string) => closed.push([code, reason]) }
      collab.open!(peer as any)
      return peer as any
    }
    beforeEach(() => {
      vi.useFakeTimers()
      handled.length = closed.length = checkedIn.length = 0
      mayEdit = true
      suspension = async () => null
      nextActor = async () => ({ id: 1, login: 'ana' })
    })
    afterEach(() => vi.useRealTimers())

    it('reads the edit right again in the space of the socket, and closes a socket that lost it, whose later messages are dropped', async () => {
      const peer = opened('p2')
      collab.message!(peer, message('before') as any)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(closed).toEqual([])
      mayEdit = false
      await vi.advanceTimersByTimeAsync(30_000)
      expect(closed).toEqual([[4403, 'Forbidden']])
      expect(checkedIn).toEqual([7, 7])
      collab.message!(peer, message('after') as any)
      collab.close!(peer, {} as any)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(handled).toEqual(['ana:before', 'closed'])
      expect(checkedIn).toHaveLength(2)
    })

    it('stops the tab of a suspended space and of a suspended account', async () => {
      const inSpace = opened('p5')
      suspension = async () => 'Hameçonnage'
      await vi.advanceTimersByTimeAsync(30_000)
      collab.close!(inSpace, {} as any)
      suspension = async () => null
      const ofAccount = opened('p6')
      await vi.advanceTimersByTimeAsync(0)
      nextActor = async () => ({ suspension: 'Hameçonnage' })
      await vi.advanceTimersByTimeAsync(30_000)
      collab.close!(ofAccount, {} as any)
      expect(closed).toEqual([[4403, 'Suspended'], [4403, 'Suspended']])
      expect(STOPPING_CLOSES).toContain('Suspended')
    })

    it('stops the tab of a closed space and of a closed account', async () => {
      const inSpace = opened('p8')
      closing = new Date()
      await vi.advanceTimersByTimeAsync(30_000)
      collab.close!(inSpace, {} as any)
      closing = null
      const ofAccount = opened('p9')
      await vi.advanceTimersByTimeAsync(0)
      nextActor = async () => ({ closing: { id: 1, login: 'ana', since: new Date() } })
      await vi.advanceTimersByTimeAsync(30_000)
      collab.close!(ofAccount, {} as any)
      expect(closed).toEqual([[4403, 'Closed'], [4403, 'Closed']])
      expect(STOPPING_CLOSES).toContain('Closed')
    })

    it('reads the account of its ticket, and ends the connection with the ticket, on which the tab opens another one', async () => {
      const peer = opened('p10', { editPass: { identity: { id: 1, login: 'ana', sessionVersion: 0 }, endsAt: Date.now() + 45_000 } })
      await vi.advanceTimersByTimeAsync(30_000)
      expect(ticketed).toEqual(['ana', 'ana'])
      expect(closed).toEqual([])
      await vi.advanceTimersByTimeAsync(30_000)
      collab.close!(peer, {} as any)
      expect(closed).toEqual([[4403, 'Ticket ended']])
      expect(STOPPING_CLOSES).not.toContain('Ticket ended')
    })

    it.each([
      ['the space', () => { suspension = () => Promise.reject(new Error('no database')) }],
      ['the account', () => { nextActor = async () => ({ role: 'anonymous', unread: true }) }],
    ])('keeps the socket while the database does not give %s', async (_, fail) => {
      const peer = opened('p7')
      await vi.advanceTimersByTimeAsync(0)
      mayEdit = false
      fail()
      await vi.advanceTimersByTimeAsync(30_000)
      collab.message!(peer, message('kept') as any)
      await vi.advanceTimersByTimeAsync(0)
      collab.close!(peer, {} as any)
      expect(closed).toEqual([])
      expect(handled).toEqual(['ana:kept'])
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('could not check the right'))
    })
  })

  it('closes the socket that passes the number an account keeps open, until another one closes', () => {
    nextActor = async () => ({ id: 1, login: 'ana' })
    const closed: string[] = []
    const opened = (id: string, account: number) => {
      const peer = { id, request: { url: 'https://x/collab?deck=deck' }, context: { account }, send: () => {}, close: (code: number) => closed.push(`${id}:${code}`) } as any
      collab.open!(peer)
      return peer
    }
    const first = opened('a1', 1)
    const second = opened('a2', 1)
    const refused = opened('a3', 1)
    const other = opened('b1', 2)
    expect(closed).toEqual(['a3:1013'])
    collab.close!(refused, {} as any)
    collab.close!(first, {} as any)
    const again = opened('a4', 1)
    expect(closed).toEqual(['a3:1013'])
    for (const peer of [second, other, again])
      collab.close!(peer, {} as any)
  })

  it('closes a socket that sends more messages or bytes than a window allows, and counts again in the next window', async () => {
    handled.length = 0
    mayEdit = true
    nextActor = async () => ({ id: 1, login: 'ana' })
    const closed: number[] = []
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(100_000)
    const peer = { id: 'p3', request: { url: 'https://x/collab?deck=deck' }, context: {}, send: () => {}, close: (code: number) => closed.push(code) }
    collab.open!(peer as any)
    for (const text of ['a', 'b', 'c'])
      collab.message!(peer as any, message(text) as any)
    now.mockReturnValue(110_000)
    collab.message!(peer as any, message('next window') as any)
    await vi.waitFor(() => expect(handled).toEqual(['ana:a', 'ana:b', 'ana:c', 'ana:next window']))
    expect(closed).toEqual([])
    for (const text of ['d', 'e', 'f'])
      collab.message!(peer as any, message(text) as any)
    expect(closed).toEqual([1008])
    await vi.waitFor(() => expect(handled).toEqual(['ana:a', 'ana:b', 'ana:c', 'ana:next window', 'ana:d', 'ana:e']))

    const heavy = { ...peer, id: 'p4', close: (code: number) => closed.push(code) }
    collab.open!(heavy as any)
    collab.message!(heavy as any, message('x'.repeat(1000)) as any)
    collab.message!(heavy as any, message('x'.repeat(1000)) as any)
    collab.message!(heavy as any, message('x'.repeat(1000)) as any)
    expect(closed).toEqual([1008, 1008])
    now.mockRestore()
  })
})
