import { isDeckUrl, isUploadedFile, parseMediaReference } from '@vignettes/core/deck'
import { isMediaName } from '@vignettes/core/media'
import { z } from 'zod'

export const MAX_COMMENT_BODY_LENGTH = 4000
export const MAX_THREADS_PER_DECK = 500
export const MAX_MESSAGES_PER_THREAD = 100
export const MAX_PG_INT = 2_147_483_647
export const MAX_ANCHOR_LABEL_LENGTH = 256
export const MAX_SLIDE_SLUG_LENGTH = 2048
export const MAX_FRAME_SRC_LENGTH = 2048
export const MAX_SLIDE_INDEX = 10_000
export const MAX_FRAME_INDEX = 1000

const PLACEHOLDER_ORIGIN = 'https://vignettes.invalid'

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1F || code === 0x7F)
      return true
  }
  return false
}

function isSafeSitePath(value: string): boolean {
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return false
  const pathOnly = value.split(/[?#]/, 1)[0] ?? ''
  if (pathOnly.split('/').includes('..'))
    return false
  try {
    const decoded = decodeURIComponent(pathOnly)
    if (hasControlChar(decoded) || decoded.includes('\\') || decoded.split('/').includes('..'))
      return false
  }
  catch {
    return false
  }
  return true
}

/**
 * Whether a canonical `StoryFrame` source may be stored on a comment thread:
 * a registered media reference (or `story:<id>`), or any address the deck
 * takes for a frame (`isDeckUrl`), up to `MAX_FRAME_SRC_LENGTH` and without control characters.
 */
export function isAllowedFrameSrc(value: string): boolean {
  if (!value || value.length > MAX_FRAME_SRC_LENGTH || hasControlChar(value))
    return false
  const ref = parseMediaReference(value)
  if (ref)
    return ref.scheme === 'story' || ref.registered
  return isDeckUrl(value, 'page')
}

/**
 * Whether a stored `frameSrc` opens from a link of the panel: an uploaded
 * `/media/<mediaName>` path, a safe root-relative path, or an `http:`/`https:` URL.
 */
export function isClickableFrameSrc(value: string | null | undefined): value is string {
  if (!value || !isAllowedFrameSrc(value) || parseMediaReference(value))
    return false
  if (!value.startsWith('/'))
    return /^https?:\/\//i.test(value)
  if (!isSafeSitePath(value))
    return false
  const path = value.split(/[?#]/, 1)[0]!
  return !isUploadedFile(value, PLACEHOLDER_ORIGIN) || (path.startsWith('/media/') && isMediaName(path.slice('/media/'.length)))
}

/**
 * A title or a label, which names the place of a comment to a reader: on one
 * line, and cut, since a deck sets no length to its titles and image descriptions.
 */
const optionalAnchorLabel = z.string()
  .transform(value => [...value.replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, MAX_ANCHOR_LABEL_LENGTH).join('') || null)
  .nullable()
  .optional()

/** The slug that finds the slide again, whole: `useSlideIds` derives it from a title of any length. */
const optionalSlideSlug = z.string()
  .trim()
  .max(MAX_SLIDE_SLUG_LENGTH)
  .regex(/^[\w-]*$/)
  .transform(value => value || null)
  .nullable()
  .optional()

/** PostgreSQL refuses the null character, which SQLite stores. */
const commentBody = z.string()
  .overwrite(value => value.replaceAll('\0', ''))
  .trim()
  .min(1)
  .max(MAX_COMMENT_BODY_LENGTH)

const ratio = z.number().finite().min(0).max(1)

export const CommentStatusSchema = z.enum(['open', 'resolved'])
export const CommentFrameKindSchema = z.enum(['image', 'iframe'])

const commentAnchorFields = {
  slideIndexH: z.number().int().min(0).max(MAX_SLIDE_INDEX),
  slideIndexV: z.number().int().min(0).max(MAX_SLIDE_INDEX).default(0),
  slideSlug: optionalSlideSlug,
  slideTitle: optionalAnchorLabel,
  frameIndex: z.number().int().min(0).max(MAX_FRAME_INDEX).nullable().optional(),
  frameKind: CommentFrameKindSchema.nullable().optional(),
  frameSrc: z.string().nullable().optional(),
  frameLabel: optionalAnchorLabel,
  xRatio: ratio.nullable().optional(),
  yRatio: ratio.nullable().optional(),
}

interface AnchorValidationInput {
  frameIndex?: number | null
  frameKind?: 'image' | 'iframe' | null
  frameSrc?: string | null
  frameLabel?: string | null
  xRatio?: number | null
  yRatio?: number | null
}

function validateCommentAnchor(data: AnchorValidationInput, ctx: z.RefinementCtx) {
  const hasFrameIndex = data.frameIndex !== undefined && data.frameIndex !== null
  const hasFrameKind = data.frameKind !== undefined && data.frameKind !== null
  const hasFrameSrc = data.frameSrc !== undefined && data.frameSrc !== null
  const hasFrameLabel = data.frameLabel !== undefined && data.frameLabel !== null

  if (hasFrameIndex !== hasFrameKind || hasFrameIndex !== hasFrameSrc) {
    ctx.addIssue({
      code: 'custom',
      path: ['frameIndex'],
      message: 'frameIndex, frameKind and frameSrc must all be provided together or omitted together',
    })
  }
  else if (!hasFrameIndex && hasFrameLabel) {
    ctx.addIssue({
      code: 'custom',
      path: ['frameLabel'],
      message: 'frameLabel requires frameIndex, frameKind and frameSrc',
    })
  }
  else if (typeof data.frameSrc === 'string' && !isAllowedFrameSrc(data.frameSrc)) {
    ctx.addIssue({
      code: 'custom',
      path: ['frameSrc'],
      message: 'frameSrc must be a story reference or an address a deck takes for a frame',
    })
  }

  const hasX = data.xRatio !== undefined && data.xRatio !== null
  const hasY = data.yRatio !== undefined && data.yRatio !== null
  if (hasX !== hasY) {
    ctx.addIssue({
      code: 'custom',
      path: ['xRatio'],
      message: 'xRatio and yRatio must both be provided or both omitted',
    })
  }
  if ((hasX || hasY) && data.frameKind === 'iframe') {
    ctx.addIssue({
      code: 'custom',
      path: ['xRatio'],
      message: 'Coordinates are not accepted on live iframe frames',
    })
  }
}

export const CommentAnchorSchema = z.object(commentAnchorFields).strict().superRefine(validateCommentAnchor)

export const CreateCommentThreadSchema = z.object({
  versionId: z.number().int().min(1).max(MAX_PG_INT).optional(),
  ...commentAnchorFields,
  body: commentBody,
}).strict().superRefine(validateCommentAnchor)

export const UpdateCommentThreadSchema = z.object({
  status: CommentStatusSchema.optional(),
  anchor: CommentAnchorSchema.optional(),
  versionId: z.number().int().min(1).max(MAX_PG_INT).optional(),
}).strict().superRefine((data, ctx) => {
  if (data.status === undefined && data.anchor === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['status'],
      message: 'Provide status or anchor to update a comment thread',
    })
  }
  if (data.versionId !== undefined && data.anchor === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['versionId'],
      message: 'versionId requires anchor',
    })
  }
})

export const CommentReplySchema = z.object({
  body: commentBody,
}).strict()

export const EditCommentMessageSchema = z.object({
  body: commentBody,
}).strict()

export const CommentListQuerySchema = z.object({
  status: z.enum(['open', 'resolved', 'all']).default('all'),
})

/** Parses a route parameter as a positive PostgreSQL 32-bit integer, or null. */
export function parsePositiveIntParam(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw))
    return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value <= MAX_PG_INT ? value : null
}
