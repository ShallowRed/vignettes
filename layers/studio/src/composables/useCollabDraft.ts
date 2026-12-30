import type { Extension } from '@codemirror/state'
import type { Ref } from 'vue'
import type { Peer } from '../utils/editor-peers'
import { REFUSAL_REASONS, STOPPING_CLOSES } from '#shared/collab/close-reasons'
import { roomName } from '#shared/collab/room'
import { keymap } from '@codemirror/view'
import { collabUndoKeys, collabWriteGate } from '../utils/collab-write-gate'
import { awarenessPeers, peerColor } from '../utils/editor-peers'
import { useSpaceAddress } from './useSpaceAddress'
import { AskRefusal } from './useStudioPort'

// While the connection is down, a ticket is taken again before the one at hand
// ends, a minute after it was given, and soon after a request that failed.
const TICKET_EVERY_MS = 45_000
const TICKET_RETRY_MS = 5_000

interface CollabDraftOptions {
  slug: string
  /** The number of the space, which the name of the room holds. */
  space: number
  raw: Ref<string>
  /** The draft is shared; the solo editor opens no connection. */
  enabled: boolean
  /** Who edits, for the caret the others see. */
  person: { name: string, login?: string }
  /** Gives a ticket that opens the connection once; throws an `AskRefusal`. */
  ticket: () => Promise<string>
}

/**
 * The shared draft of a deck (Yjs + Hocuspocus), started on mount when `enabled`.
 * The collab stack is imported on the client only, so the solo editor never
 * loads it. The Y.Text is the live document: it is mirrored into `raw` for the
 * preview, and y-codemirror.next drives the editor and the remote carets
 * through `extensions`.
 */
export function useCollabDraft({ slug, space, raw, enabled, person, ticket }: CollabDraftOptions) {
  const { t } = useI18n()
  const { collabAddress } = useSpaceAddress()

  const status = ref<'connecting' | 'connected' | 'disconnected'>('connecting')
  // Why the shared draft stopped for good: the server refused the room, or
  // refused it for a published version past the deck limit, or it closed the
  // connection of this tab, whose document holds another lineage than the stored
  // draft, or whose room passed the deck limit, or whose space or account was
  // suspended. The page offers to reload, or to
  // switch to solo for a deck past the limit.
  const ended = ref<'refused' | 'tooLong' | 'closed' | null>(null)
  // The text of this tab when the draft stopped, for whoever wants to copy it.
  const localText = ref('')
  const docSynced = ref(false)
  const synced = ref(true)
  // The other connected people, one entry per account.
  const peers = ref<Peer[]>([])
  const extensions = shallowRef<Extension[]>([])
  let onPublished = () => {}
  let cleanup: (() => void) | null = null
  let left = false
  let isolateUndo = () => {}
  let undo = () => {}
  // The changes of this tab: each one the shared undo history keeps, an undo
  // included, which adds to the redo stack.
  const localChanges = ref(0)

  /** The first ticket, asked again while the network fails; null once the studio refuses it, or the editor has closed. */
  async function firstTicket(): Promise<string | null> {
    try {
      return await ticket()
    }
    catch (error) {
      if (left || (error instanceof AskRefusal && !error.refusal.again))
        return null
    }
    await new Promise(resolve => setTimeout(resolve, TICKET_RETRY_MS))
    return left ? null : await firstTicket()
  }

  async function start() {
    const [first, { Doc, UndoManager }, { HocuspocusProvider }, { yCollab, yUndoManagerKeymap, yRemoteSelectionsTheme }, { DECK_TEXT_FIELD }] = await Promise.all([
      firstTicket(),
      import('yjs'),
      import('@hocuspocus/provider'),
      import('y-codemirror.next'),
      import('#shared/collab/ydoc'),
    ])
    if (left)
      return
    if (first === null) {
      ended.value = 'refused'
      status.value = 'disconnected'
      return
    }

    const ydoc = new Doc()
    const ytext = ydoc.getText(DECK_TEXT_FIELD)
    // The deck and its ticket ride the query, so that the upgrade can authorize
    // the connection before Hocuspocus reveals the document name.
    const wsProtocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const socketUrl = (pass: string) => `${wsProtocol}://${window.location.host}${collabAddress(slug)}&${new URLSearchParams({ ticket: pass })}`
    const provider = new HocuspocusProvider({ url: socketUrl(first), name: roomName(space, slug), document: ydoc })
    // The next request of a ticket, while the connection is down.
    let renewal: ReturnType<typeof setTimeout> | undefined
    // Retrying would meet the same answer: the provider stops, and the editor
    // keeps the text it has.
    const stop = (reason: 'refused' | 'tooLong' | 'closed') => {
      localText.value = ytext.toString()
      ended.value = reason
      status.value = 'disconnected'
      clearTimeout(renewal)
      provider.destroy()
    }

    // A ticket opens the connection once: each attempt after a cut takes the last
    // one received, which the provider reads in its address.
    let renewing = false
    async function renewTicket() {
      clearTimeout(renewal)
      if (renewing || ended.value || left)
        return
      renewing = true
      let next = TICKET_EVERY_MS
      try {
        provider.configuration.websocketProvider.setConfiguration({ url: socketUrl(await ticket()) })
      }
      catch (error) {
        if (error instanceof AskRefusal && !error.refusal.again && !left)
          stop('refused')
        next = TICKET_RETRY_MS
      }
      renewing = false
      if (status.value !== 'connected' && !ended.value && !left)
        renewal = setTimeout(renewTicket, next)
    }

    provider.on('status', (e: { status: string }) => {
      if (ended.value)
        return
      status.value = e.status === 'connected' ? 'connected' : 'connecting'
      if (status.value === 'connected')
        clearTimeout(renewal)
    })
    // The server refuses to load the room (no deck, a deck too long, another deck
    // than the one this socket was opened for, or storage unavailable).
    provider.on('authenticationFailed', ({ reason }: { reason: string }) => stop(reason === REFUSAL_REASONS.tooLong ? 'tooLong' : 'refused'))
    provider.on('close', ({ event }: { event: { reason?: string } }) => {
      if (event.reason && STOPPING_CLOSES.includes(event.reason))
        stop('closed')
      else
        renewTicket()
    })
    provider.on('disconnect', () => {
      status.value = 'disconnected'
    })
    provider.on('synced', () => {
      docSynced.value = true
    })
    // Edits the server has to acknowledge: the header shows them as pending.
    provider.on('unsyncedChanges', (e: { number: number }) => {
      synced.value = e.number === 0
    })
    // The publish endpoint broadcasts to the room, and every client re-reads its
    // publication state.
    provider.on('stateless', ({ payload }: { payload: string }) => {
      try {
        if (JSON.parse(payload)?.type === 'published')
          onPublished()
      }
      catch {}
    })

    const syncRaw = () => {
      raw.value = ytext.toString()
    }
    ytext.observe(syncRaw)

    const { login } = person
    provider.awareness?.setLocalStateField('user', {
      name: person.name || login || t('editor.page.anonymousPeer'),
      color: peerColor(login),
      login,
    })
    provider.awareness?.on('change', () => {
      const states = provider.awareness?.getStates()
      peers.value = states && provider.awareness ? awarenessPeers(states, provider.awareness.clientID, login) : []
    })

    // yCollab wires sync + local awareness; yRemoteSelectionsTheme is
    // y-codemirror.next's own styling for remote carets/selections. The undo
    // history is created here so that a change made outside the keyboard can
    // close its group.
    const undoManager = new UndoManager(ytext)
    isolateUndo = () => undoManager.stopCapturing()
    undo = () => undoManager.undo()
    undoManager.on('stack-item-added', () => {
      localChanges.value++
    })
    extensions.value = [
      collabWriteGate(ydoc, () => docSynced.value && !ended.value),
      yCollab(ytext, provider.awareness, { undoManager }),
      yRemoteSelectionsTheme,
      keymap.of(collabUndoKeys(yUndoManagerKeymap)),
    ]

    cleanup = () => {
      clearTimeout(renewal)
      ytext.unobserve(syncRaw)
      provider.destroy()
      ydoc.destroy()
    }
  }

  onMounted(() => {
    if (enabled)
      start()
  })
  onBeforeUnmount(() => {
    left = true
    cleanup?.()
  })

  return {
    status,
    ended,
    localText,
    docSynced,
    /** The server holds every change of this tab. */
    synced: readonly(synced),
    peers,
    extensions,
    /** Called when someone, maybe this tab, published the deck. */
    onPublished: (callback: () => void) => {
      onPublished = callback
    },
    /** Ends the group of the shared undo history, so that the next change is undone on its own. */
    isolateUndo: () => isolateUndo(),
    /** Undoes the last change of this tab in the shared draft. */
    undo: () => undo(),
    /** The changes this tab made to the shared draft. */
    localChanges: readonly(localChanges),
  }
}
