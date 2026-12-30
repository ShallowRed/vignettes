/**
 * The reasons the collab server gives when it closes a connection that the
 * client must not reconnect: a tab of another Yjs lineage than the stored
 * draft, a text past the deck limit, or a space or an account that the operator
 * suspended or that a person closed. The editor stops and keeps its text.
 */
export const CLOSE_REASONS = { lineage: 'Draft lineage', tooLong: 'Deck too long', suspended: 'Suspended', closed: 'Closed' } as const

/**
 * The reason of the close of a connection whose ticket has reached its end: the
 * editor opens another connection with a new ticket, which the session of the
 * person allows or not.
 */
export const TICKET_ENDED = 'Ticket ended'

export const STOPPING_CLOSES: readonly string[] = Object.values(CLOSE_REASONS)

/**
 * The reasons the collab server gives when it refuses to open a room for a
 * connection, which the provider reports by its `authenticationFailed` event:
 * no deck, a published version past the deck limit, or another deck than the
 * one the socket was opened for.
 */
export const REFUSAL_REASONS = { notFound: 'deck-not-found', tooLong: 'deck-too-long', notPinned: 'not-pinned' } as const
