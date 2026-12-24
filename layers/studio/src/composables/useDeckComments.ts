import type {
  CommentAnchorSlide,
  CommentFrameKind,
  CommentStatus,
  CommentThreadDto,
  ResolvedThreadPlacement,
} from '#shared/comments'
import type { Slide } from '@vignettes/nuxt/types'
import { resolveThreadPlacement } from '#shared/comments'
import { getTextContent } from '@vignettes/core/slugify'
import { useSlideIds } from '@vignettes/nuxt/slide-ids'
import { commentsApi } from '../api'
import { requestErrorMessage } from '../utils/request-error'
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
  const currentVersionId = ref<number | null>(null)
  const currentVersionNumber = ref<number | null>(null)
  const loading = ref(false)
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
  const activeVersionId = computed(() => currentVersionId.value ?? options.viewerVersionId.value)
  const currentSlideKey = computed(() => `${options.currentIndices.value.h}/${options.currentIndices.value.v}`)

  const openCount = computed(() => threads.value.filter(thread => thread.status === 'open').length)
  const resolvedCount = computed(() => threads.value.filter(thread => thread.status === 'resolved').length)
  const totalCount = computed(() => threads.value.length)

  const placedThreads = computed<PlacedCommentThread[]>(() => {
    let nextPin = 1
    return threads.value.map((thread) => {
      const placement = resolveThreadPlacement(thread, anchorSlides.value, activeVersionId.value)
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
    const status = errorStatus(err)
    if (status === 401)
      return t('deck.comments.errors.unauthorized')
    if (status === 403)
      return t('deck.comments.errors.forbidden')
    if (status === 409)
      return t('deck.comments.errors.conflict')
    if (status === 429)
      return t('deck.comments.errors.rateLimited')
    return requestErrorMessage(err, t(fallbackKey))
  }

  function clearError() {
    error.value = null
  }

  function startChange() {
    busy.value = true
    error.value = null
    notice.value = null
  }

  function stopPinning() {
    pinning.value = false
    movingThreadId.value = null
  }

  async function load(loadOptions?: { preserveError?: boolean }) {
    const slug = options.slug.value
    if (!import.meta.client || !options.enabled.value || !slug)
      return
    loading.value = true
    if (!loadOptions?.preserveError)
      error.value = null
    try {
      const data = await commentsApi.list($fetch, slug, 'all')
      threads.value = data.threads
      currentVersionId.value = data.currentVersionId
      currentVersionNumber.value = data.currentVersionNumber
    }
    catch (err) {
      error.value = describeMutationError(err, 'deck.comments.errors.loadFailed')
    }
    finally {
      loading.value = false
    }
  }

  watch([options.enabled, options.slug], ([enabled]) => {
    if (enabled) {
      void load()
    }
    else {
      threads.value = []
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
        replyTexts.value.delete(threadId)
    }
    const messages = threads.value.flatMap(thread => thread.messages)
    for (const [messageId, text] of editTexts.value) {
      if (messages.some(message => message.id === messageId && message.body === text))
        editTexts.value.delete(messageId)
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
    if (text === null)
      replyTexts.value.delete(threadId)
    else
      replyTexts.value.set(threadId, text)
  }

  /** Keeps the text of a corrected message, or closes its form with `null`. */
  function writeEdit(messageId: number, text: string | null) {
    if (text === null)
      editTexts.value.delete(messageId)
    else
      editTexts.value.set(messageId, text)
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

  async function createThread(anchor: PendingCommentAnchor, body: string): Promise<CommentThreadDto | null> {
    const slug = options.slug.value
    if (!slug || !options.canComment.value || busy.value)
      return null
    startChange()
    try {
      const created = await commentsApi.createThread($fetch, slug, {
        ...(activeVersionId.value !== null ? { versionId: activeVersionId.value } : {}),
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
      })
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
      error.value = describeMutationError(err, 'deck.comments.errors.createFailed')
      if (errorStatus(err) === 409)
        void load({ preserveError: true })
      return null
    }
    finally {
      busy.value = false
    }
  }

  async function replyToThread(threadId: number, body: string): Promise<boolean> {
    const slug = options.slug.value
    const thread = threads.value.find(item => item.id === threadId)
    if (!slug || !thread || !options.canComment.value || busy.value)
      return false
    startChange()
    try {
      const message = await commentsApi.reply($fetch, slug, threadId, body)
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
      error.value = describeMutationError(err, 'deck.comments.errors.replyFailed')
      if (errorStatus(err) === 409)
        void load({ preserveError: true })
      return false
    }
    finally {
      busy.value = false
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
      const message = await commentsApi.reply($fetch, slug, threadId, body)
      postedReply = true
      writeReply(threadId, null)
      threads.value = threads.value.map(item =>
        item.id === threadId
          ? { ...item, updatedAt: message.createdAt, messages: [...item.messages, message] }
          : item,
      )
      track('comment-posted', { kind: 'reply', target: thread.frameKind ?? 'slide' })

      const updated = await commentsApi.setStatus($fetch, slug, threadId, 'resolved')
      threads.value = threads.value.map(item => item.id === threadId ? updated : item)
      notice.value = { kind: 'resolved', threadId }
      track('comment-resolved', { status: 'resolved' })
      return true
    }
    catch (err) {
      error.value = postedReply
        ? t('deck.comments.errors.replyResolveFailed')
        : describeMutationError(err, 'deck.comments.errors.replyFailed')
      if (errorStatus(err) === 409)
        void load({ preserveError: true })
      return postedReply
    }
    finally {
      busy.value = false
    }
  }

  async function moveThread(threadId: number, anchor: PendingCommentAnchor): Promise<boolean> {
    const slug = options.slug.value
    const previous = threads.value.find(item => item.id === threadId)
    if (!slug || !previous || !options.canComment.value || !previous.canResolve || busy.value)
      return false

    const versionId = currentVersionId.value ?? options.viewerVersionId.value ?? previous.versionId
    const versionNumber = currentVersionNumber.value ?? previous.versionNumber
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
      threads.value = threads.value.map(item => item.id === threadId ? updated : item)
      notice.value = { kind: 'moved', threadId }
      return true
    }
    catch (err) {
      threads.value = threads.value.map(item => item.id === threadId ? previous : item)
      error.value = describeMutationError(err, 'deck.comments.errors.moveFailed')
      return false
    }
    finally {
      busy.value = false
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
      threads.value = threads.value.map(item => item.id === threadId ? updated : item)
      notice.value = { kind: nextStatus === 'resolved' ? 'resolved' : 'reopened', threadId }
      track('comment-resolved', { status: nextStatus })
      return true
    }
    catch (err) {
      error.value = describeMutationError(err, 'deck.comments.errors.statusFailed')
      return false
    }
    finally {
      busy.value = false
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
      error.value = describeMutationError(err, 'deck.comments.errors.editFailed')
      return false
    }
    finally {
      busy.value = false
    }
  }

  async function deleteMessage(threadId: number, messageId: number): Promise<boolean> {
    const slug = options.slug.value
    if (!slug || !options.canComment.value || busy.value)
      return false
    startChange()
    try {
      const result = await commentsApi.deleteMessage($fetch, slug, threadId, messageId)
      if (result.deletedThread) {
        threads.value = threads.value.filter(item => item.id !== threadId)
        if (selectedThreadId.value === threadId)
          selectedThreadId.value = null
      }
      else {
        threads.value = threads.value.map(item =>
          item.id === threadId
            ? { ...item, messages: item.messages.filter(msg => msg.id !== messageId) }
            : item,
        )
      }
      notice.value = { kind: 'deleted', threadId }
      return true
    }
    catch (err) {
      error.value = describeMutationError(err, 'deck.comments.errors.deleteFailed')
      return false
    }
    finally {
      busy.value = false
    }
  }

  return {
    ownSlideSlug,
    threads,
    currentVersionId,
    currentVersionNumber,
    loading,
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
