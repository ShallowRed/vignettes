import type { CommentThreadDto } from '#shared/comments'
import type { Slide } from '@vignettes/nuxt/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, watch } from 'vue'

// What the instance answers to each request, in the order of the test.
const request = vi.fn<(url: string, options?: { method?: string, body?: unknown }) => Promise<unknown>>()
vi.stubGlobal('$fetch', request)
vi.stubGlobal('ref', ref)
vi.stubGlobal('computed', computed)
vi.stubGlobal('watch', watch)
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
vi.mock('../../layers/studio/src/composables/useStudioEvent', () => ({ useStudioEvent: () => ({ track: () => {} }) }))
const { useDeckComments } = await import('../../layers/studio/src/composables/useDeckComments')

const refusal = (statusCode: number) => Object.assign(new Error('refused'), { statusCode })
const message = (id: number, body: string) => ({ id, body, createdAt: '2026-12-24T09:00:00.000Z', updatedAt: '2026-12-24T09:00:00.000Z' })
const thread = {
  id: 7,
  status: 'open',
  versionId: 1,
  versionNumber: 1,
  slideIndexH: 0,
  slideIndexV: 0,
  slideSlug: null,
  slideTitle: null,
  frameIndex: null,
  frameKind: null,
  frameSrc: null,
  frameLabel: null,
  xRatio: 0.2,
  yRatio: 0.3,
  canResolve: true,
  messages: [message(70, 'Check spacing')],
} as unknown as CommentThreadDto

function openComments() {
  const slides: Slide[] = []
  const comments = useDeckComments({
    slug: computed(() => 'talk'),
    slides: computed(() => slides),
    // The list of the instance is not read here: `threads` holds the thread of the test.
    enabled: computed(() => true),
    canComment: computed(() => true),
    viewerVersionId: computed(() => 1),
    currentIndices: ref({ h: 0, v: 0 }),
    revealRoot: ref(null),
  })
  comments.threads.value = [thread]
  comments.openSidebar()
  return comments
}

let comments: ReturnType<typeof openComments>
beforeEach(() => {
  request.mockReset()
  comments = openComments()
})

describe('a write the instance refuses', () => {
  it('puts a moved pin back at its point', async () => {
    request.mockRejectedValueOnce(refusal(403))
    const moving = comments.moveThread(7, { ...comments.currentSlideAnchor(), xRatio: 0.8, yRatio: 0.9 })
    expect(comments.threads.value[0]).toMatchObject({ xRatio: 0.8, yRatio: 0.9 })
    expect(await moving).toBe(false)
    expect(comments.threads.value[0]).toMatchObject({ xRatio: 0.2, yRatio: 0.3 })
    expect(comments.error.value).toBe('deck.comments.errors.forbidden')
  })

  it('keeps the text of a comment, a reply and a correction', async () => {
    request.mockRejectedValue(refusal(429))
    comments.setPendingAnchor(comments.currentSlideAnchor())
    comments.newText.value = 'New comment'
    comments.writeReply(7, 'Reply')
    comments.writeEdit(70, 'Correction')
    await comments.createThread(comments.pendingAnchor.value!, 'New comment')
    await comments.replyToThread(7, 'Reply')
    await comments.editMessage(7, 70, 'Correction')
    expect(request).toHaveBeenCalledTimes(3)
    expect(comments.pendingAnchor.value).not.toBeNull()
    expect(comments.newText.value).toBe('New comment')
    expect(comments.replyTexts.value.get(7)).toBe('Reply')
    expect(comments.editTexts.value.get(70)).toBe('Correction')
  })

  it('takes a reply out of its form once posted, even when the resolution fails', async () => {
    request.mockResolvedValueOnce(message(71, 'Done')).mockRejectedValueOnce(refusal(429))
    comments.writeReply(7, 'Done')
    await comments.replyAndResolveThread(7, 'Done')
    expect(comments.replyTexts.value.has(7)).toBe(false)
    expect(comments.threads.value[0]).toMatchObject({ status: 'open', messages: [{ id: 70 }, { id: 71 }] })
    expect(comments.error.value).toBe('deck.comments.errors.replyResolveFailed')
  })
})

describe('a text being written', () => {
  it('stays with its point when the sidebar closes, and leaves once sent', async () => {
    comments.setPendingAnchor(comments.currentSlideAnchor())
    comments.newText.value = 'New comment'
    comments.writeReply(7, 'Reply')
    comments.writeEdit(70, 'Correction')
    comments.closeSidebar()
    comments.openSidebar()
    expect(comments.pendingAnchor.value).not.toBeNull()
    expect(comments.newText.value).toBe('New comment')
    expect([...comments.replyTexts.value, ...comments.editTexts.value]).toEqual([[7, 'Reply'], [70, 'Correction']])

    request
      .mockResolvedValueOnce({ ...thread, id: 8, messages: [message(80, 'New comment')] })
      .mockResolvedValueOnce(message(71, 'Reply'))
      .mockResolvedValueOnce(message(70, 'Correction'))
    await comments.createThread(comments.pendingAnchor.value!, 'New comment')
    await comments.replyToThread(7, 'Reply')
    await comments.editMessage(7, 70, 'Correction')
    expect(comments.pendingAnchor.value).toBeNull()
    expect(comments.newText.value).toBe('')
    expect(comments.replyTexts.value.size + comments.editTexts.value.size).toBe(0)
  })

  it('stays while its pin is placed again, and when that is given up', () => {
    const anchor = { ...comments.currentSlideAnchor(), xRatio: 0.1, yRatio: 0.1 }
    comments.setPendingAnchor(anchor)
    comments.newText.value = 'New comment'
    comments.startPinning()
    comments.cancelPinning()
    expect(comments.pendingAnchor.value).toEqual(anchor)
    comments.startPinning()
    comments.setPendingAnchor({ ...anchor, xRatio: 0.6 })
    expect(comments.pendingAnchor.value).toMatchObject({ xRatio: 0.6 })
    expect(comments.newText.value).toBe('New comment')
  })

  it('closes with the sidebar the forms that hold nothing new', () => {
    comments.setPendingAnchor(comments.currentSlideAnchor())
    comments.newText.value = '  '
    comments.writeReply(7, '')
    comments.writeEdit(70, 'Check spacing')
    comments.closeSidebar()
    expect(comments.pendingAnchor.value).toBeNull()
    expect(comments.replyTexts.value.size + comments.editTexts.value.size).toBe(0)
  })
})
