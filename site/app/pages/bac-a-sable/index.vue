<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'
import { PICTOGRAMS } from '#build/pictograms'
import { docsAddress } from '@vignettes/editor/editor-reference'
import exampleEn from '../../sandbox/example.en.md?raw'
import exampleFr from '../../sandbox/exemple.fr.md?raw'

/**
 * The sandbox: a person writes a deck without an account, in the editor of the
 * studio (`DeckEditor`), and the browser keeps it (`useSandboxDeck`).
 *
 * The page is generated with its header and the frame of the editor. The editor
 * mounts once the browser has read the deck, the choices of the person and the
 * drawings of the icons, so that its first display is the final one.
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
const { text, mode, unsaved, blocked, replacement, open, takeOver, replace } = useSandboxDeck(example)
const { load: loadIcons } = useSandboxIcons()

const ready = ref(false)
onMounted(async () => {
  await Promise.all([loadIcons(), open()])
  ready.value = true
})

const wrap = useSandboxPreference('wrap', true)
const outline = useSandboxPreference('outline', false)
const fragmentSteps = useSandboxPreference('fragment-steps', false)

// Declared here: the editor configures its source again when one of these functions changes.
const pictograms = async () => PICTOGRAMS
function track() {}
const docsUrl = (docs?: string) => docsAddress(docs, `${window.location.origin}/{lang}/docs`, locale.value)

const writeHere = computed<ButtonProps>(() => ({ label: t('site.sandbox.writeHere'), icon: 'i-lucide-pencil', color: 'neutral', variant: 'outline', onClick: () => takeOver() }))

const confirming = ref(false)
</script>

<template>
  <div class="h-dvh flex flex-col overflow-hidden bg-muted">
    <SandboxHeader
      :writable="mode === 'writer'"
      :kept="!unsaved && !blocked"
      @restart="confirming = true"
    />

    <DeckEditor
      v-if="ready"
      :key="replacement"
      v-model="text"
      v-model:wrap="wrap"
      v-model:outline="outline"
      v-model:fragment-steps="fragmentSteps"
      document-sync="model"
      ready
      :writable="mode === 'writer'"
      :docs-url="docsUrl"
      :pictograms="pictograms"
      layout-storage="local"
      :track="track"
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
      @confirm="replace(example)"
    />
  </div>
</template>
