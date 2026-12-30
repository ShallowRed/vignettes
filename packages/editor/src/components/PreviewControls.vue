<script setup lang="ts">
/**
 * The bar of the preview: its two toggles, then the commands of the host. Its
 * labels shorten with the width of the container around it, the pane of the
 * preview or the room that a host gives to the bar.
 */
defineProps<{
  /** The slide on screen shows its fragments in several steps. */
  steps: boolean
  /** The preview shows the fragments step by step. */
  fragmentSteps: boolean
  /** The preview follows the caret. */
  follow: boolean
  /** The editor is not there to take the two toggles. */
  disabled?: boolean
}>()

const emit = defineEmits<{
  toggleSteps: []
  toggleFollow: []
}>()

defineSlots<{ commands?: () => unknown }>()

const { t } = useI18n()
</script>

<template>
  <div
    class="preview-controls"
    role="toolbar"
    :aria-label="t('editor.preview.controls')"
  >
    <DeckControlButton
      v-if="steps"
      :label="t('editor.preview.fragmentSteps')"
      :tip="fragmentSteps ? t('editor.preview.fragmentStepsActive') : undefined"
      :pressed="fragmentSteps"
      :disabled="disabled"
      @click="emit('toggleSteps')"
    >
      <UIcon name="i-lucide-step-forward" />
    </DeckControlButton>
    <DeckControlButton
      :label="t('editor.preview.followCursor')"
      :tip="follow ? t('editor.preview.followCursorActive') : undefined"
      :pressed="follow"
      :disabled="disabled"
      @click="emit('toggleFollow')"
    >
      <UIcon name="i-lucide-crosshair" />
    </DeckControlButton>
    <template v-if="$slots.commands">
      <span class="preview-controls__separator" />
      <slot name="commands" />
    </template>
  </div>
</template>

<style scoped>
/* The look of the commands of the deck page, always open. */
.preview-controls {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  background: rgba(22, 22, 26, 0.86);
  border-radius: 10px;
  /* The ring keeps the bar visible on the dark stage. */
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 6px 24px rgba(0, 0, 0, 0.25);
}

.preview-controls__separator {
  width: 1px;
  height: 20px;
  margin: 0 2px;
  background: rgba(255, 255, 255, 0.18);
}

.preview-controls > :deep(.deck-control:nth-last-child(-n + 2) .deck-control__tip) {
  right: 0;
  left: auto;
  transform: none;
}

/* The tooltips of the two toggles start at their left edge, so they stay inside the pane on a narrow screen. */
.preview-controls > :deep(.deck-control:nth-child(-n + 2) .deck-control__tip) {
  right: auto;
  left: 0;
  transform: none;
}

/* In a container that the bar would pass with its longest labels and the steps of a
   slide, a labelled command that another one follows shows its icon, and its
   tooltip names it: the last one says which version it presents. */
@container (max-width: 620px) {
  .preview-controls :deep(.deck-control--labelled:has(~ .deck-control--labelled)) {
    padding: 0 8px;
  }

  .preview-controls :deep(.deck-control--labelled:has(~ .deck-control--labelled) .deck-control__label) {
    display: none;
  }
}

/* A narrow container leaves the icons alone. */
@container (max-width: 500px) {
  .preview-controls :deep(.deck-control--labelled) {
    padding: 0 8px;
  }

  .preview-controls :deep(.deck-control--labelled .deck-control__label) {
    display: none;
  }
}
</style>
