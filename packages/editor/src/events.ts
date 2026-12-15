/**
 * The events of the editor: the gestures it reports to its host through the
 * `track` prop of `DeckEditor`, and their schemas, which each host reads to
 * send them to Umami. A data property takes one of a fixed list of values, so
 * an event carries no text of a deck.
 *
 * The shared code of the studio reads this module without Vue or Nuxt.
 */

import { BUILT_IN_COMPONENTS, DECK_ANNOTATIONS } from '@vignettes/core/deck'
import { z } from 'zod'

/** The keys of `SLIDE_TEMPLATES`; a test compares them. */
export const SLIDE_TEMPLATE_KEYS = ['twoColumns', 'threeColumns', 'cover', 'section', 'keyPoints', 'comparison', 'mediaText', 'quote', 'fullScreenImage', 'storybookGallery'] as const
export type SlideTemplateKey = typeof SLIDE_TEMPLATE_KEYS[number]

/** The side panels of the editor. */
export const EDITOR_PANELS = ['help', 'symbols', 'outline'] as const
export type EditorPanel = typeof EDITOR_PANELS[number]

/** A component registered at runtime, by an extension package or a tenant, and the code of a check of an extension are sent under this name. */
export const EXTENSION_EVENT_NAME = 'extension'

const COMPONENT_NAMES = [
  ...BUILT_IN_COMPONENTS.map(component => component.name),
  ...DECK_ANNOTATIONS.map(annotation => annotation.tag),
]

/** The name an inserted component or annotation is sent under. */
export function componentEventName(name: string): string {
  return COMPONENT_NAMES.includes(name) ? name : EXTENSION_EVENT_NAME
}

const ComponentNameSchema = z.enum([EXTENSION_EVENT_NAME, ...COMPONENT_NAMES])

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
export type EditorTrack = (...event: { [Name in EditorEventName]: [name: Name, data: EditorEvents[Name]] }[EditorEventName]) => void
