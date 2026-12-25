import type { CommentThreadDto } from '#shared/comments'
import type { Slide } from '@vignettes/nuxt/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, watch } from 'vue'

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
const message = (id: number, body: string) => ({ id, body, canEdit: true, createdAt: '2026-12-24T09:00:00.000Z', updatedAt: '2026-12-24T09:00:00.000Z' })
const thread = {
  id: 7,
  createdAt: '2026-12-24T09:00:00.000Z',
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
    enabled: computed(() => true),
    canComment: computed(() => true),
    viewerVersionId: computed(() => 1),
    currentIndices: ref({ h: 0, v: 0 }),
    revealRoot: ref(null),
  })
  comments.openSidebar()
  return comments
}

const listOf = (threads: CommentThreadDto[], currentVersionId = 1) => ({ currentVersionId, currentVersionNumber: currentVersionId, threads })
const withMessages = (...messages: ReturnType<typeof message>[]) => ({ ...thread, messages }) as unknown as CommentThreadDto
const deleted = { ...message(70, ''), canEdit: false, authorLogin: null, deletedAt: '2026-12-25T09:00:00.000Z' }
const cut = new TypeError('Failed to fetch')

let comments: ReturnType<typeof openComments>
beforeEach(async () => {
  request.mockReset().mockResolvedValueOnce(listOf([thread]))
  comments = openComments()
  await vi.waitFor(() => expect(comments.threads.value).toHaveLength(1))
  request.mockReset()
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

describe('the list of the comments', () => {
  it('keeps a comment posted while it was on its way', async () => {
    const posted = { ...thread, id: 8, messages: [message(80, 'New comment')] }
    let answer = (_list: unknown) => {}
    request
      .mockReturnValueOnce(new Promise(resolve => answer = resolve))
      .mockResolvedValueOnce(posted)
      .mockResolvedValueOnce(listOf([thread, posted]))
    const reading = comments.load()
    await comments.createThread(comments.currentSlideAnchor(), 'New comment')
    answer(listOf([thread]))
    await reading
    expect(comments.threads.value.map(({ id }) => id)).toEqual([7, 8])
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('leaves the pins and a new comment on the version of the page', async () => {
    request.mockResolvedValueOnce(listOf([thread], 2)).mockResolvedValueOnce({ ...thread, id: 8 })
    await comments.load()
    expect(comments.newerVersion.value).toBe(true)
    expect(comments.placedThreads.value[0]!.placement.staleVersion).toBe(false)
    await comments.createThread(comments.currentSlideAnchor(), 'New comment')
    expect(request.mock.lastCall![1]!.body).toMatchObject({ versionId: 1 })
  })

  it('says that it could not be read until it is', async () => {
    request.mockRejectedValueOnce(cut).mockResolvedValueOnce(listOf([]))
    await comments.load()
    expect(comments.loadError.value).toBe('deck.comments.errors.loadFailed')
    expect(comments.threads.value).toHaveLength(1)
    await comments.load()
    expect(comments.loadError.value).toBeNull()
    expect(comments.threads.value).toEqual([])
  })

  it('gives the last answer asked for', async () => {
    let answer = (_list: unknown) => {}
    request
      .mockReturnValueOnce(new Promise(resolve => answer = resolve))
      .mockResolvedValueOnce(listOf([thread, { ...thread, id: 8 }]))
    const first = comments.load()
    await comments.load()
    answer(listOf([thread]))
    await first
    expect(comments.threads.value).toHaveLength(2)
  })

  it.each([
    [404, 'deck.comments.errors.threadGone'],
    [409, 'deck.comments.errors.conflict'],
  ])('is read again after a refusal with %i', async (status, error) => {
    request.mockRejectedValueOnce(refusal(status)).mockResolvedValueOnce(listOf([]))
    await comments.toggleThreadStatus(7)
    await vi.waitFor(() => expect(comments.threads.value).toEqual([]))
    expect(comments.error.value).toBe(error)
  })

  it('leaves on the page what was deleted elsewhere, until its author cancels the text written there', async () => {
    const first = { ...withMessages(message(60, 'First')), id: 6 }
    const other = { ...withMessages(message(80, 'Other')), id: 8 }
    request.mockResolvedValueOnce(listOf([first, withMessages(message(70, 'Check spacing'), message(71, 'Done')), other]))
    await comments.load()
    comments.writeEdit(60, 'Correction')
    comments.writeEdit(71, 'Correction')
    comments.writeReply(8, 'Reply')
    request.mockResolvedValue(listOf([thread]))
    await comments.load()
    await comments.load()
    const shown = () => comments.threads.value.map(({ messages }) => messages.map(({ id }) => id))
    expect(shown()).toEqual([[60], [70, 71], [80]])
    comments.writeReply(8, null)
    comments.writeEdit(71, null)
    comments.writeEdit(60, null)
    expect(shown()).toEqual([[70]])
    expect(comments.writing.value).toBe(false)
  })

  it('keeps in view a thread resolved elsewhere while its reply is written', async () => {
    comments.writeReply(7, 'Reply')
    request.mockResolvedValueOnce(listOf([{ ...thread, status: 'resolved' }]))
    await comments.load()
    expect(comments.currentSlideThreads.value.length + comments.otherSlideThreads.value.length + comments.orphanedThreads.value.length).toBe(1)
  })
})

describe('the deletion of a message', () => {
  it('leaves the replies under the place of the first message, whose correction goes with it', async () => {
    request.mockResolvedValueOnce(listOf([withMessages(message(70, 'Check spacing'), message(71, 'Done'))]))
    await comments.load()
    comments.writeEdit(70, 'Check the spacing')
    request.mockResolvedValueOnce({ deleted: true, deletedThread: false, message: deleted })
    expect(await comments.deleteMessage(7, 70)).toBe(true)
    expect(comments.threads.value[0]?.messages).toEqual([deleted, message(71, 'Done')])
    expect(comments.editTexts.value.size).toBe(0)
    expect(comments.writing.value).toBe(false)
  })

  it('takes a reply off its thread, and the thread with its last message', async () => {
    request.mockResolvedValueOnce(listOf([withMessages(message(70, 'Check spacing'), message(71, 'Done'))]))
    await comments.load()
    request.mockResolvedValueOnce({ deleted: true, deletedThread: false, message: null })
    await comments.deleteMessage(7, 71)
    expect(comments.threads.value[0]?.messages).toEqual([message(70, 'Check spacing')])
    request.mockResolvedValueOnce({ deleted: true, deletedThread: true, message: null })
    await comments.deleteMessage(7, 70)
    expect(comments.threads.value).toEqual([])
  })

  it('keeps the thread of its last message while a reply is written there', async () => {
    request.mockResolvedValueOnce(listOf([withMessages(deleted, message(71, 'Done'))]))
    await comments.load()
    comments.writeReply(7, 'Another reply')
    comments.selectedThreadId.value = 7
    request.mockResolvedValueOnce({ deleted: true, deletedThread: true, message: null })
    await comments.deleteMessage(7, 71)
    expect(comments.threads.value[0]?.messages).toEqual([deleted])
    expect(comments.selectedThreadId.value).toBe(7)
    expect(comments.writing.value).toBe(true)
    comments.writeReply(7, null)
    expect(comments.threads.value).toEqual([])
  })

  it('closes elsewhere the correction that changes nothing, and keeps the other', async () => {
    const answered = listOf([withMessages(message(70, 'Check spacing'), message(71, 'Done'))])
    const emptied = listOf([withMessages(deleted, message(71, 'Done'))])
    for (const [text, kept] of [['Check spacing', false], ['Check the spacing', true]] as const) {
      request.mockResolvedValueOnce(answered).mockResolvedValueOnce(answered)
      await comments.load()
      comments.writeEdit(70, text)
      await comments.load()
      expect(comments.editTexts.value.has(70)).toBe(true)
      request.mockResolvedValueOnce(emptied)
      await comments.load()
      expect(comments.editTexts.value.has(70)).toBe(kept)
      expect(comments.writing.value).toBe(kept)
    }
  })
})

describe('a change of a thread where a message was deleted elsewhere', () => {
  const reply = message(72, 'Fixed')
  const changes = [
    { name: 'resolved', status: 'resolved', answers: [], change: () => comments.toggleThreadStatus(7) },
    { name: 'answered and resolved', status: 'resolved', answers: [reply], change: () => comments.replyAndResolveThread(7, 'Fixed') },
    { name: 'moved', status: 'open', answers: [], change: () => comments.moveThread(7, comments.currentSlideAnchor()) },
  ] as const

  beforeEach(async () => {
    request.mockResolvedValueOnce(listOf([withMessages(message(70, 'Check spacing'), message(71, 'Done'))]))
    await comments.load()
  })

  it.each(changes)('keeps in view the correction written there, once the thread is $name', async ({ status, answers, change }) => {
    comments.writeEdit(71, 'Done, see the capture')
    for (const answer of answers)
      request.mockResolvedValueOnce(answer)
    request.mockResolvedValueOnce({ ...withMessages(message(70, 'Check spacing'), ...answers), status })
    expect(await change()).toBe(true)
    const [shown] = [...comments.currentSlideThreads.value, ...comments.otherSlideThreads.value, ...comments.orphanedThreads.value]
    expect(shown?.thread).toMatchObject({ status, messages: [message(70, 'Check spacing'), message(71, 'Done'), ...answers] })
    expect(comments.writing.value).toBe(true)
    comments.writeEdit(71, null)
    expect(comments.threads.value[0]?.messages).toEqual([message(70, 'Check spacing'), ...answers])
  })

  it('takes off the thread the message that holds no text', async () => {
    request.mockResolvedValueOnce({ ...thread, status: 'resolved' })
    await comments.toggleThreadStatus(7)
    expect(comments.threads.value[0]?.messages).toEqual([message(70, 'Check spacing')])
  })

  it.each(changes)('closes the correction that changes nothing, once the thread is $name', async ({ status, answers, change }) => {
    comments.writeEdit(70, 'Check spacing')
    for (const answer of answers)
      request.mockResolvedValueOnce(answer)
    request.mockResolvedValueOnce({ ...withMessages(deleted, message(71, 'Done'), ...answers), status })
    expect(await change()).toBe(true)
    expect(comments.editTexts.value.size).toBe(0)
    expect(comments.writing.value).toBe(false)
  })
})

describe('a comment whose answer never came', () => {
  it('leaves its form when the list has it, which is read again for the messages of others', async () => {
    const before = [message(70, 'Check spacing'), message(71, 'Done')]
    const list = listOf([withMessages(...before, message(72, 'Done'), message(73, 'By another'))])
    request.mockResolvedValueOnce(listOf([withMessages(...before)]))
    await comments.load()
    request.mockRejectedValueOnce(cut).mockResolvedValue(list)
    comments.writeReply(7, 'Done')
    expect(await comments.replyToThread(7, 'Done')).toBe(true)
    expect(comments.replyTexts.value.has(7)).toBe(false)
    await vi.waitFor(() => expect(comments.threads.value).toEqual(list.threads))
  })

  it('keeps its text when the list does not have it, or does not come either', async () => {
    comments.setPendingAnchor(comments.currentSlideAnchor())
    comments.newText.value = 'New comment'
    request.mockRejectedValueOnce(refusal(502)).mockResolvedValueOnce(listOf([thread]))
    await comments.createThread(comments.pendingAnchor.value!, 'New comment')
    expect(comments.error.value).toBe('deck.comments.errors.createFailed')
    request.mockRejectedValue(cut)
    await comments.createThread(comments.pendingAnchor.value!, 'New comment')
    expect(comments.error.value).toBe('deck.comments.errors.unconfirmed')
    expect(comments.newText.value).toBe('New comment')
    await vi.waitFor(() => expect(comments.loadError.value).toBe('deck.comments.errors.loadFailed'))
  })

  it('keeps its text when no list came before to tell it from an earlier one', async () => {
    request.mockRejectedValueOnce(cut)
    comments = openComments()
    await vi.waitFor(() => expect(comments.loadError.value).not.toBeNull())
    request.mockRejectedValueOnce(cut).mockResolvedValue(listOf([thread]))
    comments.newText.value = 'Check spacing'
    expect(await comments.createThread(comments.currentSlideAnchor(), 'Check spacing')).toBeNull()
    expect(comments.error.value).toBe('deck.comments.errors.unconfirmed')
    expect(comments.newText.value).toBe('Check spacing')
  })
})

describe('a text being written', () => {
  it('stays with its point when the sidebar closes, and leaves once sent', async () => {
    comments.setPendingAnchor(comments.currentSlideAnchor())
    comments.newText.value = 'New comment'
    comments.writeReply(7, 'Reply')
    comments.writeEdit(70, 'Correction')
    comments.closeSidebar()
    await nextTick()
    request.mockResolvedValueOnce(listOf([thread]))
    comments.openSidebar()
    await new Promise(resolve => setTimeout(resolve))
    expect(request).toHaveBeenCalledOnce()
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
