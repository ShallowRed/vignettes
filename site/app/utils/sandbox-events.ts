/**
 * The events the sandbox sends to Umami after an action succeeds: those of the
 * editor, and the gestures of its own pages. Each property of the data takes one
 * of a fixed list of values, so an event carries no text of a deck, no title and
 * no name of a file, an image or a theme. The privacy page of the site
 * (`content/<locale>/docs/privacy.md`) names each one.
 *
 * An event keeps its name and the meaning of its data: a change that a series
 * read before it would misread adds another event (docs/architecture.md).
 */

import { editorInsertedSchema, LayoutAppliedSchema, panelOpenedSchema } from '@vignettes/editor/events'
import { z } from 'zod'

const FileFormat = z.object({ format: z.enum(['md', 'zip']) }).strict()

export const SANDBOX_EVENTS = {
  'editor-inserted': editorInsertedSchema({ imageSources: ['file'], imageVia: ['drop', 'paste'] }),
  'layout-applied': LayoutAppliedSchema,
  'panel-opened': panelOpenedSchema([]),
  'sandbox-downloaded': FileFormat,
  'sandbox-opened': FileFormat,
  // The PowerPoint file is written, or the print view opens.
  'sandbox-exported': z.object({ format: z.enum(['pdf', 'pptx']) }).strict(),
  'contact-opened': z.object({}).strict(),
} as const

/** An event of the sandbox with its data, as the arguments of `track`. */
export type SandboxEvent = { [Name in keyof typeof SANDBOX_EVENTS]: [name: Name, data: z.input<typeof SANDBOX_EVENTS[Name]>] }[keyof typeof SANDBOX_EVENTS]

/** The data of an event once its schema accepts them, or `undefined`. */
export function sandboxEventData(...[name, data]: SandboxEvent): Readonly<Record<string, string>> | undefined {
  const parsed = SANDBOX_EVENTS[name].safeParse(data)
  return parsed.success ? parsed.data : undefined
}
