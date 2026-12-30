<script setup lang="ts">
import type { BarState, EditorStart, FrameEvent } from '#shared/editor-frame/messages'
import type { EditorView, KeyBinding } from '@codemirror/view'
import type { EditorTrack } from '@vignettes/editor/events'
import type { ImageGesture, ImagePlace } from '@vignettes/editor/image-input'
import type { StudioPort } from '../composables/useStudioPort'
import { DECK_IMAGE_URL } from '@vignettes/nuxt/injection-keys'
import { useCollabDraft } from '../composables/useCollabDraft'
import { useDocsAddress } from '../composables/useDocsAddress'
import { useEditorImageUpload } from '../composables/useEditorImageUpload'
import { useFrameMedia } from '../composables/useFrameMedia'
import { useFrameText } from '../composables/useFrameText'
import { useInstanceLinks } from '../composables/useInstanceLinks'

/**
 * The editor of a deck in its frame, on the deck origin: it draws the text,
 * joins the shared draft with the tickets of the edit page, and tells the edit
 * page what its header, its bar and its publication need.
 */
const props = defineProps<{ start: EditorStart, port: StudioPort }>()

const { slug, space, shared, person, editOnSlide, slide, writable, preferences } = props.start
const { send, ask } = props.port

const text = ref(props.start.text)
const appearance = shallowRef(props.start.appearance)
const names = shallowRef(props.start.names)
const barSize = shallowRef({ width: 0, height: 0 })
const wrap = ref(preferences.wrap)
const outline = ref(preferences.outline)
const outlineThumbnails = ref(preferences.thumbnails)
const fragmentSteps = ref(props.start.steps)

watch(wrap, on => send({ type: 'preference', name: 'wrap', on }))
watch(outline, on => send({ type: 'preference', name: 'outline', on }))
watch(outlineThumbnails, on => send({ type: 'preference', name: 'thumbnails', on }))

provide(DECK_IMAGE_URL, useFrameMedia(ask))
const docsUrl = useDocsAddress()
const links = useInstanceLinks()

// The person changes the language and the colors in the header, and the browser
// keeps them for the studio: the frame shows them and keeps nothing.
const { locale, loadLocaleMessages } = useI18n()
const colorMode = useColorMode()
useHead({ htmlAttrs: { 'data-ui-theme': () => appearance.value.uiTheme } })
watch(appearance, async ({ locale: chosen, dark }) => {
  Object.assign(colorMode, { forced: true, value: dark ? 'dark' : 'light' })
  if (chosen === locale.value)
    return
  await loadLocaleMessages(chosen as typeof locale.value)
  locale.value = chosen as typeof locale.value
}, { immediate: true })

const frameText = useFrameText(text, send, props.start.replacement)
const collab = useCollabDraft({
  slug,
  space,
  raw: text,
  enabled: shared,
  person,
  ticket: async () => (await ask({ kind: 'ticket' })).ticket,
})
collab.onPublished(() => send({ type: 'published' }))
if (shared) {
  watch([collab.status, collab.docSynced, collab.synced], ([status, arrived, confirmed]) => {
    // The edit page compares the shared text as soon as it knows that it arrived.
    frameText.flush()
    send({ type: 'connection', status, arrived, confirmed })
  }, { immediate: true })
  watch(collab.peers, peers => send({ type: 'peers', peers: peers.map(peer => ({ ...peer })) }))
  watch(collab.ended, (cause) => {
    if (cause)
      send({ type: 'stopped', cause, text: collab.localText.value })
  })
}

// The editor holds the text once the shared document has arrived.
const ready = computed(() => !shared || collab.docSynced.value)
// The person may write while the shared draft runs; `collabWriteGate` holds
// every change until the shared text arrives.
const documentWritable = computed(() => writable && !collab.ended.value)

const editor = useTemplateRef<{ view?: EditorView, writable: boolean, toggleFollow: () => void }>('editor')
const { inputHandlers, insertImages } = useEditorImageUpload(computed(() => editor.value?.writable ?? false), props.port, collab.isolateUndo)
function insertChosenImages(files: File[], gesture: ImageGesture, place?: ImagePlace) {
  if (editor.value?.view && editor.value.writable)
    insertImages(editor.value.view, files, gesture, place)
}

// Kept from one render to the next: the editor configures CodeMirror again when one
// of its functions changes, which would drop the fields of a snippet being filled.
const pictograms = async () => (await ask({ kind: 'pictograms' })).names
const keepSourceWidth = (width: number) => send({ type: 'source-width', width })
const showBar = (bar: BarState) => send({ type: 'bar', bar })
const track: EditorTrack = (name, data) => send({ type: 'event', event: { name, data } as FrameEvent })

// A link of a slide opens in a tab: followed here, it would put another page in the
// place of the editor. The router leaves a link with a target to the browser.
function openLinkInTab(event: MouseEvent) {
  const link = (event.target as Element).closest('a, area')
  const href = link?.getAttribute('href') ?? link?.getAttribute('xlink:href')
  if (!href || !URL.canParse(href, window.location.href))
    return
  const { protocol, origin, pathname } = new URL(href, window.location.href)
  const here = origin === window.location.origin && pathname === window.location.pathname
  if (here || !protocol.startsWith('http'))
    return
  link!.setAttribute('target', '_blank')
  link!.setAttribute('rel', 'noopener')
  // The sandbox of the frame refuses a download.
  link!.removeAttribute('download')
}
onMounted(() => document.addEventListener('click', openLinkInTab, { capture: true }))
onBeforeUnmount(() => document.removeEventListener('click', openLinkInTab, { capture: true }))

const hostKeys: KeyBinding[] = [{
  key: 'Mod-s',
  run: () => {
    send({ type: 'save' })
    return true
  },
}]

props.port.onMessage((message) => {
  switch (message.type) {
    case 'appearance':
      appearance.value = message.appearance
      break
    case 'names':
      names.value = message.names
      break
    case 'bar-size':
      barSize.value = { width: message.width, height: message.height }
      break
    case 'steps':
      fragmentSteps.value = message.on
      break
    case 'toggle-follow':
      editor.value?.toggleFollow()
      break
    case 'replace':
      frameText.replace(message.text, message.replacement)
      break
    case 'take':
      frameText.take(message.id)
      break
  }
})
</script>

<template>
  <DeckEditor
    ref="editor"
    v-model="text"
    v-model:wrap="wrap"
    v-model:outline="outline"
    v-model:outline-thumbnails="outlineThumbnails"
    v-model:fragment-steps="fragmentSteps"
    :document-sync="shared ? 'extension' : 'model'"
    :host-keys="hostKeys"
    :input-handlers="inputHandlers"
    :document-extensions="collab.extensions.value"
    :undo="shared ? collab : undefined"
    :ready="ready"
    :writable="documentWritable"
    :docs-url="docsUrl"
    :links="links"
    :stale-themes="names.staleThemes"
    :folders="names.folders"
    :pictograms="pictograms"
    :edit-on-slide="editOnSlide"
    :initial-slide="slide"
    :autosave="shared"
    :source-width="preferences.width"
    :on-source-width="keepSourceWidth"
    :host-bar="barSize"
    :on-bar="showBar"
    :track="track"
    @upload-images="insertChosenImages"
  />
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
