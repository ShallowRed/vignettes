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

import { BLOCKING_CODES, BUILT_IN_COMPONENTS, DECK_ANNOTATIONS } from '@vignettes/core/deck'
import { PublicationStatusSchema } from '@vignettes/core/status'
import { z } from 'zod'
import { DeckGrantSchema } from '../access/roles'
import { HISTORY_ENTRY_KINDS } from '../presentations/history'

/** The keys of `SLIDE_TEMPLATES`; a test compares them. */
export const SLIDE_TEMPLATE_KEYS = ['twoColumns', 'threeColumns', 'cover', 'section', 'keyPoints', 'comparison', 'mediaText', 'quote', 'fullScreenImage', 'storybookGallery'] as const
export type SlideTemplateKey = typeof SLIDE_TEMPLATE_KEYS[number]

/** The side panels of the editor. */
export const EDITOR_PANELS = ['help', 'symbols', 'outline'] as const
export type EditorPanel = typeof EDITOR_PANELS[number]

/** A component registered at runtime, by an extension package or a tenant, and the code of a check of an extension are sent under this name. */
const EXTENSION = 'extension'

const COMPONENT_NAMES = [
  ...BUILT_IN_COMPONENTS.map(component => component.name),
  ...DECK_ANNOTATIONS.map(annotation => annotation.tag),
]

/** The name an inserted component or annotation is sent under. */
export function componentEventName(name: string): string {
  return COMPONENT_NAMES.includes(name) ? name : EXTENSION
}

/** The name the code of an error that refused a publication is sent under. */
export function refusalEventName(code: string): string {
  return BLOCKING_CODES.includes(code) ? code : EXTENSION
}

const ComponentNameSchema = z.enum([EXTENSION, ...COMPONENT_NAMES])

/** The sources and the places of an image that the host of the editor inserts itself. */
export interface ImageInsertions<Source extends string, Via extends string> {
  imageSources: readonly Source[]
  imageVia: readonly Via[]
}

/**
 * The schema of `editor-inserted`: the slides and the components the editor
 * inserts, the placeholder image of its toolbar, and the images of the host.
 */
export function editorInsertedSchema<const Source extends string, const Via extends string>(host: ImageInsertions<Source, Via>) {
  return z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('slide'),
      template: z.enum([...SLIDE_TEMPLATE_KEYS, 'empty']),
      via: z.enum(['toolbar']),
    }).strict(),
    z.object({
      kind: z.literal('component'),
      name: ComponentNameSchema,
      via: z.enum(['toolbar', 'help']),
    }).strict(),
    z.object({
      kind: z.literal('image'),
      source: z.enum([...host.imageSources, 'placeholder']),
      via: z.enum(['toolbar', ...host.imageVia]),
    }).strict(),
  ])
}

export const LayoutAppliedSchema = z.object({ via: z.enum(['placement', 'proposal']) }).strict()

/** The schema of `panel-opened`: the panels of the editor and those of its host. */
export function panelOpenedSchema<const Panel extends string>(hostPanels: readonly Panel[]) {
  return z.object({ panel: z.enum([...EDITOR_PANELS, ...hostPanels]) }).strict()
}

/** The data of each event of the editor, the ones it sends itself. */
export interface EditorEvents {
  'editor-inserted': z.input<ReturnType<typeof editorInsertedSchema<never, never>>>
  'layout-applied': z.input<typeof LayoutAppliedSchema>
  'panel-opened': z.input<ReturnType<typeof panelOpenedSchema<never>>>
}
export type EditorEventName = keyof EditorEvents

/** What the host of the editor does with an event of the editor. */
export type EditorTrack = <Name extends EditorEventName>(name: Name, data: EditorEvents[Name]) => void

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
  'publication-refused': z.object(Object.fromEntries([...BLOCKING_CODES, EXTENSION].map(code => [code, z.literal(true).optional()]))).strict(),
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
