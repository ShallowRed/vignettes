/**
 * The messages between the edit page, on the studio, and the frame of the
 * editor, on the deck origin, which draws a text that another person may have
 * written. Each side reads what it receives through the schemas of this module
 * and leaves out the rest: the edit page holds the session, and takes from the
 * frame nothing else than these messages.
 *
 * The frame says that it is ready by `postMessage`, the edit page answers with a
 * `MessagePort`, and every message goes through that port. The two pages come
 * from one build, except in a tab open across a deployment, hence the version.
 */

import { panelOpenedSchema } from '@vignettes/editor/events'
import { z } from 'zod'
import { STUDIO_EVENTS } from '../telemetry/events'

/** Changes with the meaning of a message: two pages of different versions do not talk to each other. */
export const EDITOR_FRAME_VERSION = 1

/** How often the frame says that it is alive: one that goes away does not close its port. */
export const ALIVE_EVERY_MS = 5_000

/** How long the edit page waits for the first message, then for a sign of life. */
export const SILENCE_MS = 15_000

/** How long a request waits for its answer. */
export const ANSWER_MS = 30_000

const Count = z.int().nonnegative()

/** The frame, until it receives its port. */
export const FrameReadySchema = z.strictObject({
  type: z.literal('vignettes-editor-ready'),
  version: z.int(),
  /** One per load of the frame, which says so several times. */
  load: z.string(),
})
export type FrameReady = z.infer<typeof FrameReadySchema>

/** The answer of the edit page, which carries the port; it opens a frame of its own version alone. */
export const PortOfferSchema = z.strictObject({ type: z.literal('vignettes-editor-port'), version: z.literal(EDITOR_FRAME_VERSION) })
export type PortOffer = z.infer<typeof PortOfferSchema>

/** What the editor takes from the settings of the person, who may change them in the header. */
const AppearanceSchema = z.strictObject({
  locale: z.string(),
  dark: z.boolean(),
  uiTheme: z.string(),
})
export type Appearance = z.infer<typeof AppearanceSchema>

/** The names the editor completes or marks, which the edit page reads from the server. */
const NamesSchema = z.strictObject({
  folders: z.array(z.string()),
  staleThemes: z.array(z.string()),
})
export type EditorNames = z.infer<typeof NamesSchema>

/** The text of the editor, under the number of the last replacement it comes after. */
const HeldTextSchema = z.strictObject({
  text: z.string(),
  /** The number of the last `replace` the frame received: a text that left before it is older than the one of the edit page. */
  replacement: Count,
})
export type HeldText = z.infer<typeof HeldTextSchema>

const StartSchema = z.strictObject({
  slug: z.string(),
  /** The number of the space, which the name of the room holds. */
  space: z.int().positive(),
  /** The person edits the shared draft; otherwise, the edit page saves the text. */
  shared: z.boolean(),
  writable: z.boolean(),
  ...HeldTextSchema.shape,
  appearance: AppearanceSchema,
  names: NamesSchema,
  /** The preferences of the browser, which the edit page keeps. */
  preferences: z.strictObject({
    wrap: z.boolean(),
    outline: z.boolean(),
    thumbnails: z.boolean(),
    /** The share of the source pane. */
    width: z.number(),
  }),
  /** The preview shows the fragments step by step. */
  steps: z.boolean(),
  editOnSlide: z.boolean(),
  /** The slide to open first, `h` or `h/v`. */
  slide: z.string().optional(),
  /** Who edits, for the caret the others see. */
  person: z.strictObject({ name: z.string(), login: z.string().optional() }),
})
export type EditorStart = z.infer<typeof StartSchema>

/** What the frame asks of the edit page: each one gets an answer under its number. */
const AskSchema = z.discriminatedUnion('kind', [
  /** A ticket that opens the shared draft once. */
  z.strictObject({ kind: z.literal('ticket') }),
  z.strictObject({ kind: z.literal('image'), file: z.instanceof(File) }),
  /** The bytes of an image the deck cites. */
  z.strictObject({ kind: z.literal('file'), path: z.string() }),
  z.strictObject({ kind: z.literal('pictograms') }),
])
export type FrameAsk = z.infer<typeof AskSchema>

const AnswerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ticket'), ticket: z.string() }),
  z.strictObject({ kind: z.literal('image'), src: z.string() }),
  z.strictObject({ kind: z.literal('file'), blob: z.instanceof(Blob) }),
  z.strictObject({ kind: z.literal('pictograms'), names: z.array(z.string()) }),
  z.strictObject({
    kind: z.literal('refused'),
    /** The same request may pass later, as after a cut of the network. */
    again: z.boolean(),
    /** The notice of a refused image, in the language of the interface. */
    notice: z.strictObject({ title: z.string(), description: z.string().optional() }).optional(),
  }),
])
export type StudioAnswer = z.infer<typeof AnswerSchema>

/** From the edit page to the frame. */
export const StudioMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('start'), start: StartSchema }),
  z.strictObject({ type: z.literal('appearance'), appearance: AppearanceSchema }),
  z.strictObject({ type: z.literal('names'), names: NamesSchema }),
  /** The room that the bar of the preview takes, which the edit page draws above the frame. */
  z.strictObject({ type: z.literal('bar-size'), width: z.number(), height: z.number() }),
  z.strictObject({ type: z.literal('steps'), on: z.boolean() }),
  z.strictObject({ type: z.literal('toggle-follow') }),
  /** Another text takes the place of the one of the solo editor, as a restored version does. */
  z.strictObject({ type: z.literal('replace'), text: z.string(), replacement: Count }),
  /** Asks for the text as it is now; the frame answers `taken`. */
  z.strictObject({ type: z.literal('take'), id: Count }),
  z.strictObject({ type: z.literal('answer'), id: Count, answer: AnswerSchema }),
])
export type StudioMessage = z.infer<typeof StudioMessageSchema>

const PeerSchema = z.strictObject({
  key: z.string(),
  name: z.string(),
  // It goes in a style of the header.
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  self: z.boolean(),
})

/** The bar of the preview as the frame would draw it. */
const BarSchema = z.strictObject({
  width: z.number(),
  /** The slide under the caret, which the links of the bar open. */
  slide: z.strictObject({ h: Count, v: Count }),
  follow: z.boolean(),
  /** The slide shows its fragments in several steps. */
  steps: z.boolean(),
  /** Something of the editor floats over the place of the bar. */
  covered: z.boolean(),
})
export type BarState = z.infer<typeof BarSchema>

/** The events the editor itself sends, without those of the panels of the edit page. */
const EditorEventSchema = z.discriminatedUnion('name', [
  z.strictObject({ name: z.literal('editor-inserted'), data: STUDIO_EVENTS['editor-inserted'] }),
  z.strictObject({ name: z.literal('layout-applied'), data: STUDIO_EVENTS['layout-applied'] }),
  z.strictObject({ name: z.literal('panel-opened'), data: panelOpenedSchema([]) }),
])
export type FrameEvent = z.infer<typeof EditorEventSchema>

/** From the frame to the edit page. */
export const FrameMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), held: HeldTextSchema }),
  /** The text changed since the last one sent; the next pause sends it. */
  z.strictObject({ type: z.literal('modified'), replacement: Count }),
  z.strictObject({ type: z.literal('taken'), id: Count, held: HeldTextSchema }),
  z.strictObject({
    type: z.literal('connection'),
    status: z.enum(['connecting', 'connected', 'disconnected']),
    arrived: z.boolean(),
    confirmed: z.boolean(),
  }),
  z.strictObject({ type: z.literal('peers'), peers: z.array(PeerSchema) }),
  /** Someone published the deck, as the shared draft tells every tab. */
  z.strictObject({ type: z.literal('published') }),
  /** The shared draft stopped for good, with the text of the tab. */
  z.strictObject({ type: z.literal('stopped'), cause: z.enum(['refused', 'tooLong', 'closed']), text: z.string() }),
  z.strictObject({ type: z.literal('bar'), bar: BarSchema }),
  z.strictObject({ type: z.literal('preference'), name: z.enum(['wrap', 'outline', 'thumbnails']), on: z.boolean() }),
  z.strictObject({ type: z.literal('source-width'), width: z.number() }),
  z.strictObject({ type: z.literal('event'), event: EditorEventSchema }),
  /** The person asked for a save by its shortcut. */
  z.strictObject({ type: z.literal('save') }),
  z.strictObject({ type: z.literal('ask'), id: Count, ask: AskSchema }),
  z.strictObject({ type: z.literal('alive') }),
])
export type FrameMessage = z.infer<typeof FrameMessageSchema>

/** A message of the edit page, or null for anything else. */
export function readStudioMessage(data: unknown): StudioMessage | null {
  return StudioMessageSchema.safeParse(data).data ?? null
}

/** A message of the frame, or null for anything else. */
export function readFrameMessage(data: unknown): FrameMessage | null {
  return FrameMessageSchema.safeParse(data).data ?? null
}

/** The width of the preview within the frame, whatever the frame says. */
export function previewWidth(width: number, frameWidth: number): number {
  return Math.min(Math.max(width, 0), frameWidth)
}
