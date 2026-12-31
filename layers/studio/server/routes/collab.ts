import type { Actor } from '../utils/actor'
import type { EditPass } from '../utils/edit-ticket'
import { CLOSE_REASONS, TICKET_ENDED } from '#shared/collab/close-reasons'
import { authorOf } from '#shared/presentations'
import { isDeckSlug } from '@vignettes/core/deck'
import { canActorEditDeck } from '../utils/access'
import { actorOfPass, getActorFromRequest } from '../utils/actor'
import { MAX_ACCOUNT_PEERS, MAX_MESSAGE_BYTES, MAX_PEER_BYTES, MAX_PEER_MESSAGES, PEER_WINDOW_MS, useCollabServer, useDraftStore } from '../utils/collab'
import { databaseReady, useInstanceStores } from '../utils/db'
import { sideOfOrigin, upgradeOrigin } from '../utils/deck-origin'
import { redeemEditTicket } from '../utils/edit-ticket'
import { crossOriginRefusal } from '../utils/same-origin'
import { useDeckMeta } from '../utils/sources'
import { spaceOfUpgrade, withSpace } from '../utils/space'

type CollabConnection = ReturnType<ReturnType<typeof useCollabServer>['handleConnection']>

/** The connection of a peer to Hocuspocus, and the space of its deck. */
interface OpenedPeer {
  space: number
  connection: CollabConnection
}

/**
 * What the route keeps of each peer. The first messages of a client arrive
 * while `open` still resolves the space and the actor: they run one after the
 * other on `queue`, and so does `check`, which reads the edit right again every
 * `AUTHORIZATION_CHECK_MS` and closes the socket of a peer that lost it.
 * `window` counts the messages of the current `PEER_WINDOW_MS` and their bytes.
 */
interface PeerState {
  deck: string
  account: number | undefined
  opened: Promise<OpenedPeer | null>
  queue: Promise<void>
  check: ReturnType<typeof setInterval>
  refused: boolean
  window: { start: number, messages: number, bytes: number }
}

const peers = new Map<string, PeerState>()
const AUTHORIZATION_CHECK_MS = 30_000

/** The upgrade request and its peer share `context`, where the upgrade leaves what its ticket opens and the account it let in. */
interface Socket {
  request: Parameters<typeof getActorFromRequest>[0]
  context: { editPass?: EditPass, account?: number }
}

/** Who edits through a socket: the account of its ticket, or without one the account of the session. */
function editorOf({ request, context: { editPass } }: Socket): Promise<Actor> {
  return editPass ? actorOfPass(editPass.identity) : getActorFromRequest(request)
}

// The socket handlers run outside the request of the upgrade: each one that
// reads the database runs in the space of the peer.
/** Why a peer loses its connection, as the reason of the close; null while it may edit the deck. Throws while the database does not answer. */
async function refusalOf(peer: Peer, deck: string, space: number): Promise<string | null> {
  const { editPass }: Socket['context'] = peer.context
  if (editPass && Date.now() >= editPass.endsAt)
    return TICKET_ENDED
  const { suspension, closing } = await useInstanceStores().spaces.state(space)
  if (suspension !== null)
    return CLOSE_REASONS.suspended
  if (closing !== null)
    return CLOSE_REASONS.closed
  return await withSpace(space, async () => {
    const actor = await editorOf(peer)
    if (actor.unread)
      throw new Error('the database did not give the account')
    if (actor.suspension !== undefined)
      return CLOSE_REASONS.suspended
    if (actor.closing)
      return CLOSE_REASONS.closed
    return await canActorEditDeck(actor, deck) ? null : 'Forbidden'
  })
}

/** Closes the socket of a peer that lost its right, once the messages it sent before are handled. A failed read keeps the socket until the next one. */
function checkPeer(peer: Peer, state: PeerState): void {
  state.queue = state.queue.then(async () => {
    const opened = await state.opened
    const refusal = opened && await refusalOf(peer, state.deck, opened.space)
    if (!refusal)
      return
    state.refused = true
    peer.close(4403, refusal)
  }).catch((error) => {
    console.warn(`[collab] could not check the right on "${state.deck}": ${(error as Error).message}`)
  })
}

/** The peer this server's websocket handler hands to `open`, whatever crossws version h3 resolves. */
type Peer = Parameters<NonNullable<Parameters<typeof defineWebSocketHandler>[0]['open']>>[0]

/** Adapt a crossws peer to Hocuspocus' minimal WebSocketLike contract. */
function toWebSocketLike(peer: Peer) {
  return {
    send: (data: string | ArrayBufferLike | Blob | ArrayBufferView) => peer.send(data),
    close: (code?: number, reason?: string) => peer.close(code, reason),
    get readyState() {
      return peer.websocket?.readyState ?? 1
    },
  }
}

/**
 * `/collab?deck=<slug>&space=<name>&ticket=<ticket>`: the real-time editing of
 * a deck, for whoever may edit it. The address carries the deck and its space,
 * since the upgrade is decided before the Hocuspocus handshake names the
 * document. A ticket decides alone who edits, whatever the cookies; without
 * one, the session of the studio does.
 * `collab.ts` of `server/utils` then holds every hook to that deck.
 */
export default defineWebSocketHandler({
  async upgrade(request) {
    // A page of another origin would open the socket with its visitor's cookie.
    // The deck origin holds no session to edit with: its pages need a ticket.
    const origin = upgradeOrigin(request)
    const params = new URL(request.url).searchParams
    const ticket = params.get('ticket')
    if (crossOriginRefusal(request.headers, origin) || (ticket === null && sideOfOrigin(origin) === 'decks'))
      throw new Response('Forbidden', { status: 403 })

    // An upgrade skips the request hook that holds requests during the
    // migrations, and the middleware that sets the space of a request.
    await databaseReady()
    const deck = params.get('deck') ?? ''
    if (!isDeckSlug(deck))
      throw new Response('A ?deck=<slug> parameter is required', { status: 400 })

    await withSpace(await spaceOfUpgrade(request), async () => {
      const context: Socket['context'] = request.context
      if (ticket !== null) {
        const editPass = await redeemEditTicket(ticket, deck)
        if (!editPass)
          throw new Response('Unauthorized', { status: 401 })
        context.editPass = editPass
      }
      const actor = await editorOf({ request, context })
      // One answer for every refusal, a deck that does not exist included, so the
      // upgrade tells nothing about a slug. The editor page has already shown the
      // reason, through the HTTP edit guard, before it opens this socket.
      if (!await canActorEditDeck(actor, deck))
        throw new Response('Unauthorized', { status: 401 })

      // A trashed deck refuses the session until it is restored, as the HTTP edit guard does.
      if (await useDeckMeta().isTrashed(deck))
        throw new Response('Not found', { status: 404 })

      // A session that cannot persist would silently lose every edit.
      if (!useDraftStore().isWritable())
        throw new Response('Draft storage is unavailable on this deployment', { status: 503 })
      context.account = actor.id
    })
  },

  open(peer) {
    const { account }: Socket['context'] = peer.context
    // Counted here, where nothing runs between the count and `peers.set`: the upgrades of one account overlap.
    if (account !== undefined && [...peers.values()].filter(state => state.account === account).length >= MAX_ACCOUNT_PEERS) {
      peer.close(1013, 'Too many connections')
      return
    }
    // The deck the upgrade authorized, its space and who edits become the
    // connection context that every Hocuspocus hook sees (`CollabContext`).
    const deck = new URL(peer.request.url).searchParams.get('deck') ?? ''
    const opened = spaceOfUpgrade(peer.request).then(space => withSpace(space, async () => {
      const actor = await editorOf(peer)
      // Hocuspocus reads the url and the headers of the request it is handed, and
      // the upgrade request carries both under a narrower type.
      const request = peer.request as unknown as Request
      return { space, connection: useCollabServer().handleConnection(toWebSocketLike(peer), request, { deck, space, user: authorOf(actor) }) }
    })).catch((error) => {
      console.warn(`[collab] could not open "${deck}": ${(error as Error).message}`)
      peer.close(1011, 'Unavailable')
      return null
    })
    const state: PeerState = { deck, account, opened, queue: Promise.resolve(), check: setInterval(() => checkPeer(peer, state), AUTHORIZATION_CHECK_MS), refused: false, window: { start: Date.now(), messages: 0, bytes: 0 } }
    peers.set(peer.id, state)
  },

  message(peer, message) {
    const state = peers.get(peer.id)
    if (!state)
      return
    const data = message.uint8Array()
    if (data.byteLength > MAX_MESSAGE_BYTES) {
      peer.close(1009, 'Message too big')
      return
    }
    const now = Date.now()
    if (now - state.window.start >= PEER_WINDOW_MS)
      state.window = { start: now, messages: 0, bytes: 0 }
    state.window.messages++
    state.window.bytes += data.byteLength
    if (state.window.messages > MAX_PEER_MESSAGES || state.window.bytes > MAX_PEER_BYTES) {
      peer.close(1008, 'Too many messages')
      return
    }
    state.queue = state.queue.then(async () => {
      const opened = await state.opened
      if (opened && !state.refused)
        opened.connection.handleMessage(data)
    }).catch((error) => {
      console.warn(`[collab] message refused on "${state.deck}": ${(error as Error).message}`)
    })
  },

  close(peer) {
    const state = peers.get(peer.id)
    peers.delete(peer.id)
    if (!state)
      return
    clearInterval(state.check)
    state.queue = state.queue.then(async () => (await state.opened)?.connection.handleClose())
  },
})
