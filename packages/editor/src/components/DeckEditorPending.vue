<script setup lang="ts">
import { useFileDrop } from '../composables/useFileDrop'
import { SOURCE_WIDTH } from '../composables/useSourceWidth'

/**
 * The frame of `DeckEditor` for a host that mounts it late: its two panes at
 * the place and the size of its first display. `sourceWidth` is the share of the
 * source pane, in percent, for a host that knows it before the editor.
 */
const { sourceWidth = SOURCE_WIDTH.initial } = defineProps<{ sourceWidth?: number }>()
const { t } = useI18n()
useFileDrop()
</script>

<template>
  <div
    role="status"
    class="flex-1 min-h-0 flex max-md:flex-col-reverse"
  >
    <p
      class="flex-1 md:flex-none md:w-(--source-width) grid place-items-center p-4 text-sm text-muted bg-default border-default max-md:border-t md:border-e"
      :style="{ '--source-width': `${sourceWidth}%` }"
    >
      {{ t('editor.page.editorLoading') }}
    </p>
    <!-- Stacked, as tall as the stage of the editor: the slide of the default size at the full width, its margins and the band of the commands. -->
    <div class="flex-1 bg-accented dark:bg-muted max-md:flex-none max-md:h-[calc((100vw-48px)/1.5+104px)]" />
  </div>
</template>
