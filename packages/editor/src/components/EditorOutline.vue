<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { OutlineEdit, OutlineSlide, ParserId } from '@vignettes/core/deck'
import type { PresentationData, Slide } from '@vignettes/nuxt/types'
import type { ObjectDirective } from 'vue'
import type { EditorHistory } from '../composables/useEditorHistory'
import { runScopeHandlers } from '@codemirror/view'
import { deckOutline, duplicateEdit, moveStackEdit, parserIdFor, removeEdit, renameChange, splitFrontmatter } from '@vignettes/core/deck'
import { deckBrand, showsBrand, withBrand } from '@vignettes/core/render'
import { EDITOR_TEXT } from '../utils/editor-layout'
import { dropPlace, OUTLINE_DRAG_TYPE, outlineTransaction, undoNotices } from '../utils/editor-outline'

// The outline of the deck beside the source: one row per slide, the vertical
// slides under their stack. A row of a stack moves, copies and removes the
// whole stack; a vertical row copies and removes its slide. Every edit is a
// change of the text, computed by the deck core on the text of the editor.
const props = defineProps<{
  view?: EditorView
  /** The slide of the caret, which the outline marks. */
  cursorSlide: { h: number, v: number }
  writable: boolean
  history: EditorHistory
  /** The deck the preview draws, from which the thumbnails take their slides. */
  preview?: PresentationData | null
  /** The size of a slide of the deck, in pixels. */
  slideSize: { width: number, height: number }
}>()

const emit = defineEmits<{ close: [] }>()

/** The rows show a thumbnail of their slide above their title. */
const thumbnails = defineModel<boolean>('thumbnails', { default: false })

const { t, locale } = useI18n()
const toast = useToast()
const { refused } = useRefusedText()
const text = inject(EDITOR_TEXT, ref(''))

interface Row extends OutlineSlide {
  number: number
  label: string
  /** The row stands for a stack of several slides. */
  stack: boolean
}

// The rows and their edits cut the deck with the parser of the current text.
const parser = computed(() => parserIdFor(splitFrontmatter(text.value).data))
const outline = computed(() => deckOutline(text.value, parser.value))
const stackCount = computed(() => new Set(outline.value.map(slide => slide.h)).size)
const rows = computed<Row[]>(() => outline.value.map((slide, index) => ({
  ...slide,
  number: index + 1,
  label: slide.title?.text || t('editor.outline.untitled'),
  stack: slide.v === 0 && outline.value.some(other => other.h === slide.h && other.v > 0),
})))
// A row renders again only when what it shows changes (`rowMemo`). The offsets
// of its slide in the text move at each key typed above it, so a handler that
// reads an offset looks the row up again in `rows`.
const latest = (row: Row) => rows.value.find(other => other.h === row.h && other.v === row.v) ?? row
const isCurrent = (row: Row) => row.h === props.cursorSlide.h && row.v === props.cursorSlide.v
// One row takes the focus at a time; the arrows move it.
const focused = ref<{ h: number, v: number } | null>(null)
const list = useTemplateRef<HTMLElement>('list')

// ── Thumbnails ───────────────────────────────────────────────────────────────

// The parse keeps the object of a slide whose text is unchanged, and of the
// metadata whose content is unchanged: a thumbnail whose slide and metadata
// keep their object is left as it is.
const metadata = computed(() => props.preview?.metadata)
// A thumbnail draws its slide alone, which would take the bloc marque of a title slide.
const branded = computed(() => metadata.value && withBrand(metadata.value, true))
const unbranded = computed(() => metadata.value && withBrand(metadata.value, false))
const brand = computed(() => metadata.value && deckBrand(metadata.value))

function metadataOf(row: Row) {
  return showsBrand(brand.value, props.preview?.slides ?? [], row.h, row.v) ? branded.value : unbranded.value
}

function slideOf(row: Row): Slide | undefined {
  const section = props.preview?.slides[row.h]
  return section?.verticalSlides?.length ? section.verticalSlides[row.v] : row.v === 0 ? section : undefined
}

// The rows in view, with a margin, by their place: the others keep an empty frame.
const inView = ref(new Set<string>())
const shown = (row: Row) => inView.value.has(`${row.h}.${row.v}`)
// The rows of the list, each added when it mounts and removed when it unmounts.
const rowElements = new Set<HTMLElement>()
let viewObserver: IntersectionObserver | undefined

function observeRows() {
  viewObserver?.disconnect()
  viewObserver = undefined
  inView.value = new Set()
  if (!thumbnails.value || !list.value)
    return
  viewObserver = new IntersectionObserver((entries) => {
    const next = new Set(inView.value)
    for (const entry of entries) {
      const key = (entry.target as HTMLElement).dataset.row!
      if (entry.isIntersecting)
        next.add(key)
      else
        next.delete(key)
    }
    inView.value = next
  }, { root: list.value, rootMargin: '200px 0px' })
  rowElements.forEach(element => viewObserver!.observe(element))
}

const vObserveRow: ObjectDirective<HTMLElement> = {
  mounted(element) {
    rowElements.add(element)
    viewObserver?.observe(element)
  },
  beforeUnmount(element) {
    rowElements.delete(element)
    viewObserver?.unobserve(element)
  },
}

// The list is created again when the deck goes from no slide to one.
watch([thumbnails, list], observeRows, { flush: 'post' })
onBeforeUnmount(() => viewObserver?.disconnect())

// The row of the caret stays in view while the person writes.
watch(() => [props.cursorSlide.h, props.cursorSlide.v, thumbnails.value], () => {
  if (!thumbnails.value)
    return
  nextTick(() => list.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }))
})

// ── Edits ────────────────────────────────────────────────────────────────────

/** Sends the edit `build` computes on the text of the editor; an edit that would change the slides of the deck is refused. */
function send(build: (doc: string, parser: ParserId) => OutlineEdit | undefined): boolean {
  const view = props.view
  if (!view || !props.writable)
    return false
  const doc = view.state.doc.toString()
  const edit = build(doc, parser.value)
  if (!edit) {
    toast.add({ title: t('editor.outline.refused'), icon: 'i-lucide-triangle-alert', color: 'warning' })
    return false
  }
  props.history.write(view, outlineTransaction(edit))
  return true
}

function move(row: Row, to: number) {
  if (send((doc, parser) => moveStackEdit(doc, parser, row.h, to)))
    focusLater(to, 0)
}

function duplicate(row: Row) {
  if (send((doc, parser) => duplicateEdit(doc, parser, row.h, row.v)))
    focusLater(row.v === 0 ? row.h + 1 : row.h, row.v === 0 ? 0 : row.v + 1)
}

// The notice of a removal offers to undo it until the next change of this tab.
const notices = undoNotices(toast, () => props.history.changes())
function remove(row: Row) {
  if (!send((doc, parser) => removeEdit(doc, parser, row.h, row.v)))
    return
  notices.show({
    title: t(row.stack ? 'editor.outline.removedStack' : 'editor.outline.removed'),
    icon: 'i-lucide-trash-2',
    duration: 10000,
    actions: [{ label: t('editor.outline.undo'), icon: 'i-lucide-undo-2', color: 'neutral', variant: 'outline', onClick: () => props.history.undo() }],
  })
}

onBeforeUnmount(() => notices.close())
watch(() => props.writable, (writable) => {
  if (!writable)
    notices.close()
})

function select(stale: Row) {
  const row = latest(stale)
  focused.value = { h: row.h, v: row.v }
  props.view?.dispatch({ selection: { anchor: row.contentFrom }, scrollIntoView: true })
}

// ── Renaming ─────────────────────────────────────────────────────────────────

/**
 * A rename in progress: `written` is the source of the title it started from,
 * `shown` that source on one line, as the field shows it, and `value` the
 * text of the field.
 */
interface Renaming {
  h: number
  v: number
  value: string
  shown: string
  written: string
}

const renaming = ref<Renaming | null>(null)
const renameInput = useTemplateRef<{ inputRef?: HTMLInputElement }[]>('renameInput')

function startRename(stale: Row) {
  const row = latest(stale)
  if (!props.writable || !row.title)
    return
  const written = text.value.slice(row.title.from, row.title.to)
  const shown = written.replace(/\s*\n\s*/g, ' ')
  renaming.value = { h: row.h, v: row.v, value: shown, shown, written }
  nextTick(() => renameInput.value?.[0]?.inputRef?.select())
}

// Enter gives the focus back to the row; a blur leaves it where it goes.
function commitRename(refocus: boolean) {
  const current = renaming.value
  renaming.value = null
  if (!current)
    return
  if (refocus)
    focusLater(current.h, current.v)
  const view = props.view
  if (!view || !props.writable || current.value === current.shown)
    return
  const doc = view.state.doc.toString()
  const change = renameChange(doc, parser.value, current.h, current.v, current.written, current.value)
  if (typeof change === 'object')
    props.history.write(view, outlineTransaction({ changes: [change] }))
  else if (change)
    refused(change, current.value)
}

// A blur from leaving the window keeps the rename, which the field holds again on return.
function onRenameBlur() {
  if (document.hasFocus())
    commitRename(false)
}

function cancelRename() {
  const current = renaming.value
  renaming.value = null
  if (current)
    focusLater(current.h, current.v)
}

// ── Keyboard ─────────────────────────────────────────────────────────────────

const tabStop = (row: Row) => focused.value ? row.h === focused.value.h && row.v === focused.value.v : isCurrent(row)

function focusLater(h: number, v: number) {
  focused.value = { h, v }
  nextTick(() => list.value?.querySelector<HTMLElement>(`[data-slide="${h}.${v}"]`)?.focus())
}

function onKeydown(event: KeyboardEvent, row: Row, index: number) {
  // The undo and redo keys of the editor, which acts on the same text.
  if (props.view && (event.metaKey || event.ctrlKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
    if (runScopeHandlers(props.view, event, 'editor'))
      event.preventDefault()
    return
  }
  const vertical = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
  if (vertical && event.altKey) {
    event.preventDefault()
    const to = row.h + vertical
    if (props.writable && row.v === 0 && to >= 0 && to < stackCount.value)
      move(row, to)
    return
  }
  const next = vertical ? rows.value[index + vertical] : event.key === 'Home' ? rows.value[0] : event.key === 'End' ? rows.value.at(-1) : undefined
  if (next) {
    event.preventDefault()
    focusLater(next.h, next.v)
  }
  else if (event.key === 'F2') {
    event.preventDefault()
    startRename(row)
  }
}

// ── Drag and drop ────────────────────────────────────────────────────────────

const dragged = ref<number | null>(null)
const drop = ref<{ h: number, after: boolean } | null>(null)

function onDragStart(event: DragEvent, row: Row) {
  if (!event.dataTransfer)
    return
  event.dataTransfer.setData(OUTLINE_DRAG_TYPE, String(row.h))
  event.dataTransfer.effectAllowed = 'move'
  dragged.value = row.h
}

// A drop on the upper half of the first row of a stack goes before it, anywhere else on the stack after it.
function onDragOver(event: DragEvent, row: Row) {
  if (dragged.value === null || !event.dataTransfer?.types.includes(OUTLINE_DRAG_TYPE))
    return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  drop.value = { h: row.h, after: row.v > 0 || event.clientY > box.top + box.height / 2 }
}

function onDrop(event: DragEvent) {
  const from = dragged.value
  const target = drop.value
  onDragEnd()
  if (from === null || !target)
    return
  event.preventDefault()
  const to = dropPlace(from, target)
  const row = rows.value.find(entry => entry.h === from && entry.v === 0)
  if (row && to !== from)
    move(row, to)
}

function onDragEnd() {
  dragged.value = null
  drop.value = null
}

const lastOfStack = (row: Row) => !rows.value.some(other => other.h === row.h && other.v > row.v)
function dropClass(row: Row) {
  return {
    'is-drop-before': drop.value?.h === row.h && !drop.value.after && row.v === 0,
    'is-drop-after': drop.value?.h === row.h && drop.value.after && lastOfStack(row),
  }
}

// The row whose menu is open: an entry closes it before its edit changes the
// rows, so that the menu does not stay open on the row that takes its place.
const openMenu = ref<string | null>(null)
// A row is its place and its title: a menu open on a row closes when another
// person's edit gives that place to another slide.
const rowKey = (row: Row) => `${row.h}.${row.v}:${row.label}`

function menu(row: Row): DropdownMenuItem[][] {
  const entry = (action: () => void) => () => {
    openMenu.value = null
    action()
  }
  return [
    [
      ...(row.title ? [{ label: t('editor.outline.rename'), icon: 'i-lucide-pencil', onSelect: entry(() => startRename(row)) }] : []),
      { label: t(row.stack ? 'editor.outline.duplicateStack' : 'editor.outline.duplicate'), icon: 'i-lucide-copy', onSelect: entry(() => duplicate(row)) },
    ],
    ...(row.v === 0
      ? [[
          { label: t('editor.outline.moveUp'), icon: 'i-lucide-arrow-up', disabled: row.h === 0, onSelect: entry(() => move(row, row.h - 1)) },
          { label: t('editor.outline.moveDown'), icon: 'i-lucide-arrow-down', disabled: row.h === stackCount.value - 1, onSelect: entry(() => move(row, row.h + 1)) },
        ]]
      : []),
    [{ label: t(row.stack ? 'editor.outline.removeStack' : 'editor.outline.remove'), icon: 'i-lucide-trash-2', color: 'error' as const, disabled: row.v === 0 && stackCount.value === 1, onSelect: entry(() => remove(row)) }],
  ]
}

// A menu gives the focus back to its button when it closes, unless a rename takes it.
function keepRenameFocus(event: Event) {
  if (renaming.value)
    event.preventDefault()
}

// What a row shows and what its handlers read, apart from the offsets in the text.
function rowMemo(row: Row, index: number): unknown[] {
  const editing = renaming.value?.h === row.h && renaming.value?.v === row.v
  const drops = dropClass(row)
  return [index, row.h, row.v, row.label, row.stack, Boolean(row.title), isCurrent(row), tabStop(row), dragged.value === row.h, drops['is-drop-before'], drops['is-drop-after'], Boolean(renaming.value), editing && renaming.value?.value, openMenu.value === rowKey(row), props.writable, stackCount.value, locale.value, thumbnails.value, shown(row), slideOf(row), metadataOf(row), props.slideSize.width, props.slideSize.height]
}
</script>

<template>
  <nav
    class="editor-outline flex flex-col min-h-0 bg-default"
    :aria-label="t('editor.outline.title')"
  >
    <div class="flex items-center gap-1 h-10 ps-3 pe-1 shrink-0 border-b border-default">
      <span class="flex-1 text-sm font-medium text-highlighted">{{ t('editor.outline.title') }}</span>
      <UTooltip :text="t(thumbnails ? 'editor.outline.showTitles' : 'editor.outline.showThumbnails')">
        <UButton
          :icon="thumbnails ? 'i-lucide-list' : 'i-lucide-gallery-vertical'"
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="t(thumbnails ? 'editor.outline.showTitles' : 'editor.outline.showThumbnails')"
          @click="thumbnails = !thumbnails"
        />
      </UTooltip>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="xs"
        :aria-label="t('editor.outline.close')"
        @click="emit('close')"
      />
    </div>
    <p
      v-if="!rows.length"
      class="p-3 text-sm text-muted"
    >
      {{ t('editor.outline.empty') }}
    </p>
    <ol
      v-else
      ref="list"
      class="flex-1 min-h-0 overflow-y-auto p-1.5"
      @dragleave.self="drop = null"
    >
      <li
        v-for="(row, index) in rows"
        :key="`${row.h}.${row.v}`"
        v-observe-row
        v-memo="rowMemo(row, index)"
        :data-row="`${row.h}.${row.v}`"
      >
        <div
          class="editor-outline__row relative flex rounded-md text-sm"
          :class="[
            thumbnails ? 'items-start py-1.5 pe-1.5' : 'items-center h-8 pe-1',
            isCurrent(row) ? 'bg-elevated text-highlighted font-medium' : 'text-default hover:bg-elevated/60',
            { 'opacity-50': dragged === row.h },
            dropClass(row),
          ]"
          :draggable="writable && row.v === 0 && !renaming"
          @dragstart="onDragStart($event, row)"
          @dragover="onDragOver($event, row)"
          @drop="onDrop"
          @dragend="onDragEnd"
        >
          <div
            v-if="renaming && renaming.h === row.h && renaming.v === row.v"
            class="flex flex-1 min-w-0 gap-2"
            :class="[row.v > 0 ? 'ps-7' : 'ps-1.5', thumbnails ? 'items-start' : 'items-center']"
          >
            <span class="w-5 shrink-0 text-xs text-muted tabular-nums text-end">{{ row.number }}</span>
            <span class="flex flex-col flex-1 min-w-0 gap-1">
              <OutlineThumbnail
                v-if="thumbnails"
                :slide="slideOf(row)"
                :metadata="metadataOf(row)"
                :size="slideSize"
                current
              />
              <UInput
                ref="renameInput"
                v-model="renaming.value"
                size="xs"
                class="min-w-0"
                :aria-label="t('editor.outline.renameLabel')"
                @keydown.enter.prevent="commitRename(true)"
                @keydown.escape.prevent="cancelRename"
                @blur="onRenameBlur"
              />
            </span>
          </div>
          <button
            v-else
            type="button"
            :data-slide="`${row.h}.${row.v}`"
            class="editor-outline__slide flex flex-1 min-w-0 h-full gap-2 text-start cursor-pointer focus:outline-none"
            :class="[row.v > 0 ? 'ps-7' : 'ps-1.5', thumbnails ? 'items-start' : 'items-center']"
            :tabindex="tabStop(row) ? 0 : -1"
            :aria-current="isCurrent(row) ? 'true' : undefined"
            :aria-label="t('editor.outline.slide', { number: row.number, title: row.label })"
            @click="select(row)"
            @dblclick="startRename(row)"
            @keydown="onKeydown($event, row, index)"
          >
            <span
              class="w-5 shrink-0 text-xs text-muted tabular-nums text-end"
              :class="{ 'self-start': thumbnails }"
            >{{ row.number }}</span>
            <span
              v-if="thumbnails"
              class="flex flex-col flex-1 min-w-0 gap-1"
            >
              <OutlineThumbnail
                :slide="shown(row) ? slideOf(row) : undefined"
                :metadata="metadataOf(row)"
                :size="slideSize"
                :current="isCurrent(row)"
              />
              <span
                class="truncate text-xs"
                :class="{ 'text-muted italic': !row.title }"
              >{{ row.label }}</span>
            </span>
            <span
              v-else
              class="flex-1 min-w-0 truncate"
              :class="{ 'text-muted italic': !row.title }"
            >{{ row.label }}</span>
          </button>
          <UDropdownMenu
            v-if="writable"
            :open="openMenu === rowKey(row)"
            :items="menu(row)"
            :content="{ align: 'start', onCloseAutoFocus: keepRenameFocus }"
            @update:open="(open: boolean) => { openMenu = open ? rowKey(row) : null }"
          >
            <UButton
              icon="i-lucide-ellipsis"
              color="neutral"
              variant="ghost"
              size="xs"
              class="editor-outline__menu"
              :class="{ 'absolute top-3 end-3 bg-default': thumbnails }"
              :tabindex="tabStop(row) ? 0 : -1"
              :aria-label="t('editor.outline.actions', { title: row.label })"
            />
          </UDropdownMenu>
        </div>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.editor-outline__row:has(.editor-outline__slide:focus-visible) {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}

/* The place a dragged stack takes: a straight line on the edge between two rows. */
.editor-outline__row.is-drop-before::before,
.editor-outline__row.is-drop-after::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  height: 2px;
  background: var(--ui-primary);
  pointer-events: none;
}

.editor-outline__row.is-drop-before::before {
  top: -1px;
}

.editor-outline__row.is-drop-after::after {
  bottom: -1px;
}

/* With a pointer that hovers, the menu of a row shows on that row, its focus and the current slide. */
@media (hover: hover) {
  .editor-outline__row:not(:hover, :focus-within, :has([aria-current])) .editor-outline__menu {
    opacity: 0;
  }
}
</style>
