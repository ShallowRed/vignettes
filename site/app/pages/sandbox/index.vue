<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import type { ButtonProps } from '@nuxt/ui'
import type { ImageGesture, ImagePlace } from '@vignettes/editor/image-input'
import type { SandboxImageReason } from '../../composables/useSandboxMedia'
import { PICTOGRAMS } from '#build/pictograms'
import { MAX_ARCHIVE_IMAGES, MAX_ARCHIVE_MEGABYTES } from '@vignettes/core/deck'
import { docsAddress } from '@vignettes/editor/docs-address'
import { useImageInput } from '@vignettes/editor/image-input'
import { imageRefusal } from '@vignettes/editor/image-refusal'
import { WINDOWS_RETURN_FOCUS } from '@vignettes/editor/window-focus'
import { DECK_IMAGE_URL, KNOWN_THEMES_ONLY } from '@vignettes/nuxt/injection-keys'
import { deckFileFormat, isDeckFile } from '../../composables/useSandboxArchive'

/**
 * The sandbox: a person writes a deck without an account, in the editor of the
 * studio (`DeckEditor`), and the browser keeps it (`useSandboxDeck`) with its
 * images (`useSandboxMedia`). The person downloads it and opens another one as
 * a file (`useSandboxArchive`), and presents it in another tab (`presenter.vue`).
 *
 * The page is generated with its header and the frame of the editor. The editor
 * mounts once the browser has read the deck, its images, the choices of the
 * person and the drawings of the icons, so that its first display is the final
 * one.
 */
definePageMeta({
  header: false,
  footer: false,
  i18n: { paths: { fr: '/bac-a-sable', en: '/playground' } },
})

const { t, locale } = useI18n()
const localePath = useLocalePath()
useSeo({
  title: () => t('site.sandbox.title'),
  description: () => t('site.sandbox.description'),
  type: 'website',
})

const example = sandboxExample(locale.value)
const deck = useSandboxDeck(example)
const { text, mode, unsaved, blocked, replacement, open, takeOver, writing } = deck
const media = useSandboxMedia({ pictograms: PICTOGRAMS, text: () => text.value, writing })
provide(DECK_IMAGE_URL, media.imageUrl)
provide(KNOWN_THEMES_ONLY, true)
const archive = useSandboxArchive({ deck, media, untitled: t('site.sandbox.untitled') })
const notices = useSandboxFileNotices()
const { track } = useSandboxEvent()
const { load: loadIcons } = useSandboxIcons()

const editor = useTemplateRef<{ view?: EditorView, openSlide: (slide: string) => void }>('editor')
const ready = ref(false)
// The slide that the presentation showed, in the fragment of the address, which no server receives.
const shownSlide = ref<string>()
onMounted(async () => {
  // A generated page has no fragment until Nuxt has hydrated it.
  const hydrated = new Promise<void>(resolve => onNuxtReady(resolve))
  await Promise.all([loadIcons(), open(media.follow, slide => editor.value?.openSlide(slide)), media.load(), hydrated])
  shownSlide.value = /^#\/(\d+\/\d+)$/.exec(window.location.hash)?.[1]
  ready.value = true
  archive.prepare()
})
// The tab that wrote until now may have deleted images.
watch(mode, () => ready.value && media.load())

const wrap = useSandboxPreference('wrap', true)
const outline = useSandboxPreference('outline', false)
const fragmentSteps = useSandboxPreference('fragment-steps', false)

// Declared here: the editor configures its source again when one of these functions changes.
const pictograms = async () => PICTOGRAMS
const docsUrl = (docs?: string) => docsAddress(docs, `${window.location.origin}/{lang}/docs`, locale.value)

const writable = computed(() => mode.value === 'writer')
// The text takes nothing while another deck comes in its place.
const replacing = ref(false)
const editable = computed(() => writable.value && !replacing.value)
const readerReason = () => t(writable.value ? 'site.sandbox.image.replaced' : 'site.sandbox.image.reader')
function imageReason(file: File, reason: SandboxImageReason): string {
  if (reason === 'type' || reason === 'size' || reason === 'content')
    return imageRefusal(reason, file, t, locale.value)
  if (reason === 'too-many-images')
    return t('site.sandbox.image.tooMany', { images: MAX_ARCHIVE_IMAGES })
  if (reason === 'archive-too-large')
    return t('site.sandbox.image.tooLarge', { megabytes: MAX_ARCHIVE_MEGABYTES })
  return t(`site.sandbox.image.${reason}`)
}
const { inputHandlers, insertImages } = useImageInput({
  writable: editable,
  keep: media.keep,
  refused: (file, error) => ({
    title: t('site.sandbox.image.notAdded', { name: file.name }),
    description: error instanceof SandboxImageRefusal ? imageReason(file, error.reason) : undefined,
  }),
  // The editor closes when another deck takes the place of this one.
  notInserted: file => ({ title: t('site.sandbox.image.notAdded', { name: file.name }), description: readerReason() }),
  inserted: via => track('editor-inserted', { kind: 'image', source: 'file', via }),
})
function addChosenImages(files: File[], gesture: ImageGesture, place?: ImagePlace) {
  if (editor.value?.view && editable.value)
    insertImages(editor.value.view, files, gesture, place)
}

/** The deck that waits for the confirmation of the person: that of a file, or the example. */
const next = shallowRef<{ file?: File }>({})
const confirming = ref(false)
const downloaded = ref<string>()
/** Says to screen readers which deck came in the place of the other. */
const replaced = ref('')
/** The deck on the page is an example, in either language, and holds nothing of the person. */
const untouched = computed(() => isSandboxExample(text.value) && !unsaved.value && media.empty() && !deck.origin())

// The text is in this tab alone.
function beforeUnload(event: BeforeUnloadEvent) {
  if (unsaved.value || (blocked.value && !untouched.value))
    event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

function askToReplace(file?: File) {
  // Another tab may take the writing while the file chooser is open.
  if (!writable.value)
    return notices.refused({ problem: 'reader' }, file?.name)
  if (file && !isDeckFile(file)) {
    notices.clear()
    return notices.refused({ problem: 'file-type' }, file.name)
  }
  next.value = { file }
  if (untouched.value)
    return replace()
  downloaded.value = undefined
  confirming.value = true
}
async function download() {
  notices.clear()
  try {
    const result = await archive.download()
    notices.downloaded(result)
    track('sandbox-downloaded', { format: deckFileFormat(result.name) })
    return result.name
  }
  catch (error) {
    console.error('[sandbox] download failed', error)
    notices.notDownloaded()
  }
}
async function replace() {
  const { file } = next.value
  replacing.value = true
  replaced.value = ''
  notices.clear()
  try {
    const result = file ? await archive.open(file) : await archive.restart(example)
    if (result && 'problem' in result) {
      notices.refused(result, file?.name)
      return
    }
    replaced.value = file ? t('site.sandbox.replace.opened', { name: shortName(file.name) }) : t('site.sandbox.replace.restarted')
    if (result && file) {
      notices.opened(file.name, result.missing)
      track('sandbox-opened', { format: deckFileFormat(file.name) })
    }
  }
  catch (error) {
    console.error('[sandbox] replacement failed', error)
    notices.refused({ problem: 'unexpected' }, file?.name)
  }
  finally {
    replacing.value = false
    confirming.value = false
  }
}
// The window asks about the deck on the page, which is that of the other tab from then on.
watch(writable, (writes) => {
  if (!writes && !replacing.value)
    confirming.value = false
})
const { over: fileOver } = useSandboxFileDrop({
  active: computed(() => ready.value && editable.value && !confirming.value),
  take: askToReplace,
})

const writeHere = computed<ButtonProps>(() => ({ label: t('site.sandbox.writeHere'), icon: 'i-lucide-pencil', color: 'neutral', variant: 'outline', onClick: () => takeOver() }))
const downloadHere = computed<ButtonProps>(() => ({ label: t('site.sandbox.download'), icon: 'i-lucide-download', color: 'neutral', variant: 'outline', onClick: () => download() }))
</script>

<template>
  <UTheme :props="WINDOWS_RETURN_FOCUS">
    <div class="h-dvh flex flex-col overflow-hidden bg-muted">
      <SandboxHeader
        :writable="editable"
        :restarted="untouched && text === example"
        :kept="!unsaved && !blocked"
        @open="askToReplace"
        @download="download"
        @restart="askToReplace()"
      />

      <DeckEditor
        v-if="ready"
        ref="editor"
        :key="replacement"
        v-model="text"
        v-model:wrap="wrap"
        v-model:outline="outline"
        v-model:fragment-steps="fragmentSteps"
        document-sync="model"
        ready
        :writable="editable"
        :input-handlers="inputHandlers"
        :docs-url="docsUrl"
        :pictograms="pictograms"
        :initial-slide="replacement === 0 ? shownSlide : undefined"
        layout-storage="local"
        :track="track"
        @upload-images="addChosenImages"
      >
        <template #source-notice>
          <UAlert
            v-if="blocked || unsaved"
            color="warning"
            variant="soft"
            icon="i-lucide-triangle-alert"
            :title="blocked ? t('site.sandbox.blocked') : mode === 'reader' ? t('site.sandbox.refused') : t('site.sandbox.unsaved')"
            :actions="mode === 'reader' ? [downloadHere, writeHere] : [downloadHere]"
            class="rounded-none border-b border-default"
          />
          <UAlert
            v-else-if="mode === 'reader'"
            color="neutral"
            variant="soft"
            icon="i-lucide-lock"
            :title="t('site.sandbox.otherTab')"
            :actions="[writeHere]"
            class="rounded-none border-b border-default"
          />
        </template>
        <template #commands="{ slideHash }">
          <DeckControlButton
            labelled
            :label="t('site.sandbox.present')"
            :tip="blocked ? t('site.sandbox.presentBlocked') : t('site.sandbox.presentTip')"
            :disabled="blocked"
            :to="`${localePath('sandbox-presenter')}${slideHash}`"
            target="_blank"
            rel="noopener"
          >
            <UIcon name="i-lucide-play" />
          </DeckControlButton>
        </template>
      </DeckEditor>
      <DeckEditorPending v-else />

      <p
        aria-live="polite"
        class="sr-only"
      >
        {{ replaced }}
      </p>
      <SandboxReplaceConfirm
        v-model:open="confirming"
        :file="next.file && shortName(next.file.name)"
        :replacing="replacing"
        :downloaded="downloaded"
        @download="async () => downloaded = await download()"
        @confirm="replace"
      />

      <!-- The pointer goes through: the gesture keeps its target, and the editor sees it end. -->
      <div
        v-if="fileOver"
        class="fixed inset-0 z-50 pointer-events-none grid place-items-center bg-default/80 outline-2 -outline-offset-8 outline-primary rounded-lg"
      >
        <p class="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-default shadow-lg font-medium text-highlighted">
          <UIcon
            name="i-lucide-folder-open"
            class="size-5"
          />
          {{ t('site.sandbox.dropToOpen') }}
        </p>
      </div>
    </div>
  </UTheme>
</template>
