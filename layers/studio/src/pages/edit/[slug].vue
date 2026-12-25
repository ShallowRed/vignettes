<script setup lang="ts">
import type { PresentationListItem } from '#shared/presentations'
import type { Project } from '#shared/projects'
import type { StudioPanel } from '#shared/telemetry/events'
/**
 * The edit page of a deck: it loads the draft, opens it as a shared draft
 * unless `?solo`, saves and publishes it, and shows it in the editor (`DeckEditor`).
 *
 * The pane loads DRAFT-first (`?draft`): the editor must show what "Enregistrer"
 * saved, not the published version. Saving persists the draft through
 * `PUT /api/presentations/:slug`; publishing stays a separate explicit act.
 * Markdown stays the source of truth.
 */
import type { EditorView, KeyBinding } from '@codemirror/view'
import type { ImageGesture, ImagePlace } from '@vignettes/editor/image-input'
import type { Ref } from 'vue'
import { FIRST_SPACE } from '#shared/spaces'
import { useQuery, useQueryCache } from '@pinia/colada'
import { deckApi } from '../../api'
import { useCollabDraft } from '../../composables/useCollabDraft'
import { useDeckLinks } from '../../composables/useDeckLinks'
import { useDeckPublication } from '../../composables/useDeckPublication'
import { useDocsAddress } from '../../composables/useDocsAddress'
import { useEditorImageUpload } from '../../composables/useEditorImageUpload'
import { useInstanceLinks } from '../../composables/useInstanceLinks'
import { useSnapshotCapture } from '../../composables/useSnapshotCapture'
import { useStudioEvent } from '../../composables/useStudioEvent'
import { presentationsQuery, projectsQuery } from '../../queries'

const { t } = useI18n()
const { loginAddress, pageAddress } = useSpaceAddress()
const docsUrl = useDocsAddress()
const links = useInstanceLinks()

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
// A deck that failed to load opens no shared draft.
const collabEnabled = computed(() => Boolean(data.value) && writable.value && !soloRequested.value)

// The container of the previous version, during a deployment, names no space.
const collab = useCollabDraft(slug, () => data.value?.space ?? FIRST_SPACE, raw, collabEnabled)
const publication = useDeckPublication({
  slug,
  raw,
  source: error.value ? null : data.value,
  writable,
  collab: collabEnabled,
  docSynced: collab.docSynced,
  requestFetch,
  onPublished: notifyPublished,
})
collab.onPublished(publication.refreshPublished)
const { status: collabStatus, peers, indicator: syncIndicator, ended: collabEnded, localText: collabLocalText } = collab
const { dirty, unpublished, neverPublished, publicationHint, saveState, publishState } = publication

// ⌘S captures a snapshot of the shared draft. Until the connection is up, the
// server may hold an older text than the editor, so nothing is captured.
const { capture: sendSnapshot } = useSnapshotCapture(slug, 'shortcut')
function captureSnapshot() {
  if (collabStatus.value !== 'connected') {
    toast.add({ title: t('editor.collab.offline'), description: t('deck.history.snapshotOffline'), icon: 'i-lucide-cloud-off', color: 'error' })
    return
  }
  sendSnapshot()
}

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

// ── Editor ──────────────────────────────────────────────────────────────────

const deckEditor = useTemplateRef<{ view?: EditorView, writable: boolean }>('deckEditor')
const editorView = computed(() => deckEditor.value?.view)
// The editor holds the text once the shared document has arrived, in collab mode.
const documentReady = computed(() => !collabEnabled.value || collab.docSynced.value)
// The person may write while the shared draft runs; `collabWriteGate` holds
// every change until the shared text arrives.
const documentWritable = computed(() => writable.value && !collabEnded.value)
const editorWritable = computed(() => deckEditor.value?.writable ?? false)

function reloadPage() {
  window.location.reload()
}

async function copyCollabLocalText() {
  try {
    await navigator.clipboard.writeText(collabLocalText.value)
    toast.add({ title: t('editor.collab.copied'), icon: 'i-lucide-check', color: 'success' })
  }
  catch {
    toast.add({ title: t('editor.collab.copyFailed'), icon: 'i-lucide-triangle-alert', color: 'error' })
  }
}

// The text of the tab can be copied when the draft stopped after it arrived. A
// deck past the limit opens in solo, where a shorter text can be saved.
const collabEndedActions = computed(() => [
  collabEnded.value === 'tooLong'
    ? { label: t('editor.collab.switchToSolo'), icon: 'i-lucide-pencil', color: 'neutral' as const, variant: 'outline' as const, to: pageAddress(`/edit/${slug}?solo`), external: true }
    : { label: t('editor.collab.reload'), icon: 'i-lucide-refresh-cw', color: 'neutral' as const, variant: 'outline' as const, onClick: reloadPage },
  ...(collabLocalText.value ? [{ label: t('editor.collab.copyLocal'), icon: 'i-lucide-copy', color: 'neutral' as const, variant: 'ghost' as const, onClick: copyCollabLocalText }] : []),
])

// A published theme compiled with other theme packages than this studio's
// renders with another engine stylesheet; the frontmatter guide marks `theme:`.
const { data: themeVersionGaps } = useFetch<string[]>('/api/themes/version-gaps', { default: () => [] })

const editOnSlide = useTrial('edit-on-slide')

// The list of the pictograms, read when the editor first offers them.
const pictograms = () => $fetch<string[]>('/api/pictograms')

const hostKeys: KeyBinding[] = [
  {
    key: 'Mod-s',
    run: () => {
      if (collabEnabled.value)
        captureSnapshot()
      else
        publication.save()
      return true
    },
  },
]

const { inputHandlers, insertImages } = useEditorImageUpload(editorWritable, slug, collab.isolateUndo)

function uploadChosenImages(files: File[], gesture: ImageGesture, place?: ImagePlace) {
  if (editorView.value && editorWritable.value)
    insertImages(editorView.value, files, gesture, place)
}

// Folder paths feed the frontmatter completion. Shares the catalog's `projects`
// query cache (same key) so navigating from the catalog needs no extra fetch.
const { data: projectsData } = useQuery(projectsQuery(requestFetch))
const projects = computed<Project[]>(() => projectsData.value ?? [])
const folders = computed(() => projects.value.map(p => p.slug))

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

// On by default, so a paragraph stays in the pane; a wrapped line continues
// under its own text. The choice is kept per browser.
const wrapLines = useBrowserPreference('editor_wrap_lines', true)

// The outline of the slides beside the source, kept open or closed per browser.
const outlineOpen = useBrowserPreference('editor_outline', false)
// The outline shows its slides as thumbnails or as titles, kept per browser.
const outlineThumbnails = useBrowserPreference('editor_outline_thumbnails', false)

// The fragments of the preview step by step, or the slide in its final state.
const fragmentSteps = useBrowserPreference('editor_fragment_steps', false)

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

const { track } = useStudioEvent()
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
      :collab-status="collabStatus"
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

    <DeckEditor
      ref="deckEditor"
      v-model="raw"
      v-model:wrap="wrapLines"
      v-model:outline="outlineOpen"
      v-model:outline-thumbnails="outlineThumbnails"
      v-model:fragment-steps="fragmentSteps"
      :document-sync="collabEnabled ? 'extension' : 'model'"
      :host-keys="hostKeys"
      :input-handlers="inputHandlers"
      :document-extensions="collab.extensions.value"
      :undo="collabEnabled ? collab : undefined"
      :ready="documentReady"
      :writable="documentWritable"
      :docs-url="docsUrl"
      :links="links"
      :stale-themes="themeVersionGaps"
      :folders="folders"
      :pictograms="pictograms"
      :edit-on-slide="editOnSlide"
      :initial-slide="typeof route.query.slide === 'string' ? route.query.slide : undefined"
      :autosave="collabEnabled"
      layout-storage="cookie"
      :track="track"
      @upload-images="uploadChosenImages"
    >
      <template #source-notice>
        <UAlert
          v-if="collabEnded"
          role="alert"
          color="warning"
          variant="subtle"
          icon="i-lucide-cloud-off"
          :title="t(`editor.collab.ended.${collabEnded}`)"
          :actions="collabEndedActions"
          class="rounded-none border-b border-default"
        />
      </template>
      <!-- The deck opened in a new tab: the draft to preview it and the
           version the visitors see to present it. -->
      <template #commands="{ slideHash }">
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
          :label="unpublished && !neverPublished ? t('editor.preview.presentVersion') : t('editor.preview.present')"
          :tip="neverPublished ? t('editor.preview.presentNeverPublished') : unpublished ? t('editor.preview.presentVersionTip') : undefined"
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
          :disabled="unpublished !== true || publishState === 'publishing'"
          @click="publication.publish"
        >
          <UIcon
            :name="publishState === 'publishing' ? 'i-lucide-loader-circle' : 'i-lucide-send'"
            :class="{ 'animate-spin': publishState === 'publishing' }"
          />
        </DeckControlButton>
      </template>
    </DeckEditor>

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

<style>
/* A remote caret pulses gently so a peer's activity reads at a glance. */
@keyframes y-caret-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.cm-ySelectionCaret {
  animation: y-caret-pulse 1.1s ease-in-out infinite;
}
</style>
