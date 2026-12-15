<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import type { ButtonProps } from '@nuxt/ui'
import type { ImageGesture } from '@vignettes/editor/image-input'
import type { SandboxImageReason } from '../../composables/useSandboxMedia'
import { PICTOGRAMS } from '#build/pictograms'
import { MAX_ARCHIVE_IMAGES, MAX_ARCHIVE_MEGABYTES } from '@vignettes/core/deck'
import { docsAddress } from '@vignettes/editor/editor-reference'
import { useImageInput } from '@vignettes/editor/image-input'
import { imageRefusal } from '@vignettes/editor/image-refusal'
import { DECK_IMAGE_URL } from '@vignettes/nuxt/injection-keys'
import exampleEn from '../../sandbox/example.en.md?raw'
import exampleFr from '../../sandbox/exemple.fr.md?raw'

/**
 * The sandbox: a person writes a deck without an account, in the editor of the
 * studio (`DeckEditor`), and the browser keeps it (`useSandboxDeck`) with its
 * images (`useSandboxMedia`).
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
useSeo({
  title: () => t('site.sandbox.title'),
  description: () => t('site.sandbox.description'),
  type: 'website',
})

const example = locale.value === 'fr' ? exampleFr : exampleEn
const { text, mode, unsaved, blocked, replacement, open, takeOver, replace, writing } = useSandboxDeck(example)
const media = useSandboxMedia({ text: () => text.value, writing })
provide(DECK_IMAGE_URL, media.imageUrl)
const { load: loadIcons } = useSandboxIcons()

const ready = ref(false)
onMounted(async () => {
  await Promise.all([loadIcons(), open(media.follow), media.load()])
  ready.value = true
})
// The tab that wrote until now may have deleted images.
watch(mode, () => ready.value && media.load())

const wrap = useSandboxPreference('wrap', true)
const outline = useSandboxPreference('outline', false)
const fragmentSteps = useSandboxPreference('fragment-steps', false)

// Declared here: the editor configures its source again when one of these functions changes.
const pictograms = async () => PICTOGRAMS
function track() {}
const docsUrl = (docs?: string) => docsAddress(docs, `${window.location.origin}/{lang}/docs`, locale.value)

const editor = useTemplateRef<{ view?: EditorView }>('editor')
const writable = computed(() => mode.value === 'writer')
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
  writable,
  keep: media.keep,
  refused: (file, error) => ({
    title: t('site.sandbox.image.notAdded', { name: file.name }),
    description: error instanceof SandboxImageRefusal ? imageReason(file, error.reason) : undefined,
  }),
  notInserted: file => ({ title: t('site.sandbox.image.notAdded', { name: file.name }), description: readerReason() }),
})
function addChosenImages(files: File[], gesture: ImageGesture) {
  if (editor.value?.view && writable.value)
    insertImages(editor.value.view, files, gesture)
}

function restart() {
  replace(example)
  media.prune()
}

const writeHere = computed<ButtonProps>(() => ({ label: t('site.sandbox.writeHere'), icon: 'i-lucide-pencil', color: 'neutral', variant: 'outline', onClick: () => takeOver() }))

const confirming = ref(false)
</script>

<template>
  <div class="h-dvh flex flex-col overflow-hidden bg-muted">
    <SandboxHeader
      :writable="writable"
      :kept="!unsaved && !blocked"
      @restart="confirming = true"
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
      :writable="writable"
      :input-handlers="inputHandlers"
      :docs-url="docsUrl"
      :pictograms="pictograms"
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
          :actions="mode === 'reader' ? [writeHere] : []"
          :ui="{ title: 'text-highlighted' }"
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
    </DeckEditor>
    <DeckEditorPending v-else />

    <SandboxReplaceConfirm
      v-model:open="confirming"
      @confirm="restart"
    />
  </div>
</template>
