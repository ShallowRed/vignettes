<script setup lang="ts">
import type { CommentMessageDto, CommentThreadDto } from '#shared/comments'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { CommentFilter, PendingCommentAnchor, PlacedCommentThread } from '../composables/useDeckComments'
import { isClickableFrameSrc } from '#shared/comments'
import { shortDate } from '../utils/short-date'
import DeckCommentForm from './DeckCommentForm.vue'

const props = defineProps<{
  open: boolean
  /** Leaves the deck visible on a narrow window, which the sidebar covers. */
  aside: boolean
  canComment: boolean
  pinning: boolean
  loading: boolean
  busy: boolean
  error: string | null
  filter: CommentFilter
  openCount: number
  resolvedCount: number
  totalCount: number
  currentSlideThreads: PlacedCommentThread[]
  otherSlideThreads: PlacedCommentThread[]
  orphanedThreads: PlacedCommentThread[]
  selectedThreadId: number | null
  pendingAnchor: PendingCommentAnchor | null
  clippedThreadIds: Set<number>
  newText: string
  /** The text of each reply whose form is open, by thread. */
  replyTexts: Map<number, string>
  /** The text of each correction whose form is open, by message. */
  editTexts: Map<number, string>
}>()

const emit = defineEmits<{
  'close': []
  'update:filter': [filter: CommentFilter]
  'startPinning': []
  'cancelPinning': []
  'commentCurrentSlide': []
  'cancelNewComment': []
  'update:newText': [text: string]
  'writeReply': [threadId: number, text: string | null]
  'writeEdit': [messageId: number, text: string | null]
  'clearError': []
  'selectThread': [threadId: number]
  'navigateSlide': [indices: { h: number, v: number }, threadId: number]
  'openFrameLightbox': [frameIndex: number]
  'createThread': [anchor: PendingCommentAnchor, body: string]
  'reply': [threadId: number, body: string]
  'replyAndResolve': [threadId: number, body: string]
  'toggleStatus': [threadId: number]
  'editMessage': [threadId: number, messageId: number, body: string]
  'deleteMessage': [threadId: number, messageId: number]
}>()

const { t, locale } = useI18n()

const confirmingDeleteId = ref<number | null>(null)

watch(() => props.selectedThreadId, (id) => {
  if (id === null)
    return
  nextTick(() => {
    document.querySelector<HTMLElement>(`[data-comment-thread="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  })
})

useFocusAfterWait(() => props.busy)

watch(() => props.open, () => {
  confirmingDeleteId.value = null
})

/**
 * Puts the keyboard in the form a person opens. The list builds a form again when
 * its thread changes section, and leaves the focus where it is.
 */
function focusForm(place: string) {
  nextTick(() => document.querySelector<HTMLElement>(`${place} textarea`)?.focus())
}

watch(() => props.pendingAnchor, (anchor) => {
  if (anchor)
    focusForm('[data-comment-composer]')
})

const hasAnyFiltered = computed(() =>
  props.currentSlideThreads.length > 0
  || props.otherSlideThreads.length > 0
  || props.orphanedThreads.length > 0)

function authorLabel(message: CommentMessageDto): string {
  return message.authorName || message.authorLogin || t('deck.comments.deletedAuthor')
}

function slideLabel(thread: Pick<CommentThreadDto, 'slideTitle' | 'slideIndexH' | 'slideIndexV'>): string {
  if (thread.slideTitle)
    return thread.slideTitle
  const base = t('deck.comments.slideNumber', { index: thread.slideIndexH + 1 })
  return thread.slideIndexV > 0 ? `${base}.${thread.slideIndexV + 1}` : base
}

function anchorSummary(anchor: Pick<PendingCommentAnchor, 'slideTitle' | 'slideIndexH' | 'slideIndexV' | 'frameKind' | 'frameLabel' | 'xRatio'>): string {
  const slide = slideLabel(anchor)
  if (anchor.frameKind === 'iframe')
    return anchor.frameLabel ? `${slide} · ${anchor.frameLabel}` : `${slide} · ${t('deck.comments.targetIframe')}`
  if (anchor.frameKind === 'image')
    return anchor.frameLabel ? `${slide} · ${anchor.frameLabel}` : `${slide} · ${t('deck.comments.targetImage')}`
  return slide
}

function threadTargetKindLabel(thread: CommentThreadDto): string | null {
  if (thread.frameKind === 'iframe')
    return thread.frameLabel || t('deck.comments.targetIframe')
  if (thread.frameKind === 'image')
    return thread.frameLabel || t('deck.comments.targetImage')
  return null
}

function submitPendingThread(body: string) {
  if (!props.pendingAnchor)
    return
  emit('createThread', props.pendingAnchor, body)
}

function openClippedFrame(frameIndex: number | null) {
  if (frameIndex !== null)
    emit('openFrameLightbox', frameIndex)
}

function startReply(threadId: number) {
  emit('writeReply', threadId, '')
  focusForm(`[data-comment-reply="${threadId}"]`)
}

function startEdit(message: CommentMessageDto) {
  confirmingDeleteId.value = null
  if (!props.editTexts.has(message.id))
    emit('writeEdit', message.id, message.body)
}

/** The deletion asked for a message being corrected takes the place of its form. */
function isEditing(message: CommentMessageDto) {
  return props.editTexts.has(message.id) && confirmingDeleteId.value !== message.id
}

/** The menu of a message gives the keyboard back to its button, or to the form of the message being corrected. */
function menuContent(message: CommentMessageDto | undefined) {
  return {
    align: 'end' as const,
    onCloseAutoFocus: (event: Event) => {
      if (!message || !isEditing(message))
        return
      event.preventDefault()
      focusForm(`[data-comment-message="${message.id}"]`)
    },
  }
}

function messageMenuItems(message: CommentMessageDto | undefined): DropdownMenuItem[][] {
  if (!props.canComment || !message)
    return []
  const items: DropdownMenuItem[] = []
  if (message.canEdit) {
    items.push({
      label: t('common.actions.edit'),
      icon: 'i-lucide-pencil',
      onSelect: () => startEdit(message),
    })
  }
  if (message.canDelete) {
    items.push({
      label: t('deck.comments.delete'),
      icon: 'i-lucide-trash-2',
      color: 'error',
      onSelect: () => {
        confirmingDeleteId.value = message.id
      },
    })
  }
  return items.length ? [items] : []
}

function confirmDelete(threadId: number, messageId: number) {
  confirmingDeleteId.value = null
  emit('deleteMessage', threadId, messageId)
}

function onSidebarKeydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

const filters = computed<{ value: CommentFilter, label: string, count: number }[]>(() => [
  { value: 'open', label: t('deck.comments.filterOpen'), count: props.openCount },
  { value: 'resolved', label: t('deck.comments.filterResolved'), count: props.resolvedCount },
  { value: 'all', label: t('deck.comments.filterAll'), count: props.totalCount },
])

const sections = computed(() => [
  { key: 'current', title: t('deck.comments.sectionCurrent'), items: props.currentSlideThreads, clickableSlide: false },
  { key: 'other', title: t('deck.comments.sectionOther'), items: props.otherSlideThreads, clickableSlide: true },
  { key: 'orphaned', title: t('deck.comments.sectionOrphaned'), items: props.orphanedThreads, clickableSlide: false },
].filter(section => section.items.length > 0))
</script>

<template>
  <aside
    v-if="open"
    class="tailwind-app deck-comment-sidebar print:hidden flex flex-col border-l border-default/70 bg-default text-default"
    :class="{ 'is-aside': aside || pinning }"
    :aria-label="t('deck.comments.title')"
    @keydown="onSidebarKeydown"
  >
    <header class="border-b border-default/60 px-4 pt-3 pb-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2">
          <h2 class="truncate text-sm font-semibold text-highlighted">
            {{ t('deck.comments.title') }}
          </h2>
          <span class="text-xs font-medium tabular-nums text-muted">
            {{ openCount }}
          </span>
        </div>
        <div class="flex items-center gap-1">
          <UButton
            v-if="canComment"
            size="xs"
            :color="pinning ? 'neutral' : 'primary'"
            :variant="pinning ? 'soft' : 'solid'"
            :icon="pinning ? 'i-lucide-x' : 'i-lucide-message-square-plus'"
            @click="pinning ? emit('cancelPinning') : emit('startPinning')"
          >
            {{ pinning ? t('deck.comments.pinningActive') : t('deck.comments.pinAction') }}
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-x"
            :aria-label="t('deck.comments.close')"
            @click="emit('close')"
          />
        </div>
      </div>

      <div
        class="mt-2.5 flex items-center gap-1"
        role="tablist"
        :aria-label="t('deck.comments.filterLabel')"
      >
        <button
          v-for="item in filters"
          :key="item.value"
          type="button"
          role="tab"
          :aria-selected="filter === item.value"
          class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          :class="filter === item.value
            ? 'bg-elevated text-highlighted'
            : 'text-muted hover:bg-elevated/50 hover:text-default'"
          @click="emit('update:filter', item.value)"
        >
          <span>{{ item.label }}</span>
          <span class="tabular-nums text-[11px] opacity-70">{{ item.count }}</span>
        </button>
      </div>
    </header>

    <div
      v-if="!canComment"
      class="border-b border-default/60 bg-elevated/50 px-4 py-2 text-xs text-muted"
    >
      {{ t('deck.comments.readOnlyNotice') }}
    </div>

    <div
      v-if="error"
      class="flex items-start justify-between gap-2 border-b border-error/25 bg-error/10 px-4 py-2.5 text-xs text-error"
      role="alert"
    >
      <span>{{ error }}</span>
      <button
        type="button"
        class="shrink-0 rounded p-0.5 hover:bg-error/15"
        :aria-label="t('deck.comments.close')"
        @click="emit('clearError')"
      >
        <UIcon
          name="i-lucide-x"
          class="size-3.5"
        />
      </button>
    </div>

    <div class="flex-1 overflow-y-auto">
      <section
        v-if="pendingAnchor && canComment"
        class="space-y-2 border-b border-default/60 bg-elevated/40 px-4 py-3"
        data-comment-composer
      >
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="flex min-w-0 items-center gap-1.5 font-medium text-highlighted">
            <UIcon
              name="i-lucide-map-pin"
              class="size-3.5 shrink-0 text-primary"
            />
            <span class="truncate">{{ anchorSummary(pendingAnchor) }}</span>
          </span>
        </div>
        <DeckCommentForm
          :model-value="newText"
          :placeholder="t('deck.comments.newPlaceholder')"
          :submit-label="t('deck.comments.post')"
          :cancel-label="t('common.actions.cancel')"
          :busy="busy"
          @update:model-value="text => emit('update:newText', text)"
          @submit="submitPendingThread"
          @cancel="emit('cancelNewComment')"
        />
      </section>

      <div
        v-if="loading && !hasAnyFiltered"
        class="px-4 py-10 text-center text-xs text-muted"
      >
        {{ t('deck.comments.loading') }}
      </div>

      <div
        v-else-if="!hasAnyFiltered && !pendingAnchor"
        class="space-y-3 px-4 py-10 text-center"
      >
        <p class="text-sm text-muted">
          {{ filter === 'resolved' ? t('deck.comments.emptyResolved') : t('deck.comments.emptyOpen') }}
        </p>
        <div
          v-if="canComment && filter !== 'resolved'"
          class="flex flex-wrap items-center justify-center gap-2"
        >
          <UButton
            size="xs"
            color="primary"
            icon="i-lucide-message-square-plus"
            @click="emit('startPinning')"
          >
            {{ t('deck.comments.pinAction') }}
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="soft"
            @click="emit('commentCurrentSlide')"
          >
            {{ t('deck.comments.commentSlide') }}
          </UButton>
        </div>
      </div>

      <section
        v-for="section in sections"
        :key="section.key"
        class="pt-3 first:pt-2"
      >
        <h3 class="px-4 pb-1.5 text-xs font-medium text-dimmed">
          {{ section.title }}
        </h3>

        <div class="divide-y divide-default/50">
          <article
            v-for="item in section.items"
            :key="item.thread.id"
            :data-comment-thread="item.thread.id"
            class="group space-y-2.5 px-4 py-3 transition-colors"
            :class="selectedThreadId === item.thread.id
              ? 'bg-elevated/60'
              : 'hover:bg-elevated/30'"
            @click="section.clickableSlide && item.targetIndices
              ? emit('navigateSlide', item.targetIndices, item.thread.id)
              : emit('selectThread', item.thread.id)"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                <span
                  v-if="item.pinNumber !== null"
                  class="inline-flex size-5 shrink-0 items-center justify-center rounded-full rounded-bl-xs text-[11px] font-semibold tabular-nums text-white"
                  :class="item.thread.status === 'resolved' ? 'bg-slate-500' : 'bg-primary'"
                >
                  {{ item.pinNumber }}
                </span>
                <button
                  v-if="section.clickableSlide && item.targetIndices"
                  type="button"
                  class="truncate text-left text-xs font-medium text-highlighted hover:underline"
                  @click.stop="emit('navigateSlide', item.targetIndices, item.thread.id)"
                >
                  {{ slideLabel(item.thread) }}
                </button>
                <span
                  v-else
                  class="truncate text-xs font-medium text-highlighted"
                >
                  {{ threadTargetKindLabel(item.thread) || slideLabel(item.thread) }}
                </span>
                <span
                  v-if="item.placement.staleVersion"
                  class="rounded bg-elevated px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted"
                  :title="t('deck.comments.versionBadgeTitle', { version: item.thread.versionNumber })"
                >
                  v{{ item.thread.versionNumber }}
                </span>
                <span
                  v-if="item.thread.status === 'resolved'"
                  class="rounded bg-elevated px-1.5 py-0.5 text-[11px] text-muted"
                >
                  {{ t('deck.comments.statusResolved') }}
                </span>
              </div>

              <div
                v-if="canComment && (item.thread.canResolve || messageMenuItems(item.thread.messages[0]).length)"
                class="flex shrink-0 items-center gap-0.5"
                @click.stop
              >
                <UButton
                  v-if="item.thread.canResolve"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  class="text-dimmed hover:text-highlighted"
                  :icon="item.thread.status === 'resolved' ? 'i-lucide-rotate-ccw' : 'i-lucide-check'"
                  :aria-label="item.thread.status === 'resolved' ? t('deck.comments.reopen') : t('deck.comments.resolve')"
                  :title="item.thread.status === 'resolved' ? t('deck.comments.reopen') : t('deck.comments.resolve')"
                  :disabled="busy"
                  @click="emit('toggleStatus', item.thread.id)"
                />
                <UDropdownMenu
                  v-if="messageMenuItems(item.thread.messages[0]).length"
                  :items="messageMenuItems(item.thread.messages[0])"
                  :content="menuContent(item.thread.messages[0])"
                >
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    class="text-dimmed hover:text-highlighted data-[state=open]:text-highlighted"
                    icon="i-lucide-ellipsis"
                    :aria-label="t('deck.comments.moreActions')"
                    :disabled="busy"
                  />
                </UDropdownMenu>
              </div>
            </div>

            <div
              v-if="clippedThreadIds.has(item.thread.id) && item.placement.matchedFrameIndex !== null"
              class="flex items-center justify-between gap-2 rounded-md bg-elevated/70 px-2.5 py-1.5 text-xs text-muted"
            >
              <span>{{ t('deck.comments.clippedPin') }}</span>
              <button
                type="button"
                class="shrink-0 font-medium text-primary hover:underline"
                @click.stop="openClippedFrame(item.placement.matchedFrameIndex)"
              >
                {{ t('deck.comments.openFullscreen') }}
              </button>
            </div>

            <div
              v-else-if="item.placement.pinState === 'detached' && isClickableFrameSrc(item.thread.frameSrc)"
              class="flex items-center justify-between gap-2 rounded-md bg-elevated/70 px-2.5 py-1.5 text-xs text-muted"
            >
              <span>{{ t('deck.comments.detachedPin') }}</span>
              <a
                :href="item.thread.frameSrc"
                target="_blank"
                rel="noopener noreferrer"
                class="shrink-0 font-medium text-primary hover:underline"
                @click.stop
              >
                {{ t('deck.comments.viewOriginalCapture') }}
              </a>
            </div>

            <ol class="space-y-2.5">
              <li
                v-for="(message, index) in item.thread.messages"
                :key="message.id"
                :data-comment-message="message.id"
                class="group/msg space-y-1"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <UAvatar
                      :src="message.authorAvatarUrl ?? undefined"
                      :alt="authorLabel(message)"
                      size="2xs"
                    />
                    <span class="truncate text-xs font-medium text-highlighted">
                      {{ authorLabel(message) }}
                    </span>
                    <time
                      :datetime="message.createdAt"
                      class="shrink-0 text-[11px] text-dimmed"
                    >
                      {{ shortDate(message.createdAt, locale) }}
                    </time>
                    <span
                      v-if="message.editedAt"
                      class="shrink-0 text-[11px] text-dimmed"
                    >
                      ({{ t('deck.comments.edited') }})
                    </span>
                  </div>

                  <div
                    v-if="index > 0 && messageMenuItems(message).length"
                    class="shrink-0"
                    @click.stop
                  >
                    <UDropdownMenu
                      :items="messageMenuItems(message)"
                      :content="menuContent(message)"
                    >
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        class="text-dimmed opacity-0 transition-opacity hover:text-highlighted group-hover/msg:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 data-[state=open]:text-highlighted [@media(hover:none)]:opacity-100"
                        icon="i-lucide-ellipsis"
                        :aria-label="t('deck.comments.moreActions')"
                        :disabled="busy"
                      />
                    </UDropdownMenu>
                  </div>
                </div>

                <DeckCommentForm
                  v-if="isEditing(message)"
                  :model-value="editTexts.get(message.id)!"
                  :placeholder="t('deck.comments.editPlaceholder')"
                  :submit-label="t('common.actions.save')"
                  :cancel-label="t('common.actions.cancel')"
                  :busy="busy"
                  :rows="2"
                  @click.stop
                  @update:model-value="text => emit('writeEdit', message.id, text)"
                  @submit="body => emit('editMessage', item.thread.id, message.id, body)"
                  @cancel="emit('writeEdit', message.id, null)"
                />
                <p
                  v-else
                  class="whitespace-pre-wrap break-words pl-6.5 text-sm leading-snug text-default"
                >
                  {{ message.body }}
                </p>

                <div
                  v-if="confirmingDeleteId === message.id"
                  class="flex items-center justify-end gap-1.5 pl-6.5 pt-1"
                  @click.stop
                >
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    @click="confirmingDeleteId = null"
                  >
                    {{ t('common.actions.cancel') }}
                  </UButton>
                  <UButton
                    size="xs"
                    color="error"
                    variant="soft"
                    :disabled="busy"
                    @click="confirmDelete(item.thread.id, message.id)"
                  >
                    {{ t('deck.comments.delete') }}
                  </UButton>
                </div>
              </li>
            </ol>

            <div
              v-if="canComment"
              :data-comment-reply="item.thread.id"
              class="pt-0.5"
              @click.stop
            >
              <DeckCommentForm
                v-if="replyTexts.has(item.thread.id)"
                :model-value="replyTexts.get(item.thread.id)!"
                :placeholder="t('deck.comments.replyPlaceholder')"
                :submit-label="t('deck.comments.reply')"
                :secondary-submit-label="item.thread.canResolve && item.thread.status === 'open' ? t('deck.comments.replyAndResolve') : undefined"
                :cancel-label="t('common.actions.cancel')"
                :busy="busy"
                :rows="2"
                @update:model-value="text => emit('writeReply', item.thread.id, text)"
                @submit="body => emit('reply', item.thread.id, body)"
                @submit-secondary="body => emit('replyAndResolve', item.thread.id, body)"
                @cancel="emit('writeReply', item.thread.id, null)"
              />
              <button
                v-else
                type="button"
                class="pl-6.5 text-xs font-medium text-muted hover:text-highlighted"
                @click="startReply(item.thread.id)"
              >
                {{ t('deck.comments.reply') }}
              </button>
            </div>
          </article>
        </div>
      </section>
    </div>

    <footer
      v-if="canComment && hasAnyFiltered && !pendingAnchor"
      class="border-t border-default/60 px-4 py-2"
    >
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        class="w-full justify-center text-muted hover:text-highlighted"
        icon="i-lucide-message-square-plus"
        @click="emit('commentCurrentSlide')"
      >
        {{ t('deck.comments.commentSlide') }}
      </UButton>
    </footer>
  </aside>
</template>

<style scoped>
.deck-comment-sidebar {
  width: 360px;
  flex: none;
  height: 100%;
  z-index: 45;
}

@media (max-width: 767px) {
  .deck-comment-sidebar {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100dvh;
    z-index: 60;
    border-left: 0;
  }

  .deck-comment-sidebar.is-aside {
    display: none;
  }
}
</style>
