import type { ComponentMention, DeckProblem } from '@vignettes/core/deck'
import type { SlideRenderFailure } from '@vignettes/nuxt/injection-keys'
import type { PresentationData } from '@vignettes/nuxt/types'
import type { RevealApi } from 'reveal.js'
import type { Ref, ShallowRef } from 'vue'
import type { Translate } from '../config/editor-reference'
import type { LineProblem } from '../utils/editor-problems'
import type { PlacedImage } from '../utils/preview-images'
import { completionStatus } from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'
import { checkDeck, componentMentions, deckImageSources, deckOutline, fragmentAtLine, parserIdFor, slideRanges, splitFrontmatter } from '@vignettes/core/deck'
import { DEFAULT_SLIDE_HEIGHT, DEFAULT_SLIDE_WIDTH } from '@vignettes/core/render'
import { themedReveal } from '@vignettes/core/theme'
import { useDeckImageUrl } from '@vignettes/nuxt/deck-image-url'
import { buildPresentationData } from '@vignettes/nuxt/presentation-data'
import { slideAtLine, unknownDeckComponents } from '@vignettes/nuxt/slide-map'
import { listedFrontmatterProblems } from '../utils/editor-frontmatter'
import { editorIssues } from '../utils/editor-issues'
import { jsonBlockAt } from '../utils/editor-json'
import { placeProblems, setPreviewProblems } from '../utils/editor-problems'
import { previewSourceReader } from '../utils/preview-header'
import { drawnImages, loadsImage, placedImages } from '../utils/preview-images'
import { OVERFLOW_THRESHOLD, slideOverflow, transitionsEnded } from '../utils/preview-overflow'
import { renderFailureMentions } from '../utils/render-failures'
import { labelRevealArrows } from '../utils/reveal-arrows'

/** The Reveal component of the preview. */
export interface PreviewInstance { slide: (h: number, v?: number, f?: number) => void, sync: () => void, getInstance: () => RevealApi | null }

interface EditorPreviewOptions {
  /** The template refs of the page: the slide frame, and the Reveal component in it. */
  previewFrame: Readonly<ShallowRef<HTMLElement | null>>
  previewInstance: Readonly<ShallowRef<PreviewInstance | null>>
  /** The text in the editor. */
  raw: Ref<string>
  /** The text the page loaded, which gives the slide proportions before the first parse. */
  loadedText: string
  editorView: Ref<EditorView | undefined>
  /** Themes compiled with other theme packages than those of the host page. */
  staleThemes: Readonly<Ref<readonly string[]>>
  /** The address of a documentation section, none when the host has no documentation. */
  docsUrl: (docs?: string) => string | undefined
  /** The fragments of the slide are shown step by step, a choice the host keeps. */
  fragmentSteps: Ref<boolean>
  /** The preview carries the source positions that the click and the edit on the slide read. */
  editOnSlide: Readonly<Ref<boolean>>
  t: Translate
  /** `t` with the shortcut of the suggestions, for the messages that name it. */
  tWithKeys: Translate
  /** The interface language, for the texts of the deck contract. */
  locale: Readonly<Ref<string>>
}

/**
 * The live preview of the editor: the text reparsed through the pipeline of the
 * deck routes once the typing pauses, the problems that parse found, the slide
 * that follows the caret with its fragments, and the measure of the slide on
 * screen.
 */
export function useEditorPreview(options: EditorPreviewOptions) {
  const { raw, editorView, staleThemes, fragmentSteps, t, tWithKeys, locale } = options

  const { previewFrame, previewInstance: previewRef } = options
  const previewHasFocus = () => previewFrame.value?.matches(':focus-within') ?? false

  const preview = ref<PresentationData | null>(null)
  // Before the first parse, the frontmatter of the text names the parser.
  const parserId = computed(() => preview.value
    ? parserIdFor({ parser: preview.value.metadata?.parser, syntax: preview.value.metadata?.syntax })
    : parserIdFor(splitFrontmatter(raw.value).data))

  // ── Follow the caret ───────────────────────────────────────────────────────
  // The preview navigates to the slide the caret sits in: `slideRanges` of
  // `@vignettes/core` gives the boundaries the renderer uses, and Reveal's
  // slide(h, v) opens the slide under the caret.
  const followCursor = ref(true)
  const cursorLine = ref(1)
  const cursorPos = ref(0)

  // Fragments in the preview: the slide in its final state (every fragment shown),
  // or opened at the fragment under the caret and stepped with the preview's arrows
  // as in the deck.
  function toggleFragmentSteps() {
    fragmentSteps.value = !fragmentSteps.value
  }

  // A deck whose frontmatter turns fragments off shows them all in both modes.
  const previewFragments = computed(() => fragmentSteps.value && preview.value?.metadata?.reveal?.fragments !== false)

  watch(previewFragments, (fragments) => {
    previewRef.value?.getInstance()?.configure({ fragments })
    syncPreviewToCursor()
    readSteps()
  })

  // The steps of the slide on screen: the button shows on a slide that has some,
  // and the stepped preview gives the step reached. Fragments that share an index
  // are one step.
  const slideSteps = ref(0)
  const stepShown = ref(0)
  let stepsSource: RevealApi | null = null
  function readSteps() {
    const reveal = previewRef.value?.getInstance()
    const slide = reveal?.getCurrentSlide()
    if (!reveal || !slide) {
      slideSteps.value = 0
      return
    }
    const fragments = [...slide.querySelectorAll<HTMLElement>('.fragment')]
    slideSteps.value = new Set(fragments.map((fragment, at) => fragment.dataset.fragmentIndex ?? `#${at}`)).size
    stepShown.value = (reveal.getIndices().f ?? -1) + 1
  }

  function onPreviewReady() {
    const reveal = previewRef.value?.getInstance()
    if (reveal && reveal !== stepsSource) {
      for (const event of ['slidechanged', 'fragmentshown', 'fragmenthidden'])
        reveal.on(event, readSteps)
      reveal.on('slidechanged', moveCursorToSlide)
      labelRevealArrows(reveal, t)
      stepsSource = reveal
    }
    syncPreviewToCursor()
    readSteps()
  }

  // While the author edits a text on the slide, the preview keeps the render
  // the text is typed in: no parse, no result applied, no move to the caret.
  let holds = 0

  function syncPreviewToCursor() {
    if (holds > 0)
      return
    checkSlide()
    if (!followCursor.value || !previewRef.value)
      return
    const ranges = slideRanges(raw.value, parserId.value)
    const { h, v } = slideAtLine(ranges, cursorLine.value)
    // Stepped fragments open the slide at the fragment under the caret.
    if (previewFragments.value)
      previewRef.value.slide(h, v, fragmentAtLine(raw.value, ranges, cursorLine.value))
    else
      previewRef.value.slide(h, v)
  }

  // The slide on screen, measured once the preview settles: its content that
  // reaches below the slide, by its first line, since the presentation and the
  // PDF cut it there. The images of every slide are tried at the same time.
  const overflow = ref<{ line: number, slide: number } | null>(null)
  let slideTimer: ReturnType<typeof setTimeout> | undefined
  let slideCheck = 0
  function checkSlide() {
    clearTimeout(slideTimer)
    if (holds > 0)
      return
    slideTimer = setTimeout(async () => {
      const reveal = previewRef.value?.getInstance()
      if (!reveal)
        return
      const check = ++slideCheck
      await transitionsEnded(reveal)
      if (check !== slideCheck)
        return
      const { h, v } = reveal.getIndices()
      const ranges = slideRanges(raw.value, parserId.value)
      const index = ranges.findIndex(range => range.h === h && range.v === (v ?? 0))
      const startLine = ranges[index]?.startLine
      overflow.value = startLine && slideOverflow(reveal) > OVERFLOW_THRESHOLD ? { line: startLine, slide: index + 1 } : null
      tryImages(reveal)
    }, 400)
  }

  // Track the caret line; re-sync only when it crosses into another line (typing
  // within a line shouldn't re-navigate). A click in the preview selects the
  // source of the slide on screen, which stays at its step.
  const cursorListener = EditorView.updateListener.of((update) => {
    if (!update.selectionSet && !update.docChanged)
      return
    cursorPos.value = update.state.selection.main.head
    const line = update.state.doc.lineAt(update.state.selection.main.head).number
    const moved = line !== cursorLine.value
    cursorLine.value = line
    if (moved && !update.transactions.some(transaction => transaction.isUserEvent('select.preview')))
      syncPreviewToCursor()
  })

  watch(followCursor, (on) => {
    if (on)
      syncPreviewToCursor()
  })

  // The slide under the caret, where "Présenter" opens the deck.
  const cursorSlide = computed(() => slideAtLine(slideRanges(raw.value, parserId.value), cursorLine.value))
  const cursorSlideHash = computed(() => `#/${cursorSlide.value.h}/${cursorSlide.value.v}`)
  const slideCount = computed(() => slideRanges(raw.value, parserId.value).length)
  // Whether the caret is in a `json` block, where the status bar shows the indent button.
  const cursorInJson = computed(() => Boolean(jsonBlockAt(raw.value, cursorPos.value)))
  const cursorSlideNumber = computed(() =>
    slideRanges(raw.value, parserId.value).findIndex(range => range.h === cursorSlide.value.h && range.v === cursorSlide.value.v) + 1)

  // A slide opened in the preview, by its arrows or the keyboard, puts the caret
  // at its text. While the author types, the editor holds the focus: the slide
  // the preview opens after a parse leaves the caret where it is.
  function moveCursorToSlide(event: { indexh: number, indexv: number }) {
    const view = editorView.value
    if (!view || view.hasFocus || !followCursor.value)
      return
    if (event.indexh === cursorSlide.value.h && event.indexv === cursorSlide.value.v)
      return
    const target = deckOutline(view.state.doc.toString(), parserId.value).find(slide => slide.h === event.indexh && slide.v === event.indexv)
    if (!target)
      return
    view.dispatch({
      selection: { anchor: target.contentFrom },
      effects: EditorView.scrollIntoView(target.contentFrom, { y: 'center' }),
      userEvent: 'select.preview',
    })
  }

  // The size of a slide, so the preview frame and the thumbnails match the deck.
  // Before the first parse, the server render included, it comes from the loaded
  // text: its theme's Reveal settings, then its own `reveal:`. A share of the
  // window gives the frame no size.
  const loadedReveal = computed(() => themedReveal(splitFrontmatter(options.loadedText).data))
  const previewSize = computed(() => {
    const reveal = (preview.value?.metadata?.reveal ?? loadedReveal.value) as { width?: number, height?: number }
    return { width: Number(reveal.width) || DEFAULT_SLIDE_WIDTH, height: Number(reveal.height) || DEFAULT_SLIDE_HEIGHT }
  })
  const previewRatio = computed(() => previewSize.value.width / previewSize.value.height)

  // ── Reparse ────────────────────────────────────────────────────────────────
  // The same parse path as the live routes guarantees fidelity.

  // The problems of the deck and of the frontmatter follow the current text.
  // The unknown components, which the deck draws as plain content, the
  // overflows and the other lists come from the last rendered text. A refused
  // render sets `parseFailed`, and the preview keeps the last good render.
  const frontmatterIssues = ref<Array<LineProblem & { short: string }>>([])
  const unknownMentions = ref<ComponentMention[]>([])
  const deckProblems = ref<DeckProblem[]>([])
  const parseFailed = ref(false)
  // A check names the lines that may stop the parse: its errors, and a block written under a list item.
  const parseCausePlaced = computed(() => deckProblems.value.some(problem => problem.severity === 'error' || problem.check === 'block-in-item'))
  // The editor text of the last parse applied, before `previewSource` reads it.
  const parsedText = ref('')
  // The parses that ended, applied or failed, and the return of the text the
  // preview draws; a parse that a newer one or a hold dropped does not count.
  const parseRun = ref(0)
  let generation = 0
  // The text and the stale themes of the last parse that ended, so that the
  // pause after an edit on the slide does not parse that text again.
  let parsedKey = ''
  const parseKey = () => `${raw.value}\u0000${staleThemes.value.join(',')}`
  // The text the preview draws, whose slides carry the source ranges.
  const renderedText = ref('')
  // From a change of the text to the render of its preview, a bar runs along the
  // top of the slide.
  const previewPending = ref(false)
  // Whether a parse of the text has ended: before it, an empty preview says
  // nothing about the deck.
  const previewParsed = ref(false)

  // The components of the preview that threw while they rendered, by mounted
  // deck, which `RevealSlides` reports through `SLIDE_RENDER_FAILURES`.
  const renderFailures = shallowRef(new Map<symbol, readonly SlideRenderFailure[]>())
  function reportRenderFailures(owner: symbol, failures: readonly SlideRenderFailure[]) {
    const next = new Map(renderFailures.value)
    if (failures.length)
      next.set(owner, failures)
    else
      next.delete(owner)
    renderFailures.value = next
  }

  // The images that fail to load, by the address drawn. One that loaded is not
  // loaded again; the others are after each parse, and one that never answers
  // holds none of them back.
  const imageUrl = useDeckImageUrl()
  const images = shallowRef<PlacedImage[]>([])
  const loadedImages = new Set<string>()
  const failedImages = shallowReactive(new Set<string>())
  const brokenImages = computed(() => images.value.filter(image => failedImages.has(image.address)))
  let tried = ''
  function tryImages(reveal: RevealApi) {
    const drawn = drawnImages(reveal)
    const trying = [parsedText.value, ...drawn].join('\n')
    if (trying === tried)
      return
    tried = trying
    images.value = placedImages(parsedText.value, drawn, imageUrl)
    for (const address of new Set(images.value.map(image => image.address))) {
      if (loadedImages.has(address))
        continue
      loadsImage(address).then((loads) => {
        if (loads) {
          loadedImages.add(address)
          failedImages.delete(address)
        }
        else {
          failedImages.add(address)
        }
      })
    }
  }

  // A host that gives an image its address after the parse draws it again without another one.
  watch(() => deckImageSources(parsedText.value).map(({ value }) => imageUrl(value)).join('\n'), checkSlide)

  // The frontmatter guide marks its own problems in the source pane; the list
  // shows them with the others, the most severe first.
  const previewIssues = computed(() => editorIssues(raw.value, {
    overflow: overflow.value,
    brokenImages: brokenImages.value,
    frontmatter: frontmatterIssues.value,
    unknown: unknownMentions.value,
    deck: deckProblems.value,
    rendering: renderFailureMentions(parsedText.value, parserId.value, preview.value?.slides ?? [], [...renderFailures.value.values()].flat()),
  }, t, locale.value, options.docsUrl))

  const previewSource = previewSourceReader()
  // Without the source positions, no element of the preview answers a click.
  const sourcePositions = options.editOnSlide

  async function reparse() {
    const text = raw.value
    const key = parseKey()
    const run = ++generation
    const source = previewSource(text)
    // `parseFailed` reports a failed parse; `useSlideErrorBoundary` reports the
    // errors of the render that follows.
    const data = await buildPresentationData(source, { sourcePositions: sourcePositions.value }).catch(() => null)
    if (run !== generation)
      return
    parsedKey = key
    parseRun.value++
    parseFailed.value = !data
    try {
      // The problems the text alone shows are listed even when the render refuses the text.
      deckProblems.value = checkDeck(text)
      frontmatterIssues.value = listedFrontmatterProblems(text, tWithKeys, staleThemes.value)
      if (data) {
        // Metadata whose content is unchanged keep their object: what reads them draws again only when they change.
        if (preview.value && JSON.stringify(preview.value.metadata) === JSON.stringify(data.metadata))
          data.metadata = preview.value.metadata
        preview.value = data
        renderedText.value = source
        unknownMentions.value = componentMentions(text, unknownDeckComponents(data))
        parsedText.value = text
        // Let Reveal register added/removed slides, then re-align to the caret so a
        // freshly-typed slide is reachable by the follow-cursor sync.
        await nextTick()
        previewRef.value?.sync?.()
        syncPreviewToCursor()
        readSteps()
      }
    }
    finally {
      // A text typed during the parse keeps the bar until its own render.
      if (raw.value === text) {
        previewPending.value = false
        previewParsed.value = true
      }
    }
  }

  // The marks go to the text that was parsed; a text typed since then gets its
  // own parse.
  watch([previewIssues, editorView], ([issues, view]) => {
    if (!view || view.state.doc.toString() !== parsedText.value)
      return
    const problems = issues.filter(issue => !issue.marked)
    view.dispatch({ effects: setPreviewProblems.of(placeProblems(view.state, problems)) })
  })

  // The preview renders again once the typing pauses, and waits while the list of
  // suggestions is open, so that the list answers the keys at once.
  let timer: ReturnType<typeof setTimeout> | null = null
  function scheduleReparse() {
    if (timer)
      clearTimeout(timer)
    if (holds > 0)
      return
    timer = setTimeout(() => {
      const view = editorView.value
      if (view && completionStatus(view.state) === 'active') {
        scheduleReparse()
      }
      // The text of the last parse came back: a parse under way is dropped.
      else if (parseKey() === parsedKey) {
        generation++
        previewPending.value = false
        parseRun.value++
      }
      else {
        reparse()
      }
    }, 300)
  }

  // Vue runs an immediate watcher in the server render too: the browser alone
  // parses the text, which may cost the server more than a publication allows.
  watch([raw, staleThemes], () => {
    previewPending.value = true
    if (import.meta.client)
      scheduleReparse()
  }, { immediate: true })

  /**
   * Holds the preview as it is, and gives the function that releases it. Once
   * the last hold ends, the preview parses at once a text it has not drawn.
   */
  function holdPreview(): () => void {
    holds++
    if (timer)
      clearTimeout(timer)
    clearTimeout(slideTimer)
    // A parse under way is dropped.
    generation++
    let held = true
    return () => {
      if (!held)
        return
      held = false
      holds--
      if (holds > 0)
        return
      if (previewPending.value || raw.value !== parsedText.value)
        reparse()
      else
        checkSlide()
    }
  }

  onBeforeUnmount(() => {
    clearTimeout(slideTimer)
    if (timer)
      clearTimeout(timer)
  })

  return {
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
    fragmentSteps,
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
  }
}
