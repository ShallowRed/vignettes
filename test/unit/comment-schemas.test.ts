import {
  CommentListQuerySchema,
  CommentReplySchema,
  CreateCommentThreadSchema,
  EditCommentMessageSchema,
  isAllowedFrameSrc,
  isClickableFrameSrc,
  MAX_ANCHOR_LABEL_LENGTH,
  MAX_COMMENT_BODY_LENGTH,
  MAX_FRAME_INDEX,
  MAX_FRAME_SRC_LENGTH,
  MAX_PG_INT,
  MAX_SLIDE_INDEX,
  MAX_SLIDE_SLUG_LENGTH,
  parsePositiveIntParam,
  UpdateCommentThreadSchema,
} from '#shared/comments'
import { describe, expect, it } from 'vitest'

const VALID_MEDIA = '/media/0123456789abcdef0123456789abcdef.png'

describe('comment schemas and input validation', () => {
  describe('isAllowedFrameSrc and isClickableFrameSrc', () => {
    it('accepts uploaded media names, story references, root paths and http(s) URLs', () => {
      expect(isAllowedFrameSrc(VALID_MEDIA)).toBe(true)
      expect(isClickableFrameSrc(VALID_MEDIA)).toBe(true)

      expect(isAllowedFrameSrc('story:form--default')).toBe(true)
      expect(isClickableFrameSrc('story:form--default')).toBe(false)

      expect(isAllowedFrameSrc('/images/screen.png')).toBe(true)
      expect(isClickableFrameSrc('/images/screen.png')).toBe(true)

      expect(isAllowedFrameSrc('https://storybook.example.com/iframe.html?id=a--b')).toBe(true)
      expect(isClickableFrameSrc('https://storybook.example.com/iframe.html?id=a--b')).toBe(true)
    })

    it('rejects javascript:, data:, unknown media schemes, traversal, control chars and oversized values', () => {
      expect(isAllowedFrameSrc('javascript:alert(1)')).toBe(false)
      expect(isAllowedFrameSrc('data:image/png;base64,AAAA')).toBe(false)
      expect(isAllowedFrameSrc('vbscript:msgbox(1)')).toBe(false)
      expect(isAllowedFrameSrc('custom:something')).toBe(false)
      expect(isAllowedFrameSrc('//evil.example.com/img.png')).toBe(false)
      expect(isAllowedFrameSrc('/media/not-a-hash.png')).toBe(false)
      expect(isAllowedFrameSrc('/MEDIA/not-a-hash.png')).toBe(false)
      expect(isAllowedFrameSrc('/media/../../../etc/passwd')).toBe(false)
      expect(isAllowedFrameSrc('/images/../secret.png')).toBe(false)
      expect(isAllowedFrameSrc('/images/..\\secret.png')).toBe(false)
      expect(isAllowedFrameSrc('/foo/..\\media/bad.png')).toBe(false)
      expect(isAllowedFrameSrc('/images/%2e%2e/secret.png')).toBe(false)
      expect(isAllowedFrameSrc('/images/a%00b.png')).toBe(false)
      expect(isAllowedFrameSrc('/images/%ZZ/bad.png')).toBe(false)
      expect(isAllowedFrameSrc('relative/path.png')).toBe(false)
      expect(isAllowedFrameSrc(`https://example.com/\nfoo`)).toBe(false)
      expect(isAllowedFrameSrc('')).toBe(false)
      expect(isAllowedFrameSrc(`https://example.com/${'a'.repeat(MAX_FRAME_SRC_LENGTH)}`)).toBe(false)
      expect(isClickableFrameSrc(null)).toBe(false)
      expect(isClickableFrameSrc('javascript:alert(1)')).toBe(false)
    })
  })

  describe('thread creation schema', () => {
    it('accepts a pinned comment on an image StoryFrame and trims text fields', () => {
      const parsed = CreateCommentThreadSchema.safeParse({
        versionId: 3,
        slideIndexH: 2,
        slideIndexV: 1,
        slideSlug: '  formulaire-offre  ',
        slideTitle: '  Formulaire offre  ',
        frameIndex: 0,
        frameKind: 'image',
        frameSrc: VALID_MEDIA,
        frameLabel: '  Vue bureau  ',
        xRatio: 0.42,
        yRatio: 0.75,
        body: '  Le champ intitulé doit être obligatoire.  ',
      })
      expect(parsed.success).toBe(true)
      if (parsed.success) {
        expect(parsed.data.slideSlug).toBe('formulaire-offre')
        expect(parsed.data.frameLabel).toBe('Vue bureau')
        expect(parsed.data.body).toBe('Le champ intitulé doit être obligatoire.')
      }
    })

    it('accepts a live iframe frame comment without coordinates and refuses one with coordinates', () => {
      const ok = CreateCommentThreadSchema.safeParse({
        slideIndexH: 1,
        frameIndex: 0,
        frameKind: 'iframe',
        frameSrc: 'story:offres--creation',
        body: 'Tester la validation au clic.',
      })
      expect(ok.success).toBe(true)

      const rejected = CreateCommentThreadSchema.safeParse({
        slideIndexH: 1,
        frameIndex: 0,
        frameKind: 'iframe',
        frameSrc: 'story:offres--creation',
        xRatio: 0.5,
        yRatio: 0.5,
        body: 'Pin sur iframe.',
      })
      expect(rejected.success).toBe(false)
    })

    it('rejects mismatched frame fields, single coordinate, unsafe frameSrc and out-of-bounds values', () => {
      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        frameIndex: 0,
        body: 'Missing kind and src',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        frameLabel: 'Cadre orphelin',
        body: 'Label without frame',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        frameIndex: 0,
        frameKind: 'image',
        frameSrc: 'javascript:alert(1)',
        body: 'Bad src',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        xRatio: 0.5,
        body: 'Missing yRatio',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        xRatio: 1.01,
        yRatio: 0.5,
        body: 'Out of range ratio',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: MAX_SLIDE_INDEX + 1,
        body: 'Slide index too large',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        frameIndex: MAX_FRAME_INDEX + 1,
        frameKind: 'image',
        frameSrc: VALID_MEDIA,
        body: 'Frame index too large',
      }).success).toBe(false)

      for (const slideSlug of ['x'.repeat(MAX_SLIDE_SLUG_LENGTH + 1), 'details\n  #7 [open] v1'])
        expect(CreateCommentThreadSchema.safeParse({ slideIndexH: 0, slideSlug, body: 'No slide has this slug' }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        body: '   ',
      }).success).toBe(false)

      expect(CreateCommentThreadSchema.safeParse({
        slideIndexH: 0,
        body: 'a'.repeat(MAX_COMMENT_BODY_LENGTH + 1),
      }).success).toBe(false)
    })

    it('takes a comment on a slide or a capture whose title has any length, and keeps the whole slug that finds the slide', () => {
      const parsed = CreateCommentThreadSchema.parse({
        slideIndexH: 0,
        slideSlug: 'long-'.repeat(100),
        slideTitle: '🙂'.repeat(MAX_ANCHOR_LABEL_LENGTH + 1),
        frameIndex: 0,
        frameKind: 'image',
        frameSrc: VALID_MEDIA,
        frameLabel: `Vue\r\n  bureau${' détaillée'.repeat(100)}`,
        body: 'Trop long ?',
      })
      expect(parsed.slideSlug).toBe('long-'.repeat(100))
      expect(parsed.slideTitle).toBe('🙂'.repeat(MAX_ANCHOR_LABEL_LENGTH))
      expect(parsed.frameLabel).toMatch(/^Vue bureau détaillée/)
      expect(parsed.frameLabel).toHaveLength(MAX_ANCHOR_LABEL_LENGTH)
    })

    it('drops the null character, which PostgreSQL refuses, and keeps the lines of a message', () => {
      expect(CreateCommentThreadSchema.parse({ slideIndexH: 0, slideTitle: 'In\0tro', body: 'a\0b\n\tc' })).toMatchObject({ slideTitle: 'In tro', body: 'ab\n\tc' })
      expect(CommentReplySchema.safeParse({ body: ' \0 ' }).success).toBe(false)
    })
  })

  describe('other schemas and route params', () => {
    it('validates status updates, anchor moves, replies, edits and list query', () => {
      expect(UpdateCommentThreadSchema.safeParse({ status: 'resolved' }).success).toBe(true)
      expect(UpdateCommentThreadSchema.safeParse({ status: 'closed' }).success).toBe(false)
      expect(UpdateCommentThreadSchema.safeParse({}).success).toBe(false)
      expect(UpdateCommentThreadSchema.safeParse({ versionId: 2 }).success).toBe(false)
      expect(UpdateCommentThreadSchema.safeParse({
        anchor: { slideIndexH: 1, slideIndexV: 0, frameIndex: 0, frameKind: 'image', frameSrc: VALID_MEDIA, xRatio: 0.4, yRatio: 0.6 },
      }).success).toBe(true)
      expect(UpdateCommentThreadSchema.safeParse({
        status: 'open',
        versionId: 2,
        anchor: { slideIndexH: 1, slideIndexV: 0, xRatio: 0.25, yRatio: 0.75 },
      }).success).toBe(true)
      expect(CommentReplySchema.safeParse({ body: 'Fait dans le commit abc.' }).success).toBe(true)
      expect(EditCommentMessageSchema.safeParse({ body: '' }).success).toBe(false)
      expect(CommentListQuerySchema.parse({})).toEqual({ status: 'all' })
      expect(CommentListQuerySchema.parse({ status: 'open' })).toEqual({ status: 'open' })
      expect(CommentListQuerySchema.safeParse({ status: 'invalid' }).success).toBe(false)
    })

    it('parses positive PostgreSQL 32-bit integers only', () => {
      expect(parsePositiveIntParam('1')).toBe(1)
      expect(parsePositiveIntParam(String(MAX_PG_INT))).toBe(MAX_PG_INT)
      expect(parsePositiveIntParam(String(MAX_PG_INT + 1))).toBeNull()
      expect(parsePositiveIntParam('0')).toBeNull()
      expect(parsePositiveIntParam('-3')).toBeNull()
      expect(parsePositiveIntParam('01')).toBeNull()
      expect(parsePositiveIntParam('1.5')).toBeNull()
      expect(parsePositiveIntParam('abc')).toBeNull()
      expect(parsePositiveIntParam(undefined)).toBeNull()
    })
  })
})
