<script setup lang="ts">
/**
 * Asks before the export of a deck that holds errors, and names each one. The
 * page gives `confirm` to `RevealPresentation` as its `confirmExport`.
 */
const props = defineProps<{
  /** The errors of the deck: a short text that gives the line, and what it means. */
  errors: readonly { line: number, short: string, message: string }[]
}>()

const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()

const format = ref<'pdf' | 'pptx'>('pdf')
let answer: ((go: boolean) => void) | undefined

function confirm(asked: 'pdf' | 'pptx'): Promise<boolean> {
  if (!props.errors.length)
    return Promise.resolve(true)
  // The question is open already: a second click exports nothing of its own.
  if (answer)
    return Promise.resolve(false)
  format.value = asked
  open.value = true
  return new Promise((resolve) => {
    answer = resolve
  })
}
function settle(go: boolean) {
  open.value = false
  answer?.(go)
  answer = undefined
}
watch(open, isOpen => isOpen || settle(false))

defineExpose({ confirm })
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('site.sandbox.export.title', { count: props.errors.length }, props.errors.length)"
    :description="t('site.sandbox.export.description')"
    :ui="{ wrapper: 'pe-8', footer: 'justify-end' }"
  >
    <template #body>
      <ul
        class="flex flex-col gap-4 text-sm"
        :aria-label="t('site.sandbox.export.errors')"
      >
        <li
          v-for="(error, index) in props.errors"
          :key="index"
          class="flex gap-2.5"
        >
          <UIcon
            name="i-lucide-circle-alert"
            class="size-4 mt-0.5 shrink-0 text-error"
          />
          <div class="min-w-0 wrap-anywhere">
            <p class="font-medium text-highlighted">
              {{ error.short }}
            </p>
            <p
              v-if="error.message && error.message !== error.short"
              class="mt-0.5 text-muted"
            >
              {{ error.message }}
            </p>
          </div>
        </li>
      </ul>
    </template>
    <template #footer>
      <UButton
        :label="t('site.sandbox.export.cancel')"
        color="neutral"
        variant="ghost"
        @click="settle(false)"
      />
      <UButton
        :label="t(`site.sandbox.export.${format}`)"
        @click="settle(true)"
      />
    </template>
  </UModal>
</template>
