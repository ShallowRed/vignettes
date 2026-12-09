<script setup lang="ts">
import type { SourceKind } from '../../utils/landing-highlight'

// The source of a deck as the editor of the studio shows it: numbered lines,
// colored by kind, in a view of a fixed height that follows the text while it
// is typed. Its slot lies over the text, for a field the visitor types in.
const props = defineProps<{
  text: string
  /** The lines the view shows on a narrow screen, where the source stands above its slide. */
  rows: number
  /** Where each caret stands in the text, under the name of the person who holds it, in the color of that person, the name written in `ink`; one caret at the end when absent, none when empty. */
  carets?: { at: number, name?: string, color?: string, ink?: string }[]
  /** The scroll of the field that lies over the text, which the view follows. */
  top?: number
  /** A place in the text that the view keeps in sight, for a change made inside a text already written. */
  focus?: number
}>()

type Piece = { text: string, kind: SourceKind, caret?: undefined } | { caret: { name?: string, color?: string, ink?: string } }

const lines = computed(() => {
  const carets = props.carets ?? [{ at: props.text.length }]
  let from = 0
  return highlightDeck(props.text).map((tokens) => {
    const pieces: Piece[] = []
    let at = from
    for (const token of tokens) {
      // A caret stands before the token that starts where it is, or cuts the token it is in.
      const cuts = carets.filter(caret => caret.at >= at && caret.at < at + token.text.length).sort((a, b) => a.at - b.at)
      let done = 0
      for (const caret of cuts) {
        if (caret.at - at > done)
          pieces.push({ text: token.text.slice(done, caret.at - at), kind: token.kind })
        pieces.push({ caret })
        done = caret.at - at
      }
      pieces.push({ text: token.text.slice(done), kind: token.kind })
      at += token.text.length
    }
    pieces.push(...carets.filter(caret => caret.at === at).map(caret => ({ caret })))
    from = at + 1
    return pieces
  })
})

// Text added at the end is typed: the view shows its last lines, as an editor
// follows its caret. Any other text is shown from its first line.
const view = useTemplateRef<HTMLElement>('view')
const typing = ref(false)
let rest: ReturnType<typeof setTimeout> | undefined
watch(() => props.text, (now, before) => {
  const typed = now.length > before.length && now.startsWith(before)
  if (view.value && props.focus == null)
    view.value.scrollTop = props.top ?? (typed ? view.value.scrollHeight : 0)
  // The caret stays lit while the text is typed, and blinks once the typing rests.
  typing.value = true
  clearTimeout(rest)
  rest = setTimeout(() => (typing.value = false), 500)
}, { flush: 'post' })
watch(() => props.top, top => view.value && (view.value.scrollTop = top ?? 0))
// The line of the place to keep in sight stands at the middle of the view.
watch(() => [props.focus, props.text] as const, ([focus, text]) => {
  const line = focus == null ? undefined : view.value?.children[text.slice(0, focus).split('\n').length - 1]
  if (view.value && line) {
    const offset = line.getBoundingClientRect().top - view.value.getBoundingClientRect().top + view.value.scrollTop
    view.value.scrollTop = offset - (view.value.clientHeight - line.clientHeight) / 2
  }
}, { flush: 'post' })
onBeforeUnmount(() => clearTimeout(rest))
</script>

<template>
  <div
    class="gesture-source"
    :class="{ 'gesture-source--typing': typing }"
    :style="{ '--source-rows': rows }"
  >
    <div
      ref="view"
      class="gesture-source__view"
      :aria-hidden="$slots.default ? 'true' : undefined"
    >
      <div
        v-for="(line, index) in lines"
        :key="index"
        class="gesture-source__line"
      >
        <span class="gesture-source__number">{{ index + 1 }}</span>
        <span class="gesture-source__text"><template
          v-for="(piece, place) in line"
          :key="place"
        ><i
          v-if="piece.caret"
          class="gesture-caret"
          :data-name="piece.caret.name"
          :style="piece.caret.color && { '--caret': piece.caret.color, '--caret-ink': piece.caret.ink }"
        /><span
          v-else
          :class="`gesture-token--${piece.kind}`"
        >{{ piece.text }}</span></template></span>
      </div>
    </div>
    <div
      v-if="$slots.default"
      class="gesture-source__over"
    >
      <slot />
    </div>
  </div>
</template>
