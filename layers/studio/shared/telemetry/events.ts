/**
 * The events the studio sends to Umami after an action succeeds, or after the
 * server refuses a publication (docs/decisions/0020). Each event
 * names an action on an object, in the past tense; `via` names the place of
 * the interface it starts from. A data property takes one of a fixed list of
 * values, so an event carries no text of a deck or of an account.
 *
 * An event keeps its name and the meaning of its data: a change that a series
 * read before it would misread adds another event (docs/architecture.md).
 */

import { BLOCKING_CODES } from '@vignettes/core/deck'
import { PublicationStatusSchema } from '@vignettes/core/status'
import { editorInsertedSchema, EXTENSION_EVENT_NAME, LayoutAppliedSchema, panelOpenedSchema } from '@vignettes/editor/events'
import { z } from 'zod'
import { DeckGrantSchema } from '../access/roles'
import { HISTORY_ENTRY_KINDS } from '../presentations/history'

/** The name the code of an error that refused a publication is sent under. */
export function refusalEventName(code: string): string {
  return BLOCKING_CODES.includes(code) ? code : EXTENSION_EVENT_NAME
}

/** The panels of the edit page beside those of the editor. */
export const STUDIO_PANELS = ['history', 'meta'] as const
export type StudioPanel = typeof STUDIO_PANELS[number]

const NoData = z.object({}).strict()

export const STUDIO_EVENTS = {
  'deck-created': z.discriminatedUnion('source', [
    z.object({ source: z.literal('template') }).strict(),
    z.object({ source: z.literal('file') }).strict(),
    z.object({ source: z.literal('archive') }).strict(),
    z.object({ source: z.literal('duplicate'), mode: z.enum(['variant', 'edition']) }).strict(),
  ]),
  'project-created': NoData,
  'deck-published': NoData,
  // The codes of the errors that refused it, without the deck.
  'publication-refused': z.object(Object.fromEntries([...BLOCKING_CODES, EXTENSION_EVENT_NAME].map(code => [code, z.literal(true).optional()]))).strict(),
  'access-granted': z.object({
    scope: z.enum(['deck', 'project']),
    role: DeckGrantSchema,
    via: z.enum(['account', 'handle']),
  }).strict(),
  'deck-status-changed': z.object({ status: PublicationStatusSchema }).strict(),
  'snapshot-saved': z.object({ named: z.boolean(), via: z.enum(['shortcut', 'history']) }).strict(),
  'version-restored': z.object({ kind: z.enum(HISTORY_ENTRY_KINDS) }).strict(),
  'editor-inserted': editorInsertedSchema({ imageSources: ['file'], imageVia: ['drop', 'paste'] }),
  'layout-applied': LayoutAppliedSchema,
  'panel-opened': panelOpenedSchema(STUDIO_PANELS),
  'deck-exported': z.object({ format: z.enum(['pdf', 'pptx']) }).strict(),
  'comment-posted': z.object({
    kind: z.enum(['thread', 'reply']),
    target: z.enum(['slide', 'image', 'iframe']),
  }).strict(),
  'comment-resolved': z.object({
    status: z.enum(['resolved', 'open']),
  }).strict(),
} as const

export type StudioEventName = keyof typeof STUDIO_EVENTS
export type StudioEventData<Name extends StudioEventName> = z.input<typeof STUDIO_EVENTS[Name]>

/** The data an event sends. */
export type EventData = Readonly<Record<string, string | boolean>>

/** The data of an event once its schema accepts them, or `undefined`. */
export function studioEventData<Name extends StudioEventName>(name: Name, data: StudioEventData<Name>): EventData | undefined {
  const parsed = STUDIO_EVENTS[name].safeParse(data)
  return parsed.success ? parsed.data as EventData : undefined
}
