import type {
  CommentAnchorSlide,
  CommentFrameKind,
  CommentMessageDto,
  CommentStatus,
  CommentThreadDto,
  DeckCommentsResponse,
  ResolvedThreadPlacement,
} from '#shared/comments'
import type { Slide } from '@vignettes/nuxt/types'
import { resolveThreadPlacement } from '#shared/comments'
import { getTextContent } from '@vignettes/core/slugify'
import { useSlideIds } from '@vignettes/nuxt/slide-ids'
import { commentsApi } from '../api'
import { readFramesFromSection, sectionElementAt } from '../utils/reveal-comment-dom'
import { useStudioEvent } from './useStudioEvent'

export type CommentFilter = 'open' | 'resolved' | 'all'

export interface PendingCommentAnchor {
  slideIndexH: number
  slideIndexV: number
  slideSlug: string | null
  slideTitle: string | null
  frameIndex: number | null
  frameKind: CommentFrameKind | null
  frameSrc: string | null
  frameLabel: string | null
  xRatio: number | null
  yRatio: number | null
}

export interface PlacedCommentThread {
  thread: CommentThreadDto
  placement: ResolvedThreadPlacement
  pinNumber: number | null
  targetIndices: { h: number, v: number } | null
}

/** What a change did, for the page to say it. */
export interface CommentNotice {
  kind: 'posted' | 'replied' | 'edited' | 'deleted' | 'moved' | 'resolved' | 'reopened'
  threadId: number
}

interface HttpErrorLike {
  statusCode?: number
  status?: number
  response?: { status?: number }
  data?: { statusCode?: number, data?: { reason?: string } }
}

function errorStatus(error: unknown): number | undefined {
  const e = error as HttpErrorLike | null | undefined
  return e?.statusCode ?? e?.status ?? e?.response?.status ?? e?.data?.statusCode
}

/** A comment or a reply that may be on the instance: neither its answer nor the list came back. */
class UnconfirmedChange extends Error {}

/** Whether the instance may have done what a request asked without its answer reaching the page. */
function isUnconfirmed(error: unknown): boolean {
  const status = errorStatus(error)
  return status === undefined || status >= 500
}

export function slideTitleAt(slides: readonly Slide[], indexH: number, indexV: number): string | null {
  const section = slides[indexH]
  if (!section)
    return null
  const slide = section.verticalSlides?.length ? section.verticalSlides[indexV] : (indexV === 0 ? section : undefined)
  if (!slide?.header)
    return null
  const text = getTextContent(slide.header).trim()
  return text || null
}

export function buildAnchorSlides(
  slides: readonly Slide[],
  ownSlideSlug: (sectionIndex: number, vIndex?: number) => string | undefined,
  revealRoot: HTMLElement | null,
): CommentAnchorSlide[] {
  const result: CommentAnchorSlide[] = []
  slides.forEach((section, indexH) => {
    if (section.verticalSlides?.length) {
      section.verticalSlides.forEach((_vertical, indexV) => {
        result.push({
          key: `${indexH}/${indexV}`,
          indexH,
          indexV,
          ownSlug: ownSlideSlug(indexH, indexV) ?? null,
          frames: readFramesFromSection(sectionElementAt(revealRoot, indexH, indexV)),
        })
      })
      return
    }
    result.push({
      key: `${indexH}/0`,
      indexH,
      indexV: 0,
      ownSlug: ownSlideSlug(indexH, 0) ?? null,
      frames: readFramesFromSection(sectionElementAt(revealRoot, indexH, 0)),
    })
  })
  return result
}

export interface UseDeckCommentsOptions {
  slug: ComputedRef<string | undefined>
  slides: ComputedRef<Slide[]>
  enabled: ComputedRef<boolean>
  canComment: ComputedRef<boolean>
  viewerVersionId: ComputedRef<number | null>
  currentIndices: Ref<{ h: number, v: number }>
  revealRoot: Ref<HTMLElement | null>
}

/**
 * State, placement and mutations of comments on a published presentation page.
 */
export function useDeckComments(options: UseDeckCommentsOptions) {
  const { t } = useI18n()
  const { track } = useStudioEvent()
  const { ownSlideSlug } = useSlideIds(options.slides)

  const threads = ref<CommentThreadDto[]>([])
  /** The version published when the list was read, which can be later than the slides on screen. */
  const publishedVersion = ref<{ id: number | null, number: number | null } | null>(null)
  const reading = ref(false)
  const loading = computed(() => reading.value && !publishedVersion.value)
  const loadError = ref<string | null>(null)
  const busy = ref(false)
  const error = ref<string | null>(null)
  const notice = ref<CommentNotice | null>(null)

  const filter = ref<CommentFilter>('open')
  const sidebarOpen = ref(false)
  const pinning = ref(false)
  // The thread whose pin the placement mode moves; without one, the mode places a new comment.
  const movingThreadId = ref<number | null>(null)
  const selectedThreadId = ref<number | null>(null)
  const pendingAnchor = ref<PendingCommentAnchor | null>(null)
  const clippedThreadIds = ref<Set<number>>(new Set())

  // The texts a person is writing: the new comment, a reply by thread and a correction by message. Each
  // one stays here until its author sends or cancels it, and a reply or a correction has its form open meanwhile.
  const newText = ref('')
  const replyTexts = ref(new Map<number, string>())
  const editTexts = ref(new Map<number, string>())

  function isCorrected(message: CommentMessageDto): boolean {
    const text = editTexts.value.get(message.id)
    return Boolean(text?.trim()) && text !== message.body
  }

  function holdsText(thread: CommentThreadDto): boolean {
    return Boolean(replyTexts.value.get(thread.id)?.trim()) || thread.messages.some(isCorrected)
  }

  /** Whether a reload of the page would lose a text. */
  const writing = computed(() => Boolean(newText.value.trim()) || threads.value.some(holdsText))

  // Incremented when Reveal finishes mounting or laying out frames so anchorSlides recomputes from the DOM.
  const domRevision = ref(0)
  function refreshAnchorSlides() {
    domRevision.value++
  }

  const anchorSlides = computed<CommentAnchorSlide[]>(() => {
    void domRevision.value
    return buildAnchorSlides(options.slides.value, ownSlideSlug, options.revealRoot.value)
  })

  const slidesByKey = computed(() => new Map(anchorSlides.value.map(slide => [slide.key, slide])))
  const newerVersion = computed(() => Boolean(publishedVersion.value?.id && options.viewerVersionId.value)
    && publishedVersion.value!.id !== options.viewerVersionId.value)
  const currentSlideKey = computed(() => `${options.currentIndices.value.h}/${options.currentIndices.value.v}`)

  const openCount = computed(() => threads.value.filter(thread => thread.status === 'open').length)
  const resolvedCount = computed(() => threads.value.filter(thread => thread.status === 'resolved').length)
  const totalCount = computed(() => threads.value.length)

  const placedThreads = computed<PlacedCommentThread[]>(() => {
    let nextPin = 1
    return threads.value.map((thread) => {
      const placement = resolveThreadPlacement(thread, anchorSlides.value, options.viewerVersionId.value)
      const slide = placement.slideKey ? slidesByKey.value.get(placement.slideKey) ?? null : null
      const pinNumber = placement.pinState === 'exact' ? nextPin++ : null
      return {
        thread,
        placement,
        pinNumber,
        targetIndices: slide ? { h: slide.indexH, v: slide.indexV } : null,
      }
    })
  })

  const filteredPlacedThreads = computed(() => {
    if (filter.value === 'all')
      return placedThreads.value
    return placedThreads.value.filter(item => item.thread.status === filter.value)
  })

  const currentSlideThreads = computed(() =>
    filteredPlacedThreads.value.filter(item => !item.placement.orphaned && item.placement.slideKey === currentSlideKey.value))

  const otherSlideThreads = computed(() =>
    filteredPlacedThreads.value.filter(item => !item.placement.orphaned && item.placement.slideKey !== currentSlideKey.value))

  const orphanedThreads = computed(() =>
    filteredPlacedThreads.value.filter(item => item.placement.orphaned))

  const currentSlidePins = computed(() =>
    currentSlideThreads.value.filter(item => item.placement.pinState === 'exact'))

  function describeMutationError(err: unknown, fallbackKey: string): string {
    if (err instanceof UnconfirmedChange)
      return t('deck.comments.errors.unconfirmed')
    const status = errorStatus(err)
    if (status === 401)
      return t('deck.comments.errors.unauthorized')
    if (status === 403)
      return t('deck.comments.errors.forbidden')
    if (status === 409)
      return t('deck.comments.errors.conflict')
    if (status === 429)
      return t('deck.comments.errors.rateLimited')
    return t(fallbackKey)
  }

  function clearError() {
    error.value = null
  }

  // A list asked before a change does not hold it: the last change asks for another one.
  let changes = 0
  let readAfterChange = false

  function startChange() {
    changes++
    busy.value = true
    error.value = null
    notice.value = null
  }

  function endChange() {
    busy.value = false
    if (readAfterChange)
      void load()
  }

  /** Says why a change failed, and reads the list again when the failure shows it is out of date. */
  function failChange(err: unknown, fallbackKey: string, threadId?: number) {
    const status = errorStatus(err)
    const threadGone = status === 404 && threadId !== undefined
    error.value = threadGone ? t('deck.comments.errors.threadGone') : describeMutationError(err, fallbackKey)
    if (threadGone || status === 409 || err instanceof UnconfirmedChange)
      readAfterChange = true
  }

  function stopPinning() {
    pinning.value = false
    movingThreadId.value = null
  }

  // Threads and messages missing from the last list: each stays on the page as long as it holds a text being written.
  let goneThreadIds = new Set<number>()
  let goneMessageIds = new Set<number>()

  function withoutGone(list: CommentThreadDto[]): CommentThreadDto[] {
    return list
      .filter(thread => !goneThreadIds.has(thread.id) || holdsText(thread))
      .map(thread => ({ ...thread, messages: thread.messages.filter(message => !goneMessageIds.has(message.id) || isCorrected(message)) }))
  }

  /** Merges a thread of the instance into the known one, whose missing messages stay until `withoutGone` drops those without a text. */
  function mergeThread(known: CommentThreadDto, thread: CommentThreadDto): CommentThreadDto {
    // A form open on the text of a message deleted elsewhere holds nothing new.
    for (const { id, body } of known.messages) {
      if (editTexts.value.get(id) === body && thread.messages.some(message => message.id === id && message.deletedAt))
        editTexts.value.delete(id)
    }
    // A thread resolved or reopened keeps the text being written in view.
    if (thread.status !== known.status && holdsText(known))
      filter.value = 'all'
    const missing = known.messages.filter(({ id }) => !thread.messages.some(message => message.id === id))
    missing.forEach(({ id }) => goneMessageIds.add(id))
    return { ...thread, messages: [...thread.messages, ...missing].sort((a, b) => a.id - b.id) }
  }

  /** Puts the answer to a change of a thread in the place of the thread. */
  function applyThread(updated: CommentThreadDto) {
    threads.value = withoutGone(threads.value.map(known => known.id === updated.id ? mergeThread(known, updated) : known))
  }

  function applyList(data: DeckCommentsResponse) {
    const listed = new Map(data.threads.map(thread => [thread.id, thread]))
    const merged = [...data.threads]
    goneThreadIds = new Set()
    goneMessageIds = new Set()
    for (const known of threads.value) {
      const thread = listed.get(known.id)
      if (!thread) {
        goneThreadIds.add(known.id)
        merged.push(known)
        continue
      }
      merged[merged.indexOf(thread)] = mergeThread(known, thread)
    }
    // In the order of the instance: a thread that moves takes the focus out of its form.
    merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
    threads.value = withoutGone(merged)
    publishedVersion.value = { id: data.currentVersionId, number: data.currentVersionNumber }
    loadError.value = null
    const isThere = (id: number | null) => threads.value.some(thread => thread.id === id)
    if (!isThere(selectedThreadId.value))
      selectedThreadId.value = null
    if (movingThreadId.value !== null && !isThere(movingThreadId.value))
      stopPinning()
  }

  let lastRead = 0

  async function load() {
    const slug = options.slug.value
    if (!options.enabled.value || !slug)
      return
    readAfterChange = busy.value
    if (busy.value)
      return
    const read = ++lastRead
    const changesBefore = changes
    reading.value = true
    try {
      const data = await commentsApi.list($fetch, slug, 'all')
      if (read !== lastRead)
        return
      if (changes === changesBefore)
        applyList(data)
      else
        readAfterChange = true
    }
    catch (err) {
      if (read === lastRead)
        loadError.value = describeMutationError(err, 'deck.comments.errors.loadFailed')
    }
    finally {
      if (read === lastRead)
        reading.value = false
    }
    if (readAfterChange && !busy.value)
      await load()
  }

  // The list the page reads as it opens also serves a sidebar opened meanwhile.
  watch(sidebarOpen, (open) => {
    if (open && !reading.value)
      void load()
  })

  watch([options.enabled, options.slug], ([enabled]) => {
    if (enabled) {
      if (import.meta.client)
        void load()
    }
    else {
      lastRead++
      reading.value = false
      threads.value = []
      publishedVersion.value = null
      loadError.value = null
      sidebarOpen.value = false
      stopPinning()
      pendingAnchor.value = null
      selectedThreadId.value = null
    }
  }, { immediate: true })

  watch(options.canComment, (allowed) => {
    if (!allowed) {
      stopPinning()
      pendingAnchor.value = null
    }
  })

  function openSidebar() {
    if (!options.enabled.value)
      return
    sidebarOpen.value = true
    refreshAnchorSlides()
  }

  function closeSidebar() {
    sidebarOpen.value = false
    notice.value = null
    stopPinning()
    dropBlankComment()
    for (const [threadId, text] of replyTexts.value) {
      if (!text.trim())
        writeReply(threadId, null)
    }
    const messages = threads.value.flatMap(thread => thread.messages)
    for (const [messageId, text] of editTexts.value) {
      if (messages.some(message => message.id === messageId && message.body === text))
        writeEdit(messageId, null)
    }
  }

  function toggleSidebar() {
    if (sidebarOpen.value)
      closeSidebar()
    else
      openSidebar()
  }

  function startPinning() {
    if (!options.canComment.value)
      return
    sidebarOpen.value = true
    movingThreadId.value = null
    pinning.value = true
    dropBlankComment()
    error.value = null
    refreshAnchorSlides()
  }

  /** Opens the placement mode on the pin of a thread. */
  function startMoving(threadId: number) {
    startPinning()
    if (!pinning.value)
      return
    movingThreadId.value = threadId
    selectedThreadId.value = threadId
  }

  function cancelPinning() {
    stopPinning()
    dropBlankComment()
  }

  function selectThread(threadId: number | null) {
    selectedThreadId.value = threadId
    if (threadId !== null)
      sidebarOpen.value = true
  }

  function setPendingAnchor(anchor: PendingCommentAnchor) {
    if (!options.canComment.value)
      return
    pendingAnchor.value = anchor
    stopPinning()
    sidebarOpen.value = true
    error.value = null
  }

  /** Closes the form of the new comment, unless it holds a text. */
  function dropBlankComment() {
    if (!newText.value.trim())
      pendingAnchor.value = null
  }

  function cancelNewComment() {
    newText.value = ''
    pendingAnchor.value = null
    stopPinning()
  }

  /** Keeps the text of a reply, or closes its form with `null`. */
  function writeReply(threadId: number, text: string | null) {
    if (text !== null) {
      replyTexts.value.set(threadId, text)
      return
    }
    replyTexts.value.delete(threadId)
    threads.value = withoutGone(threads.value)
  }

  /** Keeps the text of a corrected message, or closes its form with `null`. */
  function writeEdit(messageId: number, text: string | null) {
    if (text !== null) {
      editTexts.value.set(messageId, text)
      return
    }
    editTexts.value.delete(messageId)
    threads.value = withoutGone(threads.value)
  }

  function setClippedThreadIds(ids: Set<number>) {
    clippedThreadIds.value = ids
  }

  function currentSlideAnchor(): PendingCommentAnchor {
    const { h, v } = options.currentIndices.value
    return {
      slideIndexH: h,
      slideIndexV: v,
      slideSlug: ownSlideSlug(h, v) ?? null,
      slideTitle: slideTitleAt(options.slides.value, h, v),
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      frameLabel: null,
      xRatio: null,
      yRatio: null,
    }
  }

  /**
   * Sends a comment or a reply. Without an answer from the instance, the list tells whether it
   * arrived: a second one would be a double.
   */
  async function send<Sent extends { id: number }>(slug: string, request: () => Promise<Sent>, sentIn: (list: CommentThreadDto[]) => Sent[]): Promise<Sent> {
    const before = new Set(sentIn(threads.value).map(({ id }) => id))
    try {
      return await request()
    }
    catch (err) {
      if (!isUnconfirmed(err))
        throw err
      const list = await commentsApi.list($fetch, slug, 'all').catch(() => null)
      if (!list)
        throw new UnconfirmedChange()
      const sent = sentIn(list.threads).find(({ id }) => !before.has(id))
      if (!sent)
        throw err
      // Before a first list, an earlier message with the same text looks like this one.
      if (!publishedVersion.value)
        throw new UnconfirmedChange()
      readAfterChange = true
      return sent
    }
  }

  const isOwnMessage = (message: CommentMessageDto | undefined, body: string) => Boolean(message?.canEdit) && message!.body === body

  async function createThread(anchor: PendingCommentAnchor, body: string): Promise<CommentThreadDto | null> {
    const slug = options.slug.value
    if (!slug || !options.canComment.value || busy.value)
      return null
    startChange()
    try {
      const created = await send(slug, () => commentsApi.createThread($fetch, slug, {
        ...(options.viewerVersionId.value !== null ? { versionId: options.viewerVersionId.value } : {}),
        slideIndexH: anchor.slideIndexH,
        slideIndexV: anchor.slideIndexV,
        slideSlug: anchor.slideSlug,
        slideTitle: anchor.slideTitle,
        ...(anchor.frameIndex !== null && anchor.frameKind && anchor.frameSrc
          ? {
              frameIndex: anchor.frameIndex,
              frameKind: anchor.frameKind,
              frameSrc: anchor.frameSrc,
              ...(anchor.frameLabel ? { frameLabel: anchor.frameLabel } : {}),
            }
          : {}),
        ...(anchor.xRatio !== null && anchor.yRatio !== null
          ? { xRatio: anchor.xRatio, yRatio: anchor.yRatio }
          : {}),
        body,
      }), list => list.filter(({ messages }) => isOwnMessage(messages[0], body)))
      threads.value = [...threads.value, created]
      cancelNewComment()
      selectedThreadId.value = created.id
      if (filter.value === 'resolved')
        filter.value = 'open'
      notice.value = { kind: 'posted', threadId: created.id }
      track('comment-posted', { kind: 'thread', target: anchor.frameKind ?? 'slide' })
      return created
    }
    catch (err) {
      failChange(err, 'deck.comments.errors.createFailed')
      return null
    }
    finally {
      endChange()
    }
  }

  function postReply(slug: string, threadId: number, body: string): Promise<CommentMessageDto> {
    return send(slug, () => commentsApi.reply($fetch, slug, threadId, body), list =>
      list.find(({ id }) => id === threadId)?.messages.filter(message => isOwnMessage(message, body)) ?? [])
  }

  async function replyToThread(threadId: number, body: string): Promise<boolean> {
    const slug = options.slug.value
    const thread = threads.value.find(item => item.id === threadId)
    if (!slug || !thread || !options.canComment.value || busy.value)
      return false
    startChange()
    try {
      const message = await postReply(slug, threadId, body)
      writeReply(threadId, null)
      threads.value = threads.value.map(item =>
        item.id === threadId
          ? { ...item, updatedAt: message.createdAt, messages: [...item.messages, message] }
          : item,
      )
      notice.value = { kind: 'replied', threadId }
      track('comment-posted', { kind: 'reply', target: thread.frameKind ?? 'slide' })
      return true
    }
    catch (err) {
      failChange(err, 'deck.comments.errors.replyFailed', threadId)
      return false
    }
    finally {
      endChange()
    }
  }

  async function replyAndResolveThread(threadId: number, body: string): Promise<boolean> {
    const slug = options.slug.value
    const thread = threads.value.find(item => item.id === threadId)
    if (!slug || !thread || !options.canComment.value || !thread.canResolve || busy.value)
      return false
    startChange()
    let postedReply = false
    try {
      const message = await postReply(slug, threadId, body)
      postedReply = true
      writeReply(threadId, null)
      threads.value = threads.value.map(item =>
        item.id === threadId
          ? { ...item, updatedAt: message.createdAt, messages: [...item.messages, message] }
          : item,
      )
      track('comment-posted', { kind: 'reply', target: thread.frameKind ?? 'slide' })

      const updated = await commentsApi.setStatus($fetch, slug, threadId, 'resolved')
      applyThread(updated)
      notice.value = { kind: 'resolved', threadId }
      track('comment-resolved', { status: 'resolved' })
      return true
    }
    catch (err) {
      failChange(err, 'deck.comments.errors.replyFailed', threadId)
      if (postedReply)
        error.value = t('deck.comments.errors.replyResolveFailed')
      return postedReply
    }
    finally {
      endChange()
    }
  }

  async function moveThread(threadId: number, anchor: PendingCommentAnchor): Promise<boolean> {
    const slug = options.slug.value
    const previous = threads.value.find(item => item.id === threadId)
    if (!slug || !previous || !options.canComment.value || !previous.canResolve || busy.value)
      return false

    const versionId = options.viewerVersionId.value ?? previous.versionId
    const versionNumber = publishedVersion.value?.id === versionId ? publishedVersion.value.number ?? previous.versionNumber : previous.versionNumber
    const optimistic: CommentThreadDto = {
      ...previous,
      versionId,
      versionNumber,
      slideIndexH: anchor.slideIndexH,
      slideIndexV: anchor.slideIndexV,
      slideSlug: anchor.slideSlug,
      slideTitle: anchor.slideTitle,
      frameIndex: anchor.frameIndex,
      frameKind: anchor.frameKind,
      frameSrc: anchor.frameSrc,
      frameLabel: anchor.frameLabel,
      xRatio: anchor.xRatio,
      yRatio: anchor.yRatio,
    }

    stopPinning()
    threads.value = threads.value.map(item => item.id === threadId ? optimistic : item)
    selectedThreadId.value = threadId
    startChange()
    try {
      const updated = await commentsApi.moveThread($fetch, slug, threadId, {
        ...(versionId ? { versionId } : {}),
        anchor: {
          slideIndexH: anchor.slideIndexH,
          slideIndexV: anchor.slideIndexV,
          slideSlug: anchor.slideSlug,
          slideTitle: anchor.slideTitle,
          ...(anchor.frameIndex !== null && anchor.frameKind && anchor.frameSrc
            ? {
                frameIndex: anchor.frameIndex,
                frameKind: anchor.frameKind,
                frameSrc: anchor.frameSrc,
                frameLabel: anchor.frameLabel,
              }
            : {
                frameIndex: null,
                frameKind: null,
                frameSrc: null,
                frameLabel: null,
              }),
          ...(anchor.xRatio !== null && anchor.yRatio !== null
            ? { xRatio: anchor.xRatio, yRatio: anchor.yRatio }
            : { xRatio: null, yRatio: null }),
        },
      })
      applyThread(updated)
      notice.value = { kind: 'moved', threadId }
      return true
    }
    catch (err) {
      threads.value = threads.value.map(item => item.id === threadId ? previous : item)
      failChange(err, 'deck.comments.errors.moveFailed', threadId)
      return false
    }
    finally {
      endChange()
    }
  }

  async function toggleThreadStatus(threadId: number): Promise<boolean> {
    const slug = options.slug.value
    const thread = threads.value.find(item => item.id === threadId)
    if (!slug || !thread || !options.canComment.value || !thread.canResolve || busy.value)
      return false
    const nextStatus: CommentStatus = thread.status === 'open' ? 'resolved' : 'open'
    startChange()
    try {
      const updated = await commentsApi.setStatus($fetch, slug, threadId, nextStatus)
      applyThread(updated)
      notice.value = { kind: nextStatus === 'resolved' ? 'resolved' : 'reopened', threadId }
      track('comment-resolved', { status: nextStatus })
      return true
    }
    catch (err) {
      failChange(err, 'deck.comments.errors.statusFailed', threadId)
      return false
    }
    finally {
      endChange()
    }
  }

  async function editMessage(threadId: number, messageId: number, body: string): Promise<boolean> {
    const slug = options.slug.value
    if (!slug || !options.canComment.value || busy.value)
      return false
    startChange()
    try {
      const updated = await commentsApi.editMessage($fetch, slug, threadId, messageId, body)
      writeEdit(messageId, null)
      threads.value = threads.value.map(item =>
        item.id === threadId
          ? {
              ...item,
              updatedAt: updated.updatedAt,
              messages: item.messages.map(msg => msg.id === messageId ? updated : msg),
            }
          : item,
      )
      notice.value = { kind: 'edited', threadId }
      return true
    }
    catch (err) {
      failChange(err, 'deck.comments.errors.editFailed', threadId)
      return false
    }
    finally {
      endChange()
    }
  }

  async function deleteMessage(threadId: number, messageId: number): Promise<boolean> {
    const slug = options.slug.value
    if (!slug || !options.canComment.value || busy.value)
      return false
    startChange()
    try {
      const result = await commentsApi.deleteMessage($fetch, slug, threadId, messageId)
      editTexts.value.delete(messageId)
      if (result.deletedThread) {
        goneThreadIds.add(threadId)
        goneMessageIds.add(messageId)
        threads.value = withoutGone(threads.value)
        if (selectedThreadId.value === threadId && !threads.value.some(item => item.id === threadId))
          selectedThreadId.value = null
      }
      else {
        threads.value = threads.value.map(item =>
          item.id === threadId
            ? { ...item, messages: item.messages.flatMap(msg => msg.id === messageId ? result.message ?? [] : msg) }
            : item,
        )
      }
      notice.value = { kind: 'deleted', threadId }
      return true
    }
    catch (err) {
      failChange(err, 'deck.comments.errors.deleteFailed', threadId)
      return false
    }
    finally {
      endChange()
    }
  }

  return {
    ownSlideSlug,
    threads,
    newerVersion,
    loading,
    loadError,
    busy,
    error,
    clearError,
    notice,
    filter,
    sidebarOpen,
    pinning,
    movingThreadId,
    selectedThreadId,
    pendingAnchor,
    clippedThreadIds,
    newText,
    replyTexts,
    editTexts,
    writing,
    openCount,
    resolvedCount,
    totalCount,
    placedThreads,
    currentSlideThreads,
    otherSlideThreads,
    orphanedThreads,
    currentSlidePins,
    load,
    refreshAnchorSlides,
    openSidebar,
    closeSidebar,
    toggleSidebar,
    startPinning,
    startMoving,
    cancelPinning,
    selectThread,
    setPendingAnchor,
    cancelNewComment,
    writeReply,
    writeEdit,
    setClippedThreadIds,
    currentSlideAnchor,
    createThread,
    replyToThread,
    replyAndResolveThread,
    moveThread,
    toggleThreadStatus,
    editMessage,
    deleteMessage,
  }
}
