<script setup lang="ts">
import type { EditorIssue } from '@vignettes/editor/editor-issues'
import type { PresentationData } from '@vignettes/nuxt/types'
import type { RevealApi } from 'reveal.js'
import { PICTOGRAMS } from '#build/pictograms'
import { blockingProblems, checkDeck } from '@vignettes/core/deck'
import { deckMessages, inPrintView, inSpeakerViewFrame, printsDecks } from '@vignettes/core/render'
import { labelRevealArrows } from '@vignettes/editor/reveal-arrows'
import { WINDOWS_RETURN_FOCUS } from '@vignettes/editor/window-focus'
import { DECK_IMAGE_URL, KNOWN_THEMES_ONLY } from '@vignettes/nuxt/injection-keys'
import { buildPresentationData } from '@vignettes/nuxt/presentation-data'
import { usePresentedSandboxDeck } from '../../composables/useSandboxDeck'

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
  // Through `trackPresentation`: the page shows a presentation several times.
  sendsItsView: true,
  i18n: { paths: { fr: '/bac-a-sable/presenter', en: '/playground/presenter' } },
})

const { t, locale } = useI18n()
const localePath = useLocalePath()

const deck = usePresentedSandboxDeck(sandboxExample(locale.value))
const { text, older, changed } = deck
const media = useSandboxMedia({ pictograms: PICTOGRAMS, text: () => text.value ?? '', writing: () => false })
provide(DECK_IMAGE_URL, media.imageUrl)
provide(KNOWN_THEMES_ONLY, true)
const { load: loadIcons } = useSandboxIcons()
const { track, trackPresentation } = useSandboxEvent()
const toast = useToast()

const printView = ref(false)
/** The editor held a later text when the print view opened. */
const printOlder = ref(false)
// The speaker view shows the deck in frames and sends its keys to them.
const speakerViewFrame = ref(false)
// The slide that the print view was opened from.
const hash = ref('')

const data = shallowRef<PresentationData>()
const failed = ref(false)
/** Grows when the page reads the deck again: the presentation starts over with it. */
const reading = ref(0)
/** Parses the text of the page, for the presentation to show it. */
async function show() {
  try {
    const parsed = await buildPresentationData(text.value!)
    // A deck without a language takes that of the page, for its typography and the names of its commands.
    data.value = { ...parsed, metadata: { ...parsed.metadata, lang: parsed.metadata.lang ?? locale.value } }
    failed.value = false
    reading.value++
  }
  catch (error) {
    console.error('[sandbox] the deck cannot be read', error)
    failed.value = true
  }
}

// The mark of the veil shows after a second: that of the presentation goes on at once when the page has waited as long.
const opened = import.meta.client ? performance.now() : 0
const veilDelay = ref<string>()
onMounted(async () => {
  // A generated page has no query until Nuxt has hydrated it.
  await new Promise<void>(resolve => onNuxtReady(resolve))
  const { search } = window.location
  hash.value = window.location.hash
  printView.value = inPrintView(search)
  speakerViewFrame.value = inSpeakerViewFrame(search)
  trackPresentation(speakerViewFrame.value)
  const settled = deck.open({ settled: printView.value })
  await Promise.all([loadIcons(), media.load(), printView.value && settled])
  printOlder.value = printView.value && older.value
  if (performance.now() - opened > 1000)
    veilDelay.value = '0s'
  await show()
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
/** That slide in the text of the editor, none when the text changed too much to tell, or when this page cannot read it. */
const slideToEdit = () => slide.value && !deck.refused() ? slideInText(slide.value, text.value!, deck.kept()) : undefined
const editorAt = (target?: string) => `${localePath('bac-a-sable')}${target ? `#/${target}` : ''}`
// A click finds the slide in the text of that moment.
const editHref = computed(() => editorAt(changed.value || older.value ? undefined : slide.value))

/** Goes back to the tab of the editor at this slide, or opens the editor here when no tab has it. */
async function edit() {
  const target = slideToEdit()
  if (await deck.askEditor(target)) {
    // A browser closes the tab that a link of the editor opened, and shows the editor again; it keeps any other.
    window.close()
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  window.location.href = editorAt(target)
}
function onEditClick(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey || event.shiftKey)
    return
  event.preventDefault()
  edit()
}

const presentation = useTemplateRef<{ exportDeck: (format: 'pdf' | 'pptx') => Promise<void> }>('presentation')
const instance = shallowRef<RevealApi>()
let shown: (() => void) | undefined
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
  shown?.()
}
const reload = () => window.location.reload()
/** Counts an export that the browser can make: elsewhere, the print view names the browsers that export. */
function onExported(format: 'pdf' | 'pptx') {
  if (format === 'pptx' || printsDecks(navigator.userAgent))
    track('sandbox-exported', { format })
}

/** What the page says in place of the deck, when it shows none. */
const stopped = computed(() => {
  // Another browser, which prints, does not hold this deck.
  if (printView.value && !printsDecks(navigator.userAgent))
    return { icon: 'i-lucide-printer', title: deckMessages(locale.value).printUnsupported, description: t('site.sandbox.presenter.printElsewhere') }
  if (printOlder.value)
    return { icon: 'i-lucide-triangle-alert', title: t('site.sandbox.presenter.exportOlder'), description: t('site.sandbox.presenter.exportOlderHelp') }
  if (failed.value)
    return { icon: 'i-lucide-triangle-alert', title: t('site.sandbox.presenter.failed'), description: t('site.sandbox.presenter.failedHelp') }
  if (data.value && !data.value.slides.length)
    return { icon: 'i-lucide-presentation', title: t('site.sandbox.presenter.empty'), description: t('site.sandbox.presenter.emptyHelp') }
  return undefined
})

const warning = useTemplateRef<{ confirm: (format: 'pdf' | 'pptx') => Promise<boolean> }>('warning')
const warningOpen = ref(false)
const errors = shallowRef<Pick<EditorIssue, 'line' | 'short' | 'message'>[]>([])
// The sentences of the editor come with the code of its source: the page loads
// them for a deck that holds errors alone, and gives the lines until it has them.
watch(data, async (judged) => {
  const raw = text.value!
  const found = blockingProblems(checkDeck(raw))
  errors.value = found.map(({ line }) => ({ line, short: t('site.sandbox.export.line', { line }), message: '' }))
  if (!found.length)
    return
  const { editorIssues } = await import('@vignettes/editor/editor-issues')
  if (data.value === judged)
    errors.value = editorIssues(raw, { overflow: null, brokenImages: [], frontmatter: [], unknown: [], deck: found, rendering: [] }, t, locale.value, () => undefined)
})

const missing = computed(() => data.value ? media.missing(text.value!) : [])
const missingClosed = ref(false)
const missingNotice = computed(() => ({
  title: t('site.sandbox.presenter.imagesMissing', { count: missing.value.length }, missing.value.length),
  description: t('site.sandbox.presenter.imagesMissingHelp', missing.value.length),
}))
/** What the person confirms before an export: the errors of the deck, and the images it shows without. */
const reservations = computed(() => missing.value.length
  ? [...errors.value, { line: 0, short: missingNotice.value.title, message: missingNotice.value.description }]
  : errors.value)

/** Says why no export leaves while the browser refuses the text of the editor, and tells whether it does. */
async function refusesExport(): Promise<boolean> {
  if (!await deck.holdsBack())
    return false
  toast.add({ id: 'export-older', title: t('site.sandbox.presenter.exportOlder'), description: t('site.sandbox.presenter.exportOlderHelp'), icon: 'i-lucide-triangle-alert', color: 'warning', duration: 0 })
  return true
}

/**
 * An export holds the last text that the editor saved, and the person confirms
 * its errors. The print view reads the text when it loads; the PowerPoint file
 * takes the slides on the page, which starts over with that text first.
 */
let starting = false
async function confirmExport(format: 'pdf' | 'pptx'): Promise<boolean> {
  if (starting || await refusesExport())
    return false
  if (deck.kept() === text.value) {
    if (!await warning.value!.confirm(format) || await refusesExport())
      return false
    // The person may have gone back to the editor before the answer.
    if (deck.kept() === text.value)
      return true
  }
  starting = true
  deck.read()
  await media.load()
  const ready = new Promise<void>(resolve => shown = resolve)
  await show()
  if (!stopped.value)
    await ready
  starting = false
  presentation.value?.exportDeck(format)
  return false
}

// Reveal reads the keys of the whole page: those typed in the warning stay there.
const config = computed(() => ({ ...data.value?.metadata.reveal, keyboardCondition: () => !warningOpen.value }))

/** The one notice over the slides: the older text first, then the images. */
const notice = computed(() => {
  if (stopped.value || speakerViewFrame.value || printView.value || !data.value)
    return undefined
  if (older.value) {
    return {
      title: t('site.sandbox.presenter.older'),
      actions: [{ label: t('site.sandbox.presenter.openEditor'), icon: 'i-lucide-pencil', color: 'neutral' as const, variant: 'outline' as const, onClick: edit }],
      close: (): void => {
        older.value = false
      },
    }
  }
  return missing.value.length && !missingClosed.value ? { title: missingNotice.value.title, actions: undefined, close: (): void => void (missingClosed.value = true) } : undefined
})
// The notice leaves its room to the slides, which Reveal scales on a window resize alone.
watch(notice, async () => {
  await nextTick()
  instance.value?.layout()
})
</script>

<template>
  <div
    class="sandbox-presenter"
    :class="{ 'sandbox-presenter--stopped': stopped, 'sandbox-presenter--noticed': notice }"
    :style="{ '--deck-veil-delay': veilDelay }"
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
        v-if="notice"
        color="warning"
        variant="soft"
        icon="i-lucide-triangle-alert"
        :title="notice.title"
        :actions="notice.actions"
        close
        orientation="horizontal"
        :ui="{ wrapper: 'max-md:basis-3/4', title: 'text-highlighted' }"
        class="sandbox-presenter__notice rounded-none max-md:flex-wrap"
        @update:open="notice.close()"
      />
      <RevealPresentation
        ref="presentation"
        :key="reading"
        :theme="data.metadata.theme"
        :config="config"
        :lang="data.metadata.lang"
        :code="data.metadata.code"
        :deck="data"
        :confirm-export="confirmExport"
        :copies-link="false"
        @ready="onReady"
        @exported="onExported"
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
      <UTheme :props="WINDOWS_RETURN_FOCUS">
        <SandboxExportWarning
          ref="warning"
          v-model:open="warningOpen"
          :errors="reservations"
        />
      </UTheme>
    </template>
    <DeckVeil
      v-else
      :label="deckMessages(locale).loading"
    />
  </div>
</template>

<style scoped>
/* The surface of the veil of a deck, which follows. */
.sandbox-presenter {
  position: relative;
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
