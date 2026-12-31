<script setup lang="ts">
import type { DeckVariant } from '#shared/presentations'
import type { PresentationData } from '@vignettes/nuxt/types'
import type { RevealApi } from 'reveal.js'
import type { PendingCommentAnchor, PlacedCommentThread } from '../composables/useDeckComments'
import { deckPath, parsedTitleSlide, titleSlidePreview } from '#shared/presentations'
import { inPrintView, inSpeakerViewFrame } from '@vignettes/core/render'
import { deckThemeName, resolveThemeName } from '@vignettes/core/theme'
import { labelRevealArrows } from '@vignettes/editor/reveal-arrows'
import { useDeckComments } from '../composables/useDeckComments'
import { useStudioEvent } from '../composables/useStudioEvent'
import { deckViewCounts, trackDeckView } from '../utils/page-view'

// A deck as the studio shows it: the Reveal presentation with the other
// variants of its family the visitor may open, the commands of whoever may edit
// it (editing the current slide, the draft, the folder), the report of the deck
// for anyone else, the sign-in of a visitor without a session, the draft
// banner, and the presentation comments.
const props = defineProps<{
  slug?: string
  presentationData: PresentationData
  /** The working draft, previewed the way it will be published. */
  draft?: boolean
}>()

const { t } = useI18n()
const { loginAddress } = useSpaceAddress()
const route = useRoute()
const { loggedIn } = useAppSession()
const requestSearch = useRequestURL().search
// The speaker view shows the deck in frames and sends its keys to them, so these
// frames get neither the draft banner nor the E key of the editor.
const speakerViewFrame = inSpeakerViewFrame(requestSearch)
const isPrintMode = inPrintView(requestSearch)
const draftBanner = computed(() => props.draft && !speakerViewFrame)

useHead({ title: () => props.presentationData.metadata.title || props.slug })

// A link to the deck shows its title slide. The page reaches this component only
// with a deck its visitor may read, so a closed deck keeps the image of the studio.
const { metadata, slides } = props.presentationData
// The PowerPoint export, on trial: the presentation offers its command when it receives the deck.
const pptxExport = useTrial('pptx-export')
const { background: _, ...titleSlide } = titleSlidePreview(parsedTitleSlide(slides, metadata.backgrounds), resolveThemeName(deckThemeName(metadata)))
const deckTitle = metadata.title || titleSlide.title || props.slug
useSeoMeta({ ogTitle: deckTitle, description: titleSlide.subtitle, ogDescription: titleSlide.subtitle })
defineOgImage('Deck', { ...titleSlide, title: titleSlide.title ?? deckTitle })

const { data: viewer } = useDeckViewer(props.slug)

// A navigation in the page reaches this component before the viewer route answers.
const { umami } = useRuntimeConfig().public
const { track } = useStudioEvent()
onMounted(() => {
  let counted = false
  watch(() => viewer.value.publicDeck, (publicDeck) => {
    if (counted || !deckViewCounts({ publicDeck, draft: Boolean(props.draft), speakerViewFrame, search: location.search }))
      return
    counted = true
    trackDeckView(umami, deckTitle ?? '')
  }, { immediate: true })
})

// The family shows only when there is somewhere else to go.
const variants = computed(() => (viewer.value.variants?.length ?? 0) > 1 ? viewer.value.variants! : [])
const variantHref = (variant: DeckVariant) => `${deckPath({ slug: variant.slug, alias: variant.alias ?? undefined })}${props.draft ? '?draft' : ''}`

const stageRef = useTemplateRef<HTMLElement>('stage')
const commentLayerRef = useTemplateRef<{ recompute: () => void, openFrameLightbox: (frameIndex: number) => void }>('commentLayer')

const reveal = shallowRef<RevealApi | null>(null)
const revealRoot = shallowRef<HTMLElement | null>(null)
const indices = ref({ h: 0, v: 0 })
const draggingPin = ref(false)
// On a narrow window, the sidebar covers the deck: it steps aside for the place of
// one of its threads on the slide, or for the capture that thread enlarges.
const sidebarAside = ref<'place' | 'capture' | null>(null)
const narrow = ref(false)
onMounted(() => {
  const query = window.matchMedia('(max-width: 767px)')
  const read = () => narrow.value = query.matches
  read()
  query.addEventListener('change', read)
  onBeforeUnmount(() => query.removeEventListener('change', read))
})

const commentsEnabled = computed(() =>
  Boolean(props.slug) && !props.draft && !speakerViewFrame && !isPrintMode && viewer.value.canReadComments)
const canComment = computed(() => commentsEnabled.value && viewer.value.canComment)

const comments = useDeckComments({
  slug: computed(() => props.slug),
  slides: computed(() => props.presentationData.slides),
  enabled: commentsEnabled,
  canComment,
  viewerVersionId: computed(() => viewer.value.versionId),
  currentIndices: indices,
  revealRoot,
})

function onReady(instance: RevealApi) {
  reveal.value = instance
  revealRoot.value = instance.getRevealElement()
  labelRevealArrows(instance, t)
  indices.value = instance.getIndices()
  comments.refreshAnchorSlides()
  instance.on('slidechanged', (event: { indexh: number, indexv: number }) => {
    indices.value = { h: event.indexh, v: event.indexv }
  })
}

const slideHash = computed(() => `#/${indices.value.h}/${indices.value.v}`)
const editHref = computed(() => `/edit/${props.slug}?slide=${indices.value.h}/${indices.value.v}`)
const draftHref = computed(() => `/slides/${props.slug}${props.draft ? '' : '?draft'}${slideHash.value}`)
// The page address without its query and its fragment, which may hold a draft or a token.
const legal = useLegalPages()
const { origin: pageOrigin } = useRequestURL()
const reportHref = computed(() => legal.value && !viewer.value.canEdit && !props.draft
  ? `${legal.value.report}#${encodeURIComponent(`${pageOrigin}${route.path}`)}`
  : undefined)
const folderHref = computed(() => viewer.value.project ? `/projects/${viewer.value.project}` : '/')
// A visitor whose session ended sees the deck without the editing commands;
// the sign-in link brings them back to this slide.
const signInHref = computed(() => loginAddress(`${route.path}${slideHash.value}`))

watch([reveal, () => viewer.value.canEdit], ([instance, canEdit]) => {
  if (instance && canEdit && !speakerViewFrame)
    instance.addKeyBinding({ keyCode: 69, key: 'E', description: t('auth.viewer.editSlideShortcut') }, () => navigateTo(editHref.value))
})

watch([reveal, commentsEnabled], ([instance, enabled]) => {
  if (!instance || !enabled)
    return
  instance.addKeyBinding({ keyCode: 67, key: 'C', description: t('deck.comments.shortcut') }, () => comments.toggleSidebar())
})

const sidebarShown = computed(() =>
  comments.sidebarOpen.value && !(narrow.value && (comments.pinning.value || sidebarAside.value !== null)))
const shownThread = computed(() => sidebarAside.value === 'place'
  ? comments.placedThreads.value.find(({ thread }) => thread.id === comments.selectedThreadId.value) ?? null
  : null)

/** The command that opened the comments from the keyboard, which takes the focus back when they close. */
let opener: HTMLElement | null = null

/** The commands of the deck fold when they lose the focus: their button opens them again. */
async function focusCommand(command: HTMLElement) {
  command.closest('[role="toolbar"]')?.querySelector<HTMLElement>('button[aria-expanded]')?.focus()
  await nextTick()
  command.focus()
}

watch(() => comments.sidebarOpen.value, (open) => {
  const { activeElement } = document
  if (open) {
    opener = activeElement instanceof HTMLElement && activeElement.matches('button:focus-visible') ? activeElement : null
  }
  else if (opener && activeElement?.closest('.deck-comment-sidebar')) {
    void nextTick(() => opener && focusCommand(opener))
  }
  sidebarAside.value = null
  nextTick(() => {
    if (!reveal.value?.isScrollView?.())
      reveal.value?.layout()
    commentLayerRef.value?.recompute()
  })
})

function showThread({ thread, targetIndices }: PlacedCommentThread) {
  if (targetIndices) {
    const { h, v } = indices.value
    if (targetIndices.h !== h || targetIndices.v !== v || reveal.value?.isScrollView())
      reveal.value?.slide(targetIndices.h, targetIndices.v)
    sidebarAside.value = 'place'
  }
  comments.selectThread(thread.id)
}

function startMovingPin(item: PlacedCommentThread) {
  showThread(item)
  comments.startMoving(item.thread.id)
}

async function movePin(threadId: number, anchor: PendingCommentAnchor) {
  // The sidebar says why a move failed.
  if (!await comments.moveThread(threadId, anchor))
    sidebarAside.value = null
}

function pickAnchor(anchor: PendingCommentAnchor) {
  const moving = comments.movingThreadId.value
  if (moving === null)
    comments.setPendingAnchor(anchor)
  else
    void movePin(moving, anchor)
}

function startPinning() {
  sidebarAside.value = null
  comments.startPinning()
}

async function openFrameLightbox(frameIndex: number) {
  sidebarAside.value = 'capture'
  // The lightbox takes the focus once the deck is within reach again.
  await nextTick()
  commentLayerRef.value?.openFrameLightbox(frameIndex)
}

function onSlideShown(shown: { h: number, v: number }) {
  indices.value = shown
  if (sidebarAside.value === 'capture')
    sidebarAside.value = null
}

function selectPin(threadId: number) {
  sidebarAside.value = null
  comments.selectThread(threadId)
}

function reloadPage() {
  location.reload()
}

onMounted(() => {
  // A page left open shows what the others wrote meanwhile.
  const read = () => {
    if (!document.hidden)
      void comments.load()
  }
  document.addEventListener('visibilitychange', read)
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', read))
})

function commentCurrentSlide() {
  comments.setPendingAnchor(comments.currentSlideAnchor())
}
</script>

<template>
  <div
    class="studio-deck-shell"
    :class="{
      'is-print-mode': isPrintMode,
      'has-comment-sidebar': commentsEnabled && comments.sidebarOpen.value,
      'is-comment-pinning': commentsEnabled && comments.pinning.value,
      'is-comment-dragging': draggingPin,
    }"
  >
    <div
      v-if="draftBanner"
      class="tailwind-app fixed top-0 inset-x-0 z-50 flex h-(--draft-banner-height) items-center justify-center gap-3 whitespace-nowrap bg-warning px-4 text-sm text-white print:hidden"
    >
      <UIcon
        name="i-lucide-eye"
        class="size-4 shrink-0 max-sm:hidden"
      />
      <span class="truncate">{{ t('auth.viewer.draftBanner') }}</span>
      <NuxtLink
        :to="`/edit/${slug}`"
        class="shrink-0 underline"
      >
        {{ t('auth.viewer.openEditor') }}
      </NuxtLink>
    </div>
    <div
      ref="stage"
      class="studio-deck-stage"
      :inert="narrow && sidebarShown"
    >
      <RevealPresentation
        :class="{ 'has-draft-banner': draftBanner }"
        :theme="presentationData.metadata.theme"
        :config="presentationData.metadata.reveal"
        :lang="presentationData.metadata.lang"
        :code="presentationData.metadata.code"
        :deck="pptxExport ? presentationData : undefined"
        @ready="onReady"
        @exported="format => track('deck-exported', { format })"
      >
        <RevealSlides :presentation-data="presentationData" />
        <template
          v-if="viewer.canEdit || variants.length || commentsEnabled"
          #controls-before
        >
          <span
            v-if="variants.length"
            class="deck-variants"
            role="group"
            :aria-label="t('auth.viewer.variants')"
          >
            <template
              v-for="variant in variants"
              :key="variant.slug"
            >
              <span
                v-if="variant.slug === slug"
                class="deck-variants__current"
                aria-current="page"
              >{{ variant.variantLabel }}</span>
              <DeckControlButton
                v-else
                :label="variant.title"
                :to="variantHref(variant)"
              >
                <span class="deck-variants__label">{{ variant.variantLabel }}</span>
              </DeckControlButton>
            </template>
          </span>
          <DeckControlButton
            v-if="commentsEnabled"
            :label="comments.openCount.value ? t('deck.comments.openTitle', comments.openCount.value) : t('deck.comments.title')"
            shortcut="C"
            :pressed="comments.sidebarOpen.value"
            :badge="comments.openCount.value > 0"
            @click="comments.toggleSidebar()"
          >
            <UIcon name="i-lucide-message-square" />
          </DeckControlButton>
          <DeckControlButton
            v-if="viewer.canEdit"
            :label="t('common.actions.edit')"
            shortcut="E"
            :to="editHref"
            primary
          >
            <UIcon name="i-lucide-pencil" />
          </DeckControlButton>
          <!-- A deck never published has no other version to open. -->
          <DeckControlButton
            v-if="viewer.canEdit && !(draft && viewer.published === false)"
            :label="draft ? t('auth.viewer.viewPublished') : viewer.unpublishedChanges ? t('auth.viewer.viewChangedDraft') : t('auth.viewer.viewDraft')"
            :to="draftHref"
            :badge="!draft && viewer.unpublishedChanges"
          >
            <UIcon :name="draft ? 'i-lucide-eye' : 'i-lucide-file-pen-line'" />
          </DeckControlButton>
        </template>
        <template
          v-if="viewer.canEdit || reportHref || !(loggedIn || viewer.signedIn)"
          #controls-after
        >
          <DeckControlButton
            v-if="viewer.canEdit"
            :label="t('auth.viewer.backToFolder')"
            :to="folderHref"
          >
            <UIcon name="i-lucide-folder-open" />
          </DeckControlButton>
          <DeckControlButton
            v-if="reportHref"
            :label="t('auth.viewer.report')"
            :to="reportHref"
            new-tab
          >
            <UIcon name="i-lucide-flag" />
          </DeckControlButton>
          <DeckControlButton
            v-if="!viewer.canEdit && !(loggedIn || viewer.signedIn)"
            :label="t('common.actions.signIn')"
            :to="signInHref"
            labelled
          >
            <UIcon name="i-lucide-log-in" />
          </DeckControlButton>
        </template>
      </RevealPresentation>

      <DeckCommentLayer
        v-if="commentsEnabled"
        ref="commentLayer"
        :reveal="reveal"
        :reveal-root="revealRoot"
        :stage-root="stageRef"
        :slides="presentationData.slides"
        :own-slide-slug="comments.ownSlideSlug"
        :visible="comments.sidebarOpen.value || comments.pinning.value"
        :pinning="comments.pinning.value"
        :moving-thread-id="comments.movingThreadId.value"
        :shown-thread="shownThread"
        :sidebar-shown="sidebarShown"
        :can-comment="canComment"
        :pins="comments.currentSlidePins.value"
        :selected-thread-id="comments.selectedThreadId.value"
        :pending-anchor="comments.pendingAnchor.value"
        :current-indices="indices"
        @select-thread="selectPin"
        @slide-shown="onSlideShown"
        @pick-anchor="pickAnchor"
        @move-pin="movePin"
        @start-pinning="startPinning"
        @open-sidebar="sidebarAside = null"
        @dragging-change="draggingPin = $event"
        @comment-slide="commentCurrentSlide"
        @cancel-pinning="comments.cancelPinning"
        @clipped-change="comments.setClippedThreadIds"
        @dom-layout-change="comments.refreshAnchorSlides"
      />
    </div>

    <!-- Outside the sidebar, which a narrow window hides while a pin moves. -->
    <p
      v-if="commentsEnabled"
      class="tailwind-app sr-only"
      role="status"
      data-comment-notice
    >
      {{ comments.notice.value ? t(`deck.comments.notices.${comments.notice.value.kind}`) : '' }}
    </p>
    <DeckCommentSidebar
      v-if="commentsEnabled"
      :open="comments.sidebarOpen.value"
      :shown="sidebarShown"
      :can-comment="canComment"
      :pinning="comments.pinning.value"
      :loading="comments.loading.value"
      :load-error="comments.loadError.value"
      :newer-version="comments.newerVersion.value"
      :busy="comments.busy.value"
      :error="comments.error.value"
      :notice="comments.notice.value"
      :filter="comments.filter.value"
      :open-count="comments.openCount.value"
      :resolved-count="comments.resolvedCount.value"
      :total-count="comments.totalCount.value"
      :current-slide-threads="comments.currentSlideThreads.value"
      :other-slide-threads="comments.otherSlideThreads.value"
      :orphaned-threads="comments.orphanedThreads.value"
      :selected-thread-id="comments.selectedThreadId.value"
      :pending-anchor="comments.pendingAnchor.value"
      :clipped-thread-ids="comments.clippedThreadIds.value"
      :new-text="comments.newText.value"
      :reply-texts="comments.replyTexts.value"
      :edit-texts="comments.editTexts.value"
      :writing="comments.writing.value"
      @close="comments.closeSidebar()"
      @retry="comments.load()"
      @reload="reloadPage"
      @update:filter="value => comments.filter.value = value"
      @start-pinning="startPinning"
      @cancel-pinning="comments.cancelPinning()"
      @comment-current-slide="commentCurrentSlide"
      @cancel-new-comment="comments.cancelNewComment()"
      @update:new-text="text => comments.newText.value = text"
      @write-reply="comments.writeReply"
      @write-edit="comments.writeEdit"
      @clear-error="comments.clearError()"
      @select-thread="showThread"
      @move-pin="startMovingPin"
      @open-frame-lightbox="openFrameLightbox"
      @create-thread="comments.createThread"
      @reply="comments.replyToThread"
      @reply-and-resolve="comments.replyAndResolveThread"
      @toggle-status="comments.toggleThreadStatus"
      @edit-message="comments.editMessage"
      @delete-message="comments.deleteMessage"
    />
  </div>
</template>

<style scoped>
.studio-deck-shell {
  --draft-banner-height: 2rem;
  display: flex;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.studio-deck-shell.is-print-mode {
  display: block;
  height: auto;
  overflow: visible;
}

.studio-deck-stage {
  --vignettes-deck-height: 100%;
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  height: 100%;
}

/* The lightbox of Reveal and its pins stay under the sidebar, which covers a narrow window. */
.has-comment-sidebar .studio-deck-stage {
  isolation: isolate;
}

.studio-deck-shell.is-print-mode .studio-deck-stage {
  --vignettes-deck-height: auto;
  height: auto;
}

/* The draft banner takes the top of the window, so the commands and the lightbox sit below it. */
.has-draft-banner :deep(.deck-controls) {
  top: calc(var(--draft-banner-height) + 12px);
}

.has-draft-banner :deep(.r-overlay) {
  top: var(--draft-banner-height);
}

@media (min-width: 768px) {
  .has-comment-sidebar :deep(.deck-controls) {
    --deck-controls-end: calc(360px + 12px);
  }
}

/* A click anywhere on the slide places the pin, so its links and its enlargeable
   images give up the cursor that Reveal and the theme set on them. */
.is-comment-pinning :deep(.reveal .backgrounds),
.is-comment-pinning :deep(.reveal .slides),
.is-comment-pinning :deep(.reveal .slides *),
.is-comment-pinning :deep(.r-overlay-content img) {
  cursor: crosshair !important;
}

/* On a narrow window, the banner of the placement mode takes the place of the commands. */
@media (max-width: 767px) {
  .is-comment-pinning :deep(.deck-controls) {
    display: none;
  }
}

.is-comment-dragging {
  user-select: none;
}

.is-comment-pinning :deep(.reveal .slides iframe),
.is-comment-dragging :deep(.reveal .slides iframe) {
  pointer-events: none !important;
}

@media print {
  .studio-deck-shell {
    display: block;
    height: auto;
    overflow: visible;
  }
}
</style>

<style scoped>
.deck-variants {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  box-sizing: border-box;
  margin-right: 6px;
  padding-right: 8px;
  border-right: 1px solid rgba(255, 255, 255, 0.2);
}

.deck-variants__current,
.deck-variants__label {
  font: 600 13px/36px system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

/* Once the bar has its width, the variants wrap in it as its commands do, and a
   name wider than the window ends in an ellipsis. */
.deck-controls.is-settled .deck-variants {
  flex-wrap: wrap;
  max-width: 100%;
}

.deck-variants__current,
.deck-variants :deep(.deck-control) {
  max-width: 100%;
}

.deck-variants__current,
.deck-variants__label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.deck-variants__current {
  box-sizing: border-box;
  height: 36px;
  padding: 0 8px;
  color: #16161a;
  background: #fff;
  border-radius: 7px;
}
</style>
