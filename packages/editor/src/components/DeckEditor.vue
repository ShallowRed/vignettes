<script setup lang="ts">
/**
 * The deck editor: a CodeMirror pane of the deck's source on the left, with
 * its toolbar, its outline and its status bar, and a live reveal preview on
 * the right that reparses as you type through the pipeline the deck routes use
 * (`buildPresentationData` → RevealPresentation), with the problems the parse
 * found. Its host gives the text and what it reads from a server through the
 * props, and receives the events of the editor through `track`.
 */
import type { Extension } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { SymbolKind } from '@vignettes/core/deck'
import type { PresentationData } from '@vignettes/nuxt/types'
import type { Ref } from 'vue'
import type { PreviewInstance } from '../composables/useEditorPreview'
import type { ImageGesture, ImagePlace } from '../composables/useImageInput'
import type { LayoutProbeInstance } from '../composables/useLayoutProbe'
import type { Translate } from '../config/editor-reference'
import type { EditorPanel, EditorTrack } from '../events'
import type { Severity } from '../utils/editor-problems'
import type { PictogramList } from '../utils/editor-symbols'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorView, highlightActiveLine, keymap } from '@codemirror/view'
import { deckLanguage as renderedLanguage } from '@vignettes/core/render'
import { SLIDE_RENDER_FAILURES, UNKNOWN_COMPONENT_LABEL } from '@vignettes/nuxt/injection-keys'
import Codemirror from 'vue-codemirror6'
import { useCompletionKeys } from '../composables/useCompletionKeys'
import { useEditorHistory } from '../composables/useEditorHistory'
import { useEditorPreview } from '../composables/useEditorPreview'
import { useFileDrop } from '../composables/useFileDrop'
import { imageFilesFrom } from '../composables/useImageInput'
import { LAYOUT_PROBE, useLayoutProbe } from '../composables/useLayoutProbe'
import { usePreviewSource } from '../composables/usePreviewSource'
import { useSlideTarget } from '../composables/useSlideTarget'
import { componentEventName } from '../events'
import { insertSnippet, wrapSelection } from '../utils/editor-commands'
import { deckCompletions } from '../utils/editor-completions'
import { deckHover } from '../utils/editor-hover'
import { formatJson, jsonFormatNotice } from '../utils/editor-json'
import { editorKeymap } from '../utils/editor-keymap'
import { EDITOR_TEXT } from '../utils/editor-layout'
import { deckLanguage } from '../utils/editor-markdown'
import { previewProblemMarks } from '../utils/editor-problems'
import { deckStructure, openOnFirstSlide } from '../utils/editor-slides'
import { offeredSymbols } from '../utils/editor-symbols'
import { editorTheme } from '../utils/editor-theme'
import { wrappedLines } from '../utils/editor-wrap'
import { yamlTyping } from '../utils/editor-yaml'

type SharedHistory = Parameters<typeof useEditorHistory>[0]['shared']

const props = withDefaults(defineProps<{
  /** `model`: the model holds the document; `extension`: an extension of `documentExtensions` holds it and writes it into the model. */
  documentSync: 'model' | 'extension'
  /** Shortcuts of the host, after those of the editor. */
  hostKeys?: readonly KeyBinding[]
  /** Handlers of the input of the host, such as a drop or a paste, after the shortcuts. */
  inputHandlers?: Extension
  /** The extensions that hold the document when `documentSync` is `extension`, in place of the history of the editor. */
  documentExtensions?: Extension
  /** The undo history of the host when an extension holds the document. */
  undo?: SharedHistory
  /** The document has arrived. */
  ready: boolean
  /** The person may write. */
  writable: boolean
  /** The address of a documentation section, none when the host has no documentation. */
  docsUrl: (docs?: string) => string | undefined
  /** The links of the host in the status bar. */
  links?: readonly { url: string, label: string, icon: string }[]
  /** Themes compiled with other theme packages than the host's, marked on `theme:`. */
  staleThemes?: readonly string[]
  /** Folder paths completed on `project:`. */
  folders?: readonly string[]
  pictograms: PictogramList
  /** A click on the slide selects its source, and a double-click edits its text. */
  editOnSlide?: boolean
  /** The slide the editor opens on, `h` or `h/v`. */
  initialSlide?: string
  /** The draft saves itself: the help gives the shortcuts of a shared draft. */
  autosave?: boolean
  /** Where the width of the source pane is kept. */
  layoutStorage: 'cookie' | 'local'
  /** Takes the images a person picks in the toolbar or drops on the slide, which the editor offers only to a host that takes them. */
  onUploadImages?: (files: File[], gesture: ImageGesture, place?: ImagePlace) => void
  track: EditorTrack
}>(), {
  hostKeys: () => [],
  inputHandlers: () => [],
  documentExtensions: () => [],
  links: () => [],
  staleThemes: () => [],
  folders: () => [],
})

defineSlots<{
  /** Above the source. */
  'source-notice': () => unknown
  /** At the end of the bar of the preview; `slideHash` is the anchor of the slide under the caret. */
  'commands': (props: { slideHash: string }) => unknown
}>()

const text = defineModel<string>({ required: true })
/** Long lines wrap. */
const wrap = defineModel<boolean>('wrap', { default: true })
/** The outline of the slides is open beside the source. */
const outline = defineModel<boolean>('outline', { default: false })
/** The outline shows a thumbnail of each slide above its title. */
const outlineThumbnails = defineModel<boolean>('outlineThumbnails', { default: false })
/** The preview shows the fragments of the slide step by step. */
const fragmentSteps = defineModel<boolean>('fragmentSteps', { default: false })

provide(EDITOR_TEXT, text)

const { t, te, locale } = useI18n()
const colorMode = useColorMode()
const toast = useToast()
const completionKeys = useCompletionKeys()
// The messages of the source pane that name the shortcut of the suggestions read it from `keys`.
const tWithKeys = ((key: string, named?: number | Record<string, unknown>) =>
  typeof named === 'number' ? t(key, named) : t(key, { keys: completionKeys.value, ...named })) as Translate

const extensionHoldsDocument = computed(() => props.documentSync === 'extension')

const cm = useTemplateRef<{ view?: EditorView }>('cm')
const editorView = computed(() => cm.value?.view)
const editorReady = computed(() => Boolean(editorView.value) && props.ready)
const editorWritable = computed(() => props.writable && editorReady.value)

const previewFrame = useTemplateRef<HTMLElement>('previewFrame')
// The key must not be "preview": a `ref="preview"` would collide with the
// `preview` data below, and Vue would overwrite it with the component instance
// on mount.
const previewInstance = useTemplateRef<PreviewInstance>('previewInstance')
const {
  preview,
  renderedText,
  parseRun,
  holdPreview,
  reportRenderFailures,
  parserId,
  previewHasFocus,
  previewRatio,
  previewSize,
  previewPending,
  previewParsed,
  previewIssues,
  parseFailed,
  parseCausePlaced,
  previewFragments,
  toggleFragmentSteps,
  slideSteps,
  stepShown,
  followCursor,
  cursorListener,
  cursorSlideHash,
  cursorSlide,
  cursorSlideNumber,
  slideCount,
  cursorInJson,
  cursorPos,
  onPreviewReady,
} = useEditorPreview({
  previewFrame,
  previewInstance,
  raw: text,
  loadedText: text.value,
  editorView,
  staleThemes: toRef(() => props.staleThemes),
  docsUrl: docs => props.docsUrl(docs),
  fragmentSteps,
  editOnSlide: toRef(() => props.editOnSlide),
  t,
  tWithKeys,
  locale,
})
provide(SLIDE_RENDER_FAILURES, reportRenderFailures)
// The preview frames an unknown component and names it; a published deck shows its content alone.
provide(UNKNOWN_COMPONENT_LABEL, name => t('editor.preview.unknownComponent', { name }))

// The undo history of the mode, through which the gestures outside the source
// write their changes: the preview and the outline.
const editorHistory = useEditorHistory({
  view: editorView,
  collab: extensionHoldsDocument,
  shared: {
    isolateUndo: () => props.undo?.isolateUndo(),
    undo: () => props.undo?.undo(),
    localChanges: computed(() => props.undo?.localChanges.value ?? 0),
  },
})

// A click on an element of the preview selects its source in the editor, and a
// double-click on a heading, a paragraph or a list item edits its text on the slide.
const { onPreviewClick, onPreviewDoubleClick, droppedImagePlace, sourceTracking } = usePreviewSource({
  previewFrame,
  previewInstance,
  editorView,
  renderedText,
  parserId,
  writable: editorWritable,
  holdPreview,
  parseRun,
  history: editorHistory,
})

// An image dropped on the slide goes in as one picked in the toolbar, in the
// place of the image of its layout when it falls on it.
const { dragging: fileDragged, over: fileOverSlide } = useFileDrop({
  zone: previewFrame,
  accepts: types => Boolean(props.onUploadImages) && editorWritable.value && types.some(type => !type || type.startsWith('image/')),
  take: (files, target) => {
    const images = imageFilesFrom(files)
    // The host says why it refuses a file whose type came at the drop.
    props.onUploadImages?.(images.length ? images : files, 'drop', droppedImagePlace(target))
  },
})

// The layout panel measures each setting of a slide in a hidden render, drawn
// with the metadata of the preview.
const layoutProbeInstance = useTemplateRef<LayoutProbeInstance>('layoutProbeInstance')
const layoutProbe = useLayoutProbe({ preview, parserId, instance: layoutProbeInstance })
provide(LAYOUT_PROBE, layoutProbe)

// A render takes its theme and the typography of its language as it mounts.
const renderKey = ({ theme, lang }: PresentationData['metadata']) => `${theme} ${renderedLanguage(lang)}`

watch(editorReady, () => openOnFirstSlide(editorView.value!), { once: true })
const { openSlide } = useSlideTarget({
  initial: props.initialSlide,
  view: editorView,
  ready: editorReady,
  parser: parserId,
  opened: (slide, total) => toast.add({ title: t('editor.page.openedOnSlide', { slide, total }), icon: 'i-lucide-pencil' }),
})

function toggleFollow() {
  followCursor.value = !followCursor.value
}

const editorKeys: KeyBinding[] = [
  {
    key: 'Mod-b',
    run: (view) => {
      wrapSelection(view, '**', t('editor.placeholders.text'))
      return true
    },
  },
  {
    key: 'Mod-i',
    run: (view) => {
      wrapSelection(view, '*', t('editor.placeholders.text'))
      return true
    },
  },
  {
    key: 'Mod-Alt-l',
    run: (view) => {
      const notice = jsonFormatNotice(formatJson(view), t)
      if (notice)
        toast.add({ ...notice, icon: 'i-lucide-braces' })
      return true
    },
  },
  {
    key: 'Alt-z',
    run: () => {
      wrap.value = !wrap.value
      return true
    },
  },
]

const extensions = computed<Extension[]>(() => [
  yamlTyping(),
  deckLanguage(),
  ...(wrap.value ? [wrappedLines()] : []),
  highlightActiveLine(),
  ...deckStructure(t),
  ...editorTheme(colorMode.value === 'dark' ? 'dark' : 'light'),
  deckCompletions({ projects: props.folders, lang: locale.value, staleThemes: props.staleThemes, browseSymbols, docsUrl: props.docsUrl, te, pictograms: props.pictograms }, tWithKeys),
  deckHover({ lang: locale.value, t, docsUrl: props.docsUrl }),
  previewProblemMarks(t),
  cursorListener,
  sourceTracking,
  editorHistory.extension,
  keymap.of([...editorKeys, ...props.hostKeys]),
  props.inputHandlers,
  // The extensions of the host own undo when they hold the document; the local history would fight them.
  ...(extensionHoldsDocument.value ? [props.documentExtensions] : [history(), keymap.of(historyKeymap)]),
  editorKeymap(),
  keymap.of(defaultKeymap),
])

const SEVERITY_ICONS: Record<Severity, { icon: string, color: string }> = {
  error: { icon: 'i-lucide-circle-alert', color: 'text-error' },
  warning: { icon: 'i-lucide-triangle-alert', color: 'text-warning' },
  info: { icon: 'i-lucide-info', color: 'text-dimmed' },
}
const MENTIONS_SHOWN = 3
// A text that does not read sends the author to the lines a check places, when there are some.
const parseFailedMessage = computed(() => t(parseCausePlaced.value ? 'editor.diagnostics.parseFailedAtLines' : 'editor.diagnostics.parseFailed'))

function goToLine(line: number) {
  const view = editorView.value
  if (!view || line > view.state.doc.lines)
    return
  const at = view.state.doc.line(line).from
  view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) })
  view.focus()
}

// ── Side panels ─────────────────────────────────────────────────────────────

const helpOpen = ref(false)

// The icons and the pictograms, for the decks whose theme draws them. The two
// panels beside the text open one at a time.
const symbolsOffered = computed(() => offeredSymbols(text.value))
const symbolsOpen = ref(false)
const symbolsKind = ref<SymbolKind>('icon')
watch(symbolsOffered, (kinds) => {
  if (kinds.length && !kinds.includes(symbolsKind.value))
    symbolsKind.value = kinds[0]!
}, { immediate: true })
function browseSymbols(kind: SymbolKind) {
  symbolsKind.value = kind
  symbolsOpen.value = true
}
watch(symbolsOpen, (opened) => {
  if (opened)
    helpOpen.value = false
})
watch(helpOpen, (opened) => {
  if (opened)
    symbolsOpen.value = false
})

// The help stays open beside the text, for the next insertion.
function insertFromHelp(snippet: string, name: string) {
  if (!editorView.value || !editorWritable.value)
    return
  insertSnippet(editorView.value, snippet)
  props.track('editor-inserted', { kind: 'component', name: componentEventName(name), via: 'help' })
}

// A panel counts when it opens; the outline open from the preference of the host does not.
const PANELS: Record<EditorPanel, Ref<boolean>> = { help: helpOpen, symbols: symbolsOpen, outline }
for (const [panel, opened] of Object.entries(PANELS) as [EditorPanel, Ref<boolean>][]) {
  watch(opened, (open, wasOpen) => {
    if (open && !wasOpen)
      props.track('panel-opened', { panel })
  })
}

defineExpose({ view: editorView, writable: editorWritable, goToLine, openSlide })
</script>

<template>
  <!-- The source pane takes a share of the width set by dragging its edge, kept
       in the storage the host names: in a cookie, the page renders at that
       share. Below the `md` width the slide sits above the source, across the
       whole width. -->
  <UDashboardGroup
    storage-key="editor"
    :storage="layoutStorage"
    class="relative flex-1 min-h-0 max-md:flex-col"
  >
    <!-- The source pane carries its own bar: formatting and insertion act on
         the text below it, and the preview follows its caret. -->
    <UDashboardPanel
      id="source"
      resizable
      :default-size="50"
      :min-size="35"
      :max-size="75"
      role="region"
      :aria-label="t('editor.page.sourcePane')"
      :ui="{ root: 'min-h-0 max-md:flex-1 md:w-(--width) border-t md:border-t-0 md:border-e border-default bg-default overflow-hidden', handle: 'hidden md:block after:absolute after:inset-y-0 after:-left-px after:w-0.5 after:transition-colors hover:after:bg-primary active:after:bg-primary' }"
    >
      <!-- The outline of the slides sits beside the source; below the md width it covers it. -->
      <div class="relative flex flex-1 min-h-0">
        <EditorOutline
          v-if="outline"
          v-model:thumbnails="outlineThumbnails"
          class="w-56 shrink-0 border-e border-default max-md:absolute max-md:inset-0 max-md:z-20 max-md:w-full"
          :view="editorView"
          :cursor-slide="cursorSlide"
          :writable="editorWritable"
          :history="editorHistory"
          :preview="preview"
          :slide-size="previewSize"
          @close="outline = false"
        />
        <div class="flex flex-1 min-w-0 flex-col">
          <EditorToolbar
            :view="editorView"
            :parser="parserId"
            :disabled="!editorWritable"
            :help-open="helpOpen"
            :symbols="symbolsOffered"
            :symbols-open="symbolsOpen"
            :docs-url="docsUrl"
            :track="track"
            @upload-images="onUploadImages"
            @help="helpOpen = !helpOpen"
            @symbols="symbolsOpen = !symbolsOpen"
          />
          <slot name="source-notice" />
          <div class="relative flex-1 min-h-0 flex flex-col">
            <ClientOnly>
              <!-- An extension of the host owns the document, and writes it into the
               model: a v-model would fight it. -->
              <Codemirror
                v-if="documentSync === 'extension'"
                ref="cm"
                class="flex-1 min-h-0 overflow-hidden"
                :extensions="extensions"
                :readonly="!editorWritable"
                :tab-size="2"
              />
              <!-- The model owns the document. -->
              <Codemirror
                v-else
                ref="cm"
                v-model="text"
                class="flex-1 min-h-0 overflow-hidden"
                :extensions="extensions"
                :readonly="!writable"
                :tab-size="2"
              />
            </ClientOnly>
            <!-- Until the editor holds the text, the text shows where the editor
             will place it, without its colors and line numbers. -->
            <div
              v-if="!editorReady"
              class="editor-source-pending"
              :class="{ 'editor-source-pending--wrap': wrap }"
              role="status"
            >
              <!-- Neither writable nor ready: the text will not arrive, and no
                   editor will come. -->
              <span
                v-if="writable || ready"
                class="sr-only"
              >{{ t('editor.page.editorLoading') }}</span>
              <pre aria-hidden="true">{{ text }}</pre>
            </div>
          </div>
          <EditorStatusBar
            v-model:wrap="wrap"
            v-model:outline="outline"
            :view="editorView"
            :slide="cursorSlideNumber"
            :slide-count="slideCount"
            :in-json="cursorInJson"
            :disabled="!editorWritable"
            :links="links"
          />
        </div>
      </div>
    </UDashboardPanel>

    <!-- The preview pane shows the slide at scale, with the commands of the
         deck page in the same bar and the same corner. -->
    <section
      class="editor-stage relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
      :style="{ '--ratio': previewRatio }"
      :aria-label="t('editor.preview.pane')"
    >
      <!-- The band above the slide: what the last parse found on the left,
           the commands of the deck page on the right. -->
      <div class="editor-stage__top">
        <ul
          v-if="parseFailed || previewIssues.length"
          class="editor-stage__issues"
          :aria-label="t('editor.diagnostics.list')"
        >
          <li
            v-if="parseFailed"
            class="max-w-full"
          >
            <UTooltip :text="parseFailedMessage">
              <!-- The padding, text and icon of the `sm` buttons beside it; the
                   focus opens its tooltip, as it does for the buttons. -->
              <UBadge
                :label="t('editor.diagnostics.parseFailedShort')"
                tabindex="0"
                icon="i-lucide-circle-alert"
                color="neutral"
                variant="outline"
                class="max-w-full bg-default"
                :ui="{ base: 'px-2.5 py-1.5 text-xs gap-1.5', label: 'truncate', leadingIcon: 'size-4 text-error' }"
              />
            </UTooltip>
          </li>
          <li
            v-for="issue in previewIssues.slice(0, MENTIONS_SHOWN)"
            :key="`${issue.line}-${issue.column}`"
            class="max-w-full"
          >
            <UTooltip>
              <template #content>
                <CodeText :text="issue.message" />
              </template>
              <UButton
                :label="issue.short"
                :icon="SEVERITY_ICONS[issue.severity].icon"
                color="neutral"
                variant="outline"
                size="sm"
                class="max-w-full"
                :ui="{ label: 'truncate', leadingIcon: SEVERITY_ICONS[issue.severity].color }"
                @click="goToLine(issue.line)"
              />
            </UTooltip>
          </li>
          <li
            v-if="previewIssues.length > MENTIONS_SHOWN"
            class="px-1 text-xs text-muted"
          >
            {{ t('editor.diagnostics.more', previewIssues.length - MENTIONS_SHOWN) }}
          </li>
        </ul>

        <!-- The same bar as the deck page's commands: the settings of the
             preview, then the commands of the host. -->
        <div
          class="editor-stage__controls"
          role="toolbar"
          :aria-label="t('editor.preview.controls')"
        >
          <DeckControlButton
            v-if="slideSteps > 0"
            :label="t('editor.preview.fragmentSteps')"
            :tip="fragmentSteps ? t('editor.preview.fragmentStepsActive') : undefined"
            :pressed="fragmentSteps"
            @click="toggleFragmentSteps"
          >
            <UIcon name="i-lucide-step-forward" />
          </DeckControlButton>
          <DeckControlButton
            :label="t('editor.preview.followCursor')"
            :tip="followCursor ? t('editor.preview.followCursorActive') : undefined"
            :pressed="followCursor"
            @click="toggleFollow"
          >
            <UIcon name="i-lucide-crosshair" />
          </DeckControlButton>
          <template v-if="$slots.commands">
            <span class="editor-stage__separator" />
            <slot
              name="commands"
              :slide-hash="cursorSlideHash"
            />
          </template>
        </div>
      </div>

      <div class="editor-stage__area">
        <div
          ref="previewFrame"
          class="editor-stage__frame"
          :class="{ 'editor-stage__frame--editable': editorWritable, 'editor-stage__frame--dragged': fileDragged, 'editor-stage__frame--drop': fileOverSlide }"
          :aria-busy="previewPending"
          tabindex="0"
          role="group"
          :aria-label="t('editor.preview.frame')"
          @click="onPreviewClick"
          @dblclick="onPreviewDoubleClick"
        >
          <!-- Client-only: the preview is driven by CodeMirror input + an async
             client-side reparse, so `preview` is always null on the server.
             SSR-ing it renders the placeholder, then hydration swaps to Reveal:
             a mismatch that crashes the minified prod build.
             The frame keeps the slide view at every width: Reveal lays a deck
             narrower than `scrollActivationWidth` (435px) out as its scroll
             view, a column of pages the frame cannot show. The status bar
             gives the slide number, so Reveal's number and progress bar stay
             off; its arrows open a slide and put the caret at its text.
             Reveal reads the keyboard while the frame holds the
             focus, given by a click or by Tab (`keyboardCondition`), so a key
             typed elsewhere in the page stays there. -->
          <ClientOnly>
            <RevealPresentation
              v-if="preview?.slides?.length"
              ref="previewInstance"
              :key="renderKey(preview.metadata)"
              :theme="preview.metadata.theme"
              :config="{ ...preview.metadata.reveal, fragments: previewFragments, scrollActivationWidth: null, controls: true, slideNumber: false, progress: false, embedded: true, keyboardCondition: previewHasFocus }"
              :lang="preview.metadata.lang"
              :code="preview.metadata.code"
              :controls="false"
              @ready="onPreviewReady"
            >
              <RevealSlides :presentation-data="preview" />
            </RevealPresentation>
            <div
              v-else-if="previewParsed && !previewPending"
              class="h-full grid place-items-center text-muted text-sm p-8 text-center"
            >
              {{ t('editor.preview.placeholder') }}
            </div>
            <!-- Out of the transformed frame, so that its fixed position is the window's. -->
            <Teleport to="body">
              <LayoutProbe
                v-if="layoutProbe.data.value"
                ref="layoutProbeInstance"
                :key="renderKey(layoutProbe.data.value.metadata)"
                :data="layoutProbe.data.value"
              />
            </Teleport>
          </ClientOnly>
          <UBadge
            v-if="previewFragments && slideSteps > 0"
            icon="i-lucide-step-forward"
            :label="`${stepShown}/${slideSteps}`"
            color="neutral"
            variant="solid"
            size="sm"
            class="absolute right-2 bottom-2 z-30 rounded-full tabular-nums pointer-events-none"
            role="status"
            :aria-label="t('editor.preview.step', { shown: stepShown, total: slideSteps })"
          />
          <UProgress
            v-if="previewPending"
            :model-value="null"
            size="2xs"
            class="absolute inset-x-0 top-0 z-30 pointer-events-none"
            :ui="{ base: 'rounded-none bg-transparent' }"
          />
        </div>
      </div>
    </section>
  </UDashboardGroup>

  <EditorSymbolSlideover
    v-if="symbolsOffered.length"
    v-model:open="symbolsOpen"
    v-model:kind="symbolsKind"
    :kinds="symbolsOffered"
    :view="editorView"
    :cursor="cursorPos"
    :disabled="!editorWritable"
    :pictograms="pictograms"
  />

  <EditorHelpSlideover
    v-model:open="helpOpen"
    :parser="parserId"
    :disabled="!editorWritable"
    :autosave="autosave"
    :saves="hostKeys.some(({ key }) => key === 'Mod-s')"
    :docs-url="docsUrl"
    @insert="insertFromHelp"
  />
</template>

<style scoped>
.editor-stage {
  container-type: inline-size;
  background: #e4e4e7;
}

.dark .editor-stage {
  background: #0e0e11;
}

/* The geometry of the editor (utils/editor-theme.ts): its 58px gutters, its
   lines of 21px in 13px type, 8px of padding above the text and at its start. */
.editor-source-pending {
  position: absolute;
  inset: 0;
  overflow: hidden;
  /* The editor keeps room for its scrollbar, which narrows its lines. */
  scrollbar-gutter: stable;
  background: var(--ui-bg);
}

.editor-source-pending pre {
  margin: 0;
  padding: 8px 16px 0 66px;
  font: 13px/21px ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
  color: var(--ui-text-muted);
  white-space: pre;
}

.editor-source-pending--wrap pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* The band above the slide grows with its rows; the slide takes the rest. */
.editor-stage__top {
  position: relative;
  z-index: 10;
  padding: 12px 12px 0;
  display: flex;
  /* A list that wraps goes below the commands: its row comes second from the top. */
  flex-wrap: wrap-reverse;
  align-items: center;
  gap: 8px;
}

.editor-stage__issues {
  /* A list wider than the room beside the commands takes its own row below them. */
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

/* The same bar as the deck page's commands, always open. */
.editor-stage__controls {
  flex: none;
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  background: rgba(22, 22, 26, 0.86);
  border-radius: 10px;
  /* The ring keeps the bar visible on the dark stage. */
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 6px 24px rgba(0, 0, 0, 0.25);
}

.editor-stage__separator {
  width: 1px;
  height: 20px;
  margin: 0 2px;
  background: rgba(255, 255, 255, 0.18);
}

.editor-stage__controls > :deep(.deck-control:nth-last-child(-n + 2) .deck-control__tip) {
  right: 0;
  left: auto;
  transform: none;
}

/* The tooltips of the two toggles start at their left edge, so they stay inside the pane on a narrow screen. */
.editor-stage__controls > :deep(.deck-control:nth-child(-n + 2) .deck-control__tip) {
  right: auto;
  left: 0;
  transform: none;
}

/* On a stage that the bar would pass with its longest labels and the steps of a
   slide, a labelled command that another one follows shows its icon, and its
   tooltip names it: the last one says which version it presents. */
@container (max-width: 620px) {
  .editor-stage__controls :deep(.deck-control--labelled:has(~ .deck-control--labelled)) {
    padding: 0 8px;
  }

  .editor-stage__controls :deep(.deck-control--labelled:has(~ .deck-control--labelled) .deck-control__label) {
    display: none;
  }
}

/* A narrow stage keeps the bar to itself, with icons alone, and puts the list below it. */
@container (max-width: 500px) {
  .editor-stage__issues {
    flex-basis: 100%;
  }

  .editor-stage__controls :deep(.deck-control--labelled) {
    padding: 0 8px;
  }

  .editor-stage__controls :deep(.deck-control--labelled .deck-control__label) {
    display: none;
  }
}

.editor-stage__area {
  position: relative;
  flex: 1;
  min-height: 0;
  container-type: size;
}

/* The slide at the largest size that fits below the band, in its proportions. */
.editor-stage__frame {
  position: absolute;
  top: 50%;
  left: 50%;
  width: min(calc(100cqw - 48px), calc((100cqh - 48px) * var(--ratio)));
  aspect-ratio: var(--ratio);
  overflow: hidden;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
  transform: translate(-50%, -50%);
}

/* The preview's frames would take the pointer from a drag of the pane edge. */
[data-dragging='true'] ~ .editor-stage {
  pointer-events: none;
}

/* A frame of the slide would open the file dragged over it. */
.editor-stage__frame--dragged :deep(iframe) {
  pointer-events: none;
}

.editor-stage__frame--drop,
.editor-stage__frame:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.editor-stage__frame :deep(.reveal) {
  height: 100%;
}

/* On a deck the person may change, the texts of the slide a double-click
   edits, the innermost one under the pointer. Reveal scales the slide by
   `--slide-scale`: the outlines keep their width on screen. */
.editor-stage__frame--editable :deep(section.present [data-source-text]:hover:not(:has([data-source-text]:hover, .slide-text-field))) {
  outline: calc(1px / var(--slide-scale, 1)) solid color-mix(in srgb, var(--ui-primary) 50%, transparent);
  outline-offset: calc(2px / var(--slide-scale, 1));
  border-radius: calc(2px / var(--slide-scale, 1));
}

/* An unknown component of the deck, which the preview frames and names on
   hover (docs/decisions/0020): inside the box of the element, so the slide
   keeps the layout and the text of the published deck. */
.editor-stage__frame :deep([data-unknown-component]) {
  outline: calc(1px / var(--slide-scale, 1)) dashed var(--ui-primary);
  outline-offset: calc(2px / var(--slide-scale, 1));
}

.editor-stage__frame :deep([data-unknown-label]) {
  position: relative;
}

.editor-stage__frame :deep([data-unknown-label]:hover)::before {
  content: attr(data-unknown-label);
  position: absolute;
  top: 0;
  inset-inline-end: 0;
  padding: calc(2px / var(--slide-scale, 1)) calc(6px / var(--slide-scale, 1));
  font: 600 calc(12px / var(--slide-scale, 1)) / 1.3 var(--app-font-family, system-ui, sans-serif);
  color: var(--ui-text-inverted);
  background: var(--ui-primary);
  pointer-events: none;
}

/* The field keeps the place of the text, after the box of a task. */
.editor-stage__frame :deep(.slide-text-field) {
  display: inline-block;
  max-width: 100%;
  min-width: 2ch;
  vertical-align: top;
  white-space: pre-wrap;
  cursor: text;
}

.editor-stage__frame :deep(.slide-text-field[contenteditable]) {
  outline: calc(2px / var(--slide-scale, 1)) solid var(--ui-primary);
  outline-offset: calc(2px / var(--slide-scale, 1));
  border-radius: calc(2px / var(--slide-scale, 1));
}

/* Below the md width the panes stack: the stage comes first and is as tall as
   the slide at the full width, with the same margin. */
@media (width < 48rem) {
  .editor-stage {
    flex: none;
    order: -1;
  }

  .editor-stage__area {
    flex: none;
    height: calc((100cqw - 48px) / var(--ratio) + 48px);
  }
}
</style>
