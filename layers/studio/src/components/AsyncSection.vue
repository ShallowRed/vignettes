<script setup lang="ts">
import { focusPlace, placesOfFocus } from '@vignettes/editor/focus-place'

const props = withDefaults(defineProps<{
  /** Matches Pinia Colada / useAsyncData: 'pending' until the first success. */
  status: 'pending' | 'error' | 'success' | 'idle'
  /** Passed to the error slot. */
  error?: { message?: string } | null
  /** An earlier read gave data: they stay on the page, under the error, when a later one fails. */
  loaded?: boolean
  /** Reads the data again; the default error slot shows its button when given. */
  retry?: () => unknown
  /** Ready-but-nothing-to-show: render the empty slot instead of the default. */
  empty?: boolean
  /** Copy for the default empty slot. */
  emptyIcon?: string
  emptyTitle?: string
  emptyDescription?: string
}>(), {
  error: null,
  loaded: false,
  retry: undefined,
  empty: false,
  emptyIcon: 'i-lucide-inbox',
  emptyTitle: undefined,
  emptyDescription: undefined,
})

// Declarative async-state boundary: one grammar for every data view. Render the
// default slot when the data is ready; otherwise fall through pending → error →
// empty. With `loaded`, an error shows above the content.
// Each state has a sensible default and a named slot to override:
//   <AsyncSection :status :error :empty="items.length === 0">
//     ...ready content...
//     <template #empty> ...contextual empty... </template>
//   </AsyncSection>
const { t } = useI18n()

// The button leaves the page with the notice when the data come back.
async function readAgain() {
  const places = placesOfFocus()
  await props.retry?.()
  await nextTick()
  if (document.activeElement === document.body)
    focusPlace(places)
}
</script>

<template>
  <slot
    v-if="status === 'pending' || status === 'idle'"
    name="pending"
  >
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      <USkeleton
        v-for="i in 6"
        :key="i"
        class="h-36 rounded-lg"
      />
    </div>
  </slot>

  <template v-else>
    <slot
      v-if="status === 'error'"
      name="error"
      :error="error"
    >
      <ActionNotice
        :tone="loaded ? 'warn' : 'critical'"
        :title="loaded ? t('common.refreshError.title') : t('common.loadError.title')"
        :description="loaded ? undefined : t('common.loadError.description')"
      >
        <UButton
          v-if="retry"
          :label="t('common.actions.retry')"
          icon="i-lucide-rotate-ccw"
          color="neutral"
          variant="subtle"
          @click="readAgain"
        />
      </ActionNotice>
    </slot>

    <template v-if="status !== 'error' || loaded">
      <slot
        v-if="empty"
        name="empty"
      >
        <UEmpty
          :icon="emptyIcon"
          :title="emptyTitle ?? t('common.empty.title')"
          :description="emptyDescription"
          variant="naked"
          size="lg"
        />
      </slot>

      <slot v-else />
    </template>
  </template>
</template>
