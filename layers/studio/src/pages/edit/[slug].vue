<script setup lang="ts">
import type { PresentationListItem } from '#shared/presentations'
import type { Project } from '#shared/projects'
import type { StudioPanel } from '#shared/telemetry/events'
/**
 * The edit page of a deck: it loads the draft, saves and publishes it, and shows
 * the editor in a frame of the deck origin (`/editor-frame`), which opens it as a
 * shared draft unless `?solo`. The page holds the session of the person; the
 * frame draws the text, which another person may have written.
 *
 * The pane loads DRAFT-first (`?draft`): the editor must show what "Enregistrer"
 * saved, not the published version. Saving persists the draft through
 * `PUT /api/presentations/:slug`; publishing stays a separate explicit act.
 * Markdown stays the source of truth.
 */
import type { Ref } from 'vue'
import { FIRST_SPACE } from '#shared/spaces'
import { useQuery, useQueryCache } from '@pinia/colada'
import { deckApi } from '../../api'
import { useDeckLinks } from '../../composables/useDeckLinks'
import { useDeckPublication } from '../../composables/useDeckPublication'
import { useDraftIndicator } from '../../composables/useDraftIndicator'
import { useEditorFrame } from '../../composables/useEditorFrame'
import { useFrameAnswers } from '../../composables/useFrameAnswers'
import { useSnapshotCapture } from '../../composables/useSnapshotCapture'
import { useSourceWidthPreference } from '../../composables/useSourceWidthPreference'
import { useStudioEvent } from '../../composables/useStudioEvent'
import { useUiTheme } from '../../composables/useUiTheme'
import { presentationsQuery, projectsQuery } from '../../queries'

const { t, locale } = useI18n()
const { loginAddress, pageAddress } = useSpaceAddress()

definePageMeta({ layout: false })

const route = useRoute()
const slug = route.params.slug as string
// Real-time collaboration is the default: every writer of a deck edits the same
// CRDT document. `?solo` opts out: a plain CodeMirror editor with explicit,
// conflict-checked saves.
const soloRequested = computed(() => 'solo' in route.query)

const toast = useToast()

const raw = ref('')
const deckTitle = ref<string | undefined>(undefined)
useHead({ title: () => t('editor.page.pageTitle', { title: deckTitle.value || slug }) })
const deckStatus = ref<string>('private')
const loadErrorStatus = ref<number | null>(null)
const loadError = computed(() => loadErrorStatus.value !== null)

/**
 * The screen for a deck that did not load, chosen by status: an expired session
 * is sent to sign in and back, a reader who may open the deck is sent to it, a
 * deck that is absent or closed to this account says so in one text, and any
 * other failure says that the load failed.
 */
const refusal = computed(() => {
  switch (loadErrorStatus.value) {
    case 401:
      return { icon: 'i-lucide-lock', title: t('editor.page.signInTitle'), description: t('editor.page.signInMessage'), actions: [{ label: t('common.actions.signIn'), icon: 'i-lucide-log-in', to: loginAddress(`/edit/${slug}`) }] }
    case 403:
      return { icon: 'i-lucide-eye', title: t('editor.page.readOnlyTitle'), description: t('editor.page.readOnlyMessage'), actions: [{ label: t('editor.page.openDeck'), icon: 'i-lucide-play', to: `/slides/${slug}` }] }
    case 404:
      return { icon: 'i-lucide-file-question', title: t('editor.page.notFoundTitle'), description: t('editor.page.notFoundMessage') }
    default:
      return { icon: 'i-lucide-triangle-alert', title: t('editor.page.failedTitle'), description: t('editor.page.failedMessage') }
  }
})

// Load the working draft (falls back to the published version).
// useRequestFetch: the SSR pass must re-emit the session cookie — `?draft`
// requires edit rights, so an anonymous internal fetch would 401.
const requestFetch = useRequestFetch()
const { data, error } = await useAsyncData(`edit-${slug}`, () => deckApi.loadDraft(requestFetch, slug))

const writable = computed(() => data.value?.writable !== false)
// A deck that failed to load names no space, and opens no shared draft.
const collabEnabled = computed(() => Boolean(data.value) && writable.value && !soloRequested.value)

// ── The frame of the editor ─────────────────────────────────────────────────

// Folder paths feed the frontmatter completion. Shares the catalog's `projects`
// query cache (same key) so navigating from the catalog needs no extra fetch.
const { data: projectsData } = useQuery(projectsQuery(requestFetch))
const projects = computed<Project[]>(() => projectsData.value ?? [])
// A published theme compiled with other theme packages than this studio's
// renders with another engine stylesheet; the frontmatter guide marks `theme:`.
const { data: themeVersionGaps } = useFetch<string[]>('/api/themes/version-gaps', { default: () => [] })

// The choices of the person, kept per browser: the lines wrap, the outline of
// the slides beside the source, its slides as thumbnails or as titles, the
// fragments of the preview step by step, and the width of the source pane.
const wrapLines = useBrowserPreference('editor_wrap_lines', true)
const outlineOpen = useBrowserPreference('editor_outline', false)
const outlineThumbnails = useBrowserPreference('editor_outline_thumbnails', false)
const fragmentSteps = useBrowserPreference('editor_fragment_steps', false)
const sourceWidth = useSourceWidthPreference()

const { user } = useAppSession()
const { theme: uiTheme } = useUiTheme()
const colorMode = useColorMode()
const editOnSlide = useTrial('edit-on-slide')
const { track } = useStudioEvent()

const editorFrame = useTemplateRef<{ frame: HTMLIFrameElement | null }>('editorFrame')
const editor = useEditorFrame({
  target: () => editorFrame.value?.frame?.contentWindow,
  raw,
  shared: collabEnabled,
  start: () => ({
    slug,
    space: data.value?.space ?? FIRST_SPACE,
    writable: writable.value,
    preferences: { wrap: wrapLines.value, outline: outlineOpen.value, thumbnails: outlineThumbnails.value, width: sourceWidth.value },
    editOnSlide: editOnSlide.value,
    slide: typeof route.query.slide === 'string' ? route.query.slide : undefined,
    person: { name: user.value?.name || user.value?.login || '', login: user.value?.login },
  }),
  appearance: computed(() => ({ locale: locale.value, dark: colorMode.value === 'dark', uiTheme: uiTheme.value })),
  names: computed(() => ({ folders: projects.value.map(p => p.slug), staleThemes: themeVersionGaps.value })),
  steps: fragmentSteps,
  answer: useFrameAnswers(slug),
})
const { connection, peers } = editor
const syncIndicator = useDraftIndicator(connection)

function reloadEditor() {
  editor.waitAgain()
  // Another origin gives no `reload`: the same address loads the page again.
  editorFrame.value!.frame!.src = editor.address
}

const publication = useDeckPublication({
  slug,
  raw,
  ahead: editor.ahead,
  take: editor.take,
  replace: editor.replace,
  source: error.value ? null : data.value,
  writable,
  collab: collabEnabled,
  docSynced: computed(() => connection.value.arrived),
  requestFetch,
  onPublished: notifyPublished,
})
const { dirty, unpublished, neverPublished, publicationHint, saveState, publishState } = publication
// The text that a page that closes, or an editor that does not answer, would lose.
const unsavedText = computed(() => dirty.value || !connection.value.confirmed ? raw.value : '')

// ⌘S captures a snapshot of the shared draft. Until the connection is up, the
// server may hold an older text than the editor, so nothing is captured.
const { capture: sendSnapshot } = useSnapshotCapture(slug, 'shortcut')
function captureSnapshot() {
  if (connection.value.status !== 'connected') {
    toast.add({ title: t('editor.collab.offline'), description: t('deck.history.snapshotOffline'), icon: 'i-lucide-cloud-off', color: 'error' })
    return
  }
  sendSnapshot()
}

const PREFERENCES = { wrap: wrapLines, outline: outlineOpen, thumbnails: outlineThumbnails }
editor.onReport((message) => {
  switch (message.type) {
    case 'published':
      publication.refreshPublished()
      break
    case 'preference':
      PREFERENCES[message.name].value = message.on
      break
    case 'source-width':
      sourceWidth.value = message.width
      break
    case 'event':
      track(message.event.name, message.event.data as never)
      break
    case 'save':
      if (collabEnabled.value)
        captureSnapshot()
      else
        publication.save()
      break
  }
})

if (error.value) {
  // The status alone, never the message of the request: it names the route and
  // repeats the slug, and a reader who may not open the deck should not learn
  // from it whether the deck exists.
  loadErrorStatus.value = (error.value as any)?.statusCode ?? 0
}
else if (data.value) {
  deckStatus.value = data.value.status ?? 'private'
  deckTitle.value = data.value.title
}

// The folder of the deck, for the path back in the header.
const { data: viewer } = useDeckViewer(slug)

const breadcrumb = computed(() => {
  const project = projects.value.find(p => p.slug === viewer.value.project)
  const parent = project?.parent ? projects.value.find(p => p.slug === project.parent) : undefined
  return [
    { label: t('common.home'), to: '/' },
    ...(parent ? [{ label: parent.title, to: `/projects/${parent.slug}` }] : []),
    ...(project ? [{ label: project.title, to: `/projects/${project.slug}` }] : []),
    { label: deckTitle.value || slug },
  ]
})

// An unsaved solo draft deserves the browser's "leave the page?" guard.
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value)
    e.preventDefault()
}

onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

// The notice names who sees the version just published, and offers the next
// step: the link to send, or the sharing tab of a private deck.
const { copyLinks } = useDeckLinks()
async function notifyPublished() {
  const open = deckStatus.value === 'public' || deckStatus.value === 'semi-private'
  // Read before the click, which writes to the clipboard at once.
  const item = open ? await deckItem().catch(() => null) : null
  toast.add({
    title: t('editor.publication.published'),
    description: t(deckStatus.value === 'public'
      ? 'editor.publication.publishedDescription'
      : deckStatus.value === 'semi-private' ? 'editor.publication.publishedDescriptionPassword' : 'editor.publication.publishedDescriptionPrivate'),
    icon: 'i-lucide-check',
    color: 'success',
    actions: [item
      ? { label: t('catalog.table.copyLink'), icon: 'i-lucide-link', color: 'neutral', variant: 'outline', onClick: () => copyLinks([item]) }
      : { label: t('editor.publication.share'), icon: 'i-lucide-share-2', color: 'neutral', variant: 'outline', onClick: () => openMeta('sharing') }],
  })
}

// ── Side panels ─────────────────────────────────────────────────────────────

const historyOpen = ref(false)

// ── Metadata panel (shared with the catalog) ────────────────────────────────

const metaOpen = ref(false)
const metaItem = ref<PresentationListItem | null>(null)
const metaFocus = ref<'sharing' | undefined>()

// A panel counts when it opens.
const PANELS: Record<StudioPanel, Ref<boolean>> = { history: historyOpen, meta: metaOpen }
for (const [panel, opened] of Object.entries(PANELS) as [StudioPanel, Ref<boolean>][]) {
  watch(opened, (open, wasOpen) => {
    if (open && !wasOpen)
      track('panel-opened', { panel })
  })
}

// The catalog entry of the deck, with its alias and its accesses, read through
// the cache the catalog pages and the settings drawer share.
const queryCache = useQueryCache()
async function deckItem(): Promise<PresentationListItem | null> {
  const { data: list } = await queryCache.refresh(queryCache.ensure(presentationsQuery($fetch)))
  const item = list?.find(p => p.slug === slug)
  // The list may be older than a publication from this page.
  return item ? { ...item, published: !neverPublished.value } : null
}

async function openMeta(focus?: 'sharing') {
  metaFocus.value = focus
  try {
    metaItem.value = await deckItem()
    if (metaItem.value)
      metaOpen.value = true
  }
  catch {
    toast.add({ title: t('editor.page.metaLoadFailed'), icon: 'i-lucide-triangle-alert', color: 'error' })
  }
}

async function onMetaSaved() {
  const fresh = await deckApi.loadDraft($fetch, slug).catch(() => null)
  if (fresh) {
    deckStatus.value = fresh.status ?? deckStatus.value
    deckTitle.value = fresh.title ?? deckTitle.value
  }
}
</script>

<template>
  <!-- A deck the reader may not open shows nothing of itself: not its slug,
       not its status, not the actions of an editor. -->
  <NuxtLayout
    v-if="loadError"
    name="default"
  >
    <ErrorState
      :icon="refusal.icon"
      :title="refusal.title"
      :description="refusal.description"
      :actions="refusal.actions"
      :back="{ to: '/' }"
    />
  </NuxtLayout>
  <div
    v-else
    class="tailwind-app h-screen flex flex-col overflow-hidden bg-muted"
  >
    <EditorHeader
      :breadcrumb="breadcrumb"
      :slug="slug"
      :writable="writable"
      :collab="collabEnabled"
      :collab-status="connection.status"
      :peers="peers"
      :indicator="syncIndicator"
      :dirty="dirty"
      :saving="saveState === 'saving'"
      :can-edit="viewer.canEdit"
      @save="publication.save"
      @settings="openMeta()"
      @share="openMeta('sharing')"
      @versions="historyOpen = true"
    />

    <EditorNotices
      :slug="slug"
      :stopped="editor.stopped.value"
      :failure="editor.failure.value"
      :kept-texts="editor.keptTexts.value"
      :unsaved-text="unsavedText"
      @reload-editor="reloadEditor"
      @dismiss-kept="index => editor.keptTexts.value.splice(index, 1)"
    />

    <EditorFrame
      ref="editorFrame"
      v-model:fragment-steps="fragmentSteps"
      :address="editor.address"
      :bar="editor.bar.value"
      :pending="!editor.bar.value && !editor.failure.value"
      :source-share="sourceWidth"
      @toggle-follow="editor.toggleFollow"
      @bar-size="editor.setBarSize"
    >
      <!-- The deck opened in a new tab: the draft to preview it and the
           version the visitors see to present it. -->
      <template #commands="{ slideHash, settling }">
        <DeckControlButton
          v-if="writable"
          labelled
          :label="t('editor.preview.preview')"
          :tip="t('editor.preview.previewTip')"
          :to="pageAddress(`/slides/${slug}?draft${slideHash}`)"
          target="_blank"
        >
          <UIcon name="i-lucide-eye" />
        </DeckControlButton>
        <DeckControlButton
          labelled
          :label="t('editor.preview.present')"
          :tip="neverPublished ? t('editor.preview.presentNeverPublished') : t('editor.preview.presentTip')"
          :disabled="neverPublished"
          :to="pageAddress(`/slides/${slug}${slideHash}`)"
          target="_blank"
          rel="noopener"
        >
          <UIcon name="i-lucide-play" />
        </DeckControlButton>
        <!-- Publishing: the one filled command of the editor. A dot marks a
             draft the visitors do not see yet; once they see it, the
             command stays in place, disabled. -->
        <DeckControlButton
          v-if="writable"
          primary
          :label="t('editor.publication.publish')"
          :tip="publishState === 'publishing' ? t('editor.publication.publishing') : publicationHint"
          :badge="unpublished === true && publishState !== 'publishing'"
          :disabled="settling || unpublished !== true || publishState === 'publishing'"
          @click="publication.publish"
        >
          <UIcon
            :name="publishState === 'publishing' ? 'i-lucide-loader-circle' : 'i-lucide-send'"
            :class="{ 'animate-spin': publishState === 'publishing' }"
          />
        </DeckControlButton>
      </template>
    </EditorFrame>

    <DeckMetaSlideover
      v-if="metaItem"
      v-model:open="metaOpen"
      :item="metaItem"
      :focus="metaFocus"
      :projects="projects"
      @saved="onMetaSaved"
    />

    <DeckHistorySlideover
      v-model:open="historyOpen"
      :slug="slug"
      :draft="raw"
      :unpublished="unpublished"
      @restored="publication.reloadDraft"
    />
  </div>
</template>
