<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'

// One command of the deck controls bar: an icon, or an icon and a label for the
// command the bar puts forward, with a tooltip naming the command and its key.
// `pressed` stays undefined on a command that is no toggle, so the button has no `aria-pressed`.
const props = withDefaults(defineProps<{
  label: string
  shortcut?: string
  /** A link instead of a button. */
  to?: string
  /** Opens the link in a new tab, which learns nothing of the page of the deck. */
  newTab?: boolean
  /** Shows the label beside the icon, on a light background. */
  primary?: boolean
  /** Shows the label beside the icon, as the other commands. */
  labelled?: boolean
  /** Draws a dot for a state worth noticing: on the icon, or on the corner of a command with a label. */
  badge?: boolean
  /** A command that cannot run now: it keeps the focus, and its tooltip says why. */
  disabled?: boolean
  /** A command that turns a setting on and off, shown pressed while it is on. */
  pressed?: boolean
  /** The text of the tooltip when it says more than the label, such as the state of a toggle. */
  tip?: string
}>(), { pressed: undefined })

const emit = defineEmits<{ click: [event: MouseEvent] }>()

function run(event: MouseEvent) {
  if (!props.disabled)
    emit('click', event)
}

const TIP_MARGIN_PX = 8
const tipRef = useTemplateRef<HTMLElement>('tipElement')

// The tooltip stops at the right edge of its bar and at the left edge of the
// window. It starts to show after its delay, when the bar has taken its width,
// and takes its place again when its text changes under the pointer.
function placeTip() {
  const tip = tipRef.value!
  tip.style.translate = ''
  const { left, right } = tip.getBoundingClientRect()
  const end = tip.closest('[role="toolbar"]')?.getBoundingClientRect().right ?? window.innerWidth
  tip.style.translate = `${Math.max(Math.min(0, end - right), TIP_MARGIN_PX - left)}px`
}
watch(() => props.tip ?? props.label, placeTip, { flush: 'post' })
</script>

<template>
  <component
    :is="to && !disabled ? 'a' : 'button'"
    :href="disabled ? undefined : to"
    :type="to && !disabled ? undefined : 'button'"
    :target="newTab ? '_blank' : undefined"
    :rel="newTab ? 'noopener noreferrer' : undefined"
    :aria-disabled="disabled || undefined"
    class="deck-control"
    :class="{ 'deck-control--primary': primary, 'deck-control--labelled': labelled, 'deck-control--pressed': pressed }"
    :aria-label="label"
    :aria-pressed="pressed"
    @click="run"
  >
    <slot />
    <span
      v-if="primary || labelled"
      class="deck-control__label"
    >{{ label }}</span>
    <span
      v-if="badge"
      class="deck-control__badge"
    />
    <span
      ref="tipElement"
      class="deck-control__tip"
      role="tooltip"
      @transitionstart="placeTip"
    >{{ tip ?? label }}<kbd v-if="shortcut">{{ shortcut }}</kbd></span>
  </component>
</template>

<style scoped>
.deck-control {
  position: relative;
  /* A link takes the size of a button, and neither shrinks under its content. */
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-width: 36px;
  height: 36px;
  padding: 0 8px;
  font: 600 14px/1 system-ui, sans-serif;
  color: #fff;
  text-decoration: none;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 7px;
}

.deck-control:hover,
.deck-control:focus-visible {
  color: #fff;
  text-decoration: none;
  background: rgba(255, 255, 255, 0.14);
  outline: none;
}

.deck-control :deep(svg),
.deck-control :deep(.iconify) {
  width: 18px;
  height: 18px;
  flex: none;
}

/* The colors alone fade: the tooltip, which says why the command cannot run, stays readable. */
.deck-control[aria-disabled="true"] {
  color: rgba(255, 255, 255, 0.45);
  cursor: default;
}

.deck-control[aria-disabled="true"]:hover:where(:not(:focus-visible)) {
  background: transparent;
}

.deck-control--pressed {
  color: #8fb8ff;
  background: rgba(255, 255, 255, 0.14);
}

.deck-control--pressed:hover,
.deck-control--pressed:focus-visible {
  color: #8fb8ff;
  background: rgba(255, 255, 255, 0.24);
}

.deck-control--labelled,
.deck-control--primary {
  padding: 0 12px 0 10px;
}

.deck-control--primary {
  color: #16161a;
  background: #fff;
}

.deck-control--primary:hover,
.deck-control--primary:focus-visible {
  color: #16161a;
  background: #e8e8ec;
}

.deck-control--primary:focus-visible {
  outline: 2px solid #8fb8ff;
  outline-offset: 1px;
}

.deck-control--primary[aria-disabled="true"],
.deck-control--primary[aria-disabled="true"]:hover {
  color: #16161a;
  background: rgba(255, 255, 255, 0.45);
}

.deck-control__badge {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 7px;
  height: 7px;
  background: #f5a524;
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(22, 22, 26, 0.86);
}

.deck-control--labelled .deck-control__badge,
.deck-control--primary .deck-control__badge {
  top: -3px;
  right: -3px;
  width: 10px;
  height: 10px;
}

.deck-control__tip {
  position: absolute;
  top: calc(100% + 10px);
  left: 50%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 9px;
  font-size: 13px;
  font-weight: 500;
  width: max-content;
  max-width: min(240px, calc(100vw - 32px));
  white-space: normal;
  color: #fff;
  pointer-events: none;
  background: #16161a;
  border-radius: 6px;
  opacity: 0;
  transform: translateX(-50%);
  transition: opacity 120ms ease;
}

.deck-control:hover .deck-control__tip,
.deck-control:focus-visible .deck-control__tip {
  opacity: 1;
  transition-delay: 300ms;
}

.deck-control__tip kbd {
  padding: 1px 5px;
  font: 600 11px system-ui, sans-serif;
  background: rgba(255, 255, 255, 0.16);
  border-radius: 4px;
}
</style>
