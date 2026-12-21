import { FIRST_SPACE } from '../spaces'

/**
 * The name of the collaborative room of a deck, the same for the browser and the
 * server: the slug of the deck in the first space, `<space>/<slug>` elsewhere. A
 * slug holds no `/`, so two decks never share a room.
 */
export function roomName(space: number, deck: string): string {
  return space === FIRST_SPACE ? deck : `${space}/${deck}`
}
