import type { PassIdentity } from './deck-pass'
import { passLifetimeMs } from './deck-pass'
import { opened, sealed, spend } from './seal'
import { currentSpace } from './space'

/**
 * The frame of the editor, on the deck origin, joins the shared draft of one
 * deck without the session of the studio: the edit page asks for a ticket, and
 * the frame opens one socket with it (`routes/collab.ts`). The address of the
 * socket carries the ticket, since a browser sends no header of the page with
 * an upgrade.
 */
interface EditTicket extends PassIdentity {
  kind: 'edit-ticket'
  space: number
  slug: string
  nonce: string
  /** When the session that asked for the ticket ends, in milliseconds. */
  endsAt: number
}

/** Who edits through a socket opened by a ticket, and until when, in milliseconds. */
export interface EditPass {
  identity: PassIdentity
  endsAt: number
}

/** Long enough for the edit page to hand it over and the frame to connect. */
const TICKET_TTL_MS = 60 * 1000

/** A ticket for the draft of one deck of the current space, from a session that ends at `endsAt`. */
export function mintEditTicket({ id, login, sessionVersion }: PassIdentity, slug: string, endsAt: number): Promise<string> {
  return sealed<EditTicket>({ kind: 'edit-ticket', space: currentSpace(), id, login, sessionVersion, slug, nonce: crypto.randomUUID(), endsAt }, TICKET_TTL_MS)
}

/**
 * What a ticket opens, once per ticket: `null` for one that is spent, expired,
 * forged, for another deck or another space, or of a session that has ended.
 */
export async function redeemEditTicket(raw: string, slug: string): Promise<EditPass | null> {
  const ticket = await opened<EditTicket>(raw, 'edit-ticket')
  if (!ticket || ticket.slug !== slug || ticket.space !== currentSpace() || !spend(ticket.nonce, TICKET_TTL_MS))
    return null
  const lifetime = passLifetimeMs(ticket.endsAt)
  const { id, login, sessionVersion } = ticket
  return lifetime > 0 ? { identity: { id, login, sessionVersion }, endsAt: Date.now() + lifetime } : null
}
