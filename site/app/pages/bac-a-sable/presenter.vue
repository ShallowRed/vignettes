<script setup lang="ts">
import type { EditorIssue } from '@vignettes/editor/editor-issues'
import type { PresentationData } from '@vignettes/nuxt/types'
import type { RevealApi } from 'reveal.js'
import { blockingProblems, checkDeck } from '@vignettes/core/deck'
import { deckMessages, inSpeakerViewFrame, PRINT_PDF_QUERY, printsDecks } from '@vignettes/core/render'
import { labelRevealArrows } from '@vignettes/editor/reveal-arrows'
import { DECK_IMAGE_URL } from '@vignettes/nuxt/injection-keys'
import { buildPresentationData } from '@vignettes/nuxt/presentation-data'
import { usePresentedSandboxDeck } from '../../composables/useSandboxDeck'
import exampleEn from '../../sandbox/example.en.md?raw'
import exampleFr from '../../sandbox/exemple.fr.md?raw'

/**
 * The deck of the sandbox in full page, with the commands of a deck: the
 * speaker view, the print view and the PowerPoint file. The page reads what the
 * browser keeps, and takes no writing from the editor, which may stay open in
 * another tab.
 *
 * The presentation mounts once the page has the images and the icons of the
 * deck, since the print view draws its backgrounds once.
 */
definePageMeta({
  header: false,
  footer: false,
  layout: false,
  i18n: { paths: { fr: '/bac-a-sable/presenter', en: '/playground/presenter' } },
})

const { t, locale } = useI18n()
const localePath = useLocalePath()

const deck = usePresentedSandboxDeck(locale.value === 'fr' ? exampleFr : exampleEn)
const { text, older, changed } = deck
const media = useSandboxMedia({ text: () => text.value ?? '', writing: () => false })
provide(DECK_IMAGE_URL, media.imageUrl)
const { load: loadIcons } = useSandboxIcons()

const printView = ref(false)
/** The editor held a later text when the print view opened. */
const printOlder = ref(false)
// The speaker view shows the deck in frames and sends its keys to them.
const speakerViewFrame = ref(false)
// The slide that the print view was opened from.
const hash = ref('')

const data = shallowRef<PresentationData>()
const failed = ref(false)
onMounted(async () => {
  // A generated page has no query until Nuxt has hydrated it.
  await new Promise<void>(resolve => onNuxtReady(resolve))
  const { search } = window.location
  hash.value = window.location.hash
  printView.value = new RegExp(PRINT_PDF_QUERY, 'i').test(search)
  speakerViewFrame.value = inSpeakerViewFrame(search)
  const settled = deck.open({ settled: printView.value })
  await Promise.all([loadIcons(), media.load(), printView.value && settled])
  printOlder.value = printView.value && older.value
  try {
    const parsed = await buildPresentationData(text.value!)
    // A deck without a language takes that of the page, for its typography and the names of its commands.
    data.value = { ...parsed, metadata: { ...parsed.metadata, lang: parsed.metadata.lang ?? locale.value } }
  }
  catch (error) {
    console.error('[sandbox] the deck cannot be read', error)
    failed.value = true
  }
})

// The PDF takes the title of the page for its name.
useSeo({
  title: () => data.value?.metadata.title || t('site.sandbox.title'),
  description: () => t('site.sandbox.description'),
  type: 'website',
})
useHead({ titleTemplate: '%s' })

/** The slide on screen (`h/v`), none until the deck shows. */
const slide = ref<string>()
const editHref = computed(() => `${localePath('bac-a-sable')}${slide.value ? `?slide=${slide.value}` : ''}`)

/** Goes back to the tab of the editor at this slide, or opens the editor here when no tab has it. */
async function edit() {
  if (await deck.askEditor(slide.value)) {
    // A browser closes the tab that a link of the editor opened, and shows the editor again; it keeps any other.
    window.close()
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  window.location.href = editHref.value
}
function onEditClick(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey || event.shiftKey)
    return
  event.preventDefault()
  edit()
}

const instance = shallowRef<RevealApi>()
// The notice leaves its room to the slides, which Reveal scales on a window resize alone.
watch(older, async () => {
  await nextTick()
  instance.value?.layout()
})
function onReady(reveal: RevealApi) {
  instance.value = reveal
  labelRevealArrows(reveal, t)
  const follow = () => {
    const { h, v } = reveal.getIndices()
    slide.value = `${h}/${v ?? 0}`
  }
  follow()
  reveal.on('slidechanged', follow)
  if (!speakerViewFrame.value)
    reveal.addKeyBinding({ keyCode: 69, key: 'E', description: t('site.sandbox.presenter.editSlide') }, edit)
}
const reload = () => window.location.reload()

const warning = useTemplateRef<{ confirm: (format: 'pdf' | 'pptx') => Promise<boolean> }>('warning')
const warningOpen = ref(false)
const errors = shallowRef<Pick<EditorIssue, 'line' | 'short' | 'message'>[]>([])
// The sentences of the editor come with the code of its source: the page loads
// them for a deck that holds errors alone, and gives the lines until it has them.
watch(data, async () => {
  const found = blockingProblems(checkDeck(text.value!))
  if (!found.length)
    return
  errors.value = found.map(({ line }) => ({ line, short: t('site.sandbox.export.line', { line }), message: '' }))
  const { editorIssues } = await import('@vignettes/editor/editor-issues')
  errors.value = editorIssues(text.value!, { overflow: null, brokenImages: [], frontmatter: [], unknown: [], deck: found, rendering: [] }, t, locale.value, () => undefined)
})
const confirmExport = (format: 'pdf' | 'pptx') => warning.value!.confirm(format)

// Reveal reads the keys of the whole page: those typed in the warning stay there.
const config = computed(() => ({ ...data.value?.metadata.reveal, keyboardCondition: () => !warningOpen.value }))

/** What the page says in place of the deck, when it shows none. */
const stopped = computed(() => {
  // Another browser, which prints, does not hold this deck.
  if (printView.value && !printsDecks(navigator.userAgent))
    return { icon: 'i-lucide-printer', title: deckMessages(locale.value).printUnsupported, description: t('site.sandbox.presenter.printElsewhere') }
  if (printOlder.value)
    return { icon: 'i-lucide-triangle-alert', title: t('site.sandbox.presenter.printOlder'), description: t('site.sandbox.presenter.printOlderHelp') }
  if (failed.value)
    return { icon: 'i-lucide-triangle-alert', title: t('site.sandbox.presenter.failed'), description: t('site.sandbox.presenter.failedHelp') }
  if (data.value && !data.value.slides.length)
    return { icon: 'i-lucide-presentation', title: t('site.sandbox.presenter.empty'), description: t('site.sandbox.presenter.emptyHelp') }
  return undefined
})
</script>

<template>
  <div
    class="sandbox-presenter"
    :class="{ 'sandbox-presenter--stopped': stopped, 'sandbox-presenter--noticed': older && !stopped && !speakerViewFrame }"
  >
    <UEmpty
      v-if="stopped"
      v-bind="stopped"
      variant="naked"
      size="lg"
      :actions="[
        { label: t('site.sandbox.presenter.openEditor'), icon: 'i-lucide-pencil', to: editHref, external: true, onClick: onEditClick },
        ...(printView ? [{ label: t('site.sandbox.presenter.back'), to: `${localePath('bac-a-sable-presenter')}${hash}`, external: true, color: 'neutral' as const, variant: 'subtle' as const }] : []),
      ]"
    />
    <template v-else-if="data">
      <UAlert
        v-if="older && !speakerViewFrame"
        color="warning"
        variant="soft"
        icon="i-lucide-triangle-alert"
        :title="t('site.sandbox.presenter.older')"
        :actions="[{ label: t('site.sandbox.presenter.openEditor'), icon: 'i-lucide-pencil', color: 'neutral', variant: 'outline', onClick: edit }]"
        close
        orientation="horizontal"
        :ui="{ wrapper: 'max-md:basis-3/4', title: 'text-highlighted' }"
        class="sandbox-presenter__notice rounded-none max-md:flex-wrap"
        @update:open="older = false"
      />
      <RevealPresentation
        :theme="data.metadata.theme"
        :config="config"
        :lang="data.metadata.lang"
        :code="data.metadata.code"
        :deck="data"
        :confirm-export="confirmExport"
        :copies-link="false"
        @ready="onReady"
      >
        <RevealSlides :presentation-data="data" />
        <template #controls-before>
          <!-- Inline drawings: the stylesheet of the icons of the site is in the layer that a deck leaves out. -->
          <DeckControlButton
            :label="t('site.sandbox.presenter.edit')"
            shortcut="E"
            :to="editHref"
            primary
            @click="onEditClick"
          >
            <UIcon
              name="i-lucide-pencil"
              mode="svg"
            />
          </DeckControlButton>
          <DeckControlButton
            v-if="changed"
            :label="t('site.sandbox.presenter.reload')"
            :tip="t('site.sandbox.presenter.reloadTip')"
            badge
            @click="reload"
          >
            <UIcon
              name="i-lucide-refresh-cw"
              mode="svg"
            />
          </DeckControlButton>
        </template>
      </RevealPresentation>
      <SandboxExportWarning
        ref="warning"
        v-model:open="warningOpen"
        :errors="errors"
      />
    </template>
    <span
      v-else
      class="sr-only"
      role="status"
    >{{ deckMessages(locale).loading }}</span>
  </div>
</template>

<style scoped>
/* The surface of the veil of a deck, which follows. */
.sandbox-presenter {
  height: 100vh;
  overflow: hidden;
  background: #fff;
}

.sandbox-presenter--stopped {
  display: grid;
  place-items: center;
  padding: 1rem;
  background: var(--ui-bg);
}

/* In Reveal's print view the deck is as tall as all its pages. */
html.reveal-print .sandbox-presenter:not(.sandbox-presenter--stopped) {
  height: auto;
  overflow: visible;
}

/* The slides take the room that the notice leaves, and their commands stay over them. */
.sandbox-presenter--noticed {
  --vignettes-deck-height: auto;
  display: flex;
  flex-direction: column;
  background: var(--ui-bg);
}

.sandbox-presenter--noticed :deep(.reveal) {
  flex: 1;
  min-height: 0;
  contain: layout;
}

.sandbox-presenter__notice {
  flex: none;
}
</style>
