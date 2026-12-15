<script setup lang="ts">
/**
 * Asks before another deck replaces the one of the sandbox, the example or that
 * of a file, and offers to download the current one first. The window stays open
 * while the file opens.
 */
const props = defineProps<{
  /** The name of the file to open, none for the example. */
  file?: string
  /** The deck is being replaced. */
  replacing: boolean
  /** The name of the file that the person downloaded from this window. */
  downloaded?: string
}>()
const emit = defineEmits<{ confirm: [], download: [] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
</script>

<template>
  <UModal
    v-model:open="open"
    :title="props.file ? t('site.sandbox.replace.openTitle', { name: props.file }) : t('site.sandbox.replace.restartTitle')"
    :description="props.file ? t('site.sandbox.replace.openDescription') : t('site.sandbox.replace.restartDescription')"
    :dismissible="!props.replacing"
    :close="!props.replacing"
    :ui="{ wrapper: 'pe-8', title: 'wrap-anywhere', footer: 'justify-end' }"
  >
    <template #body>
      <UButton
        :label="t('site.sandbox.replace.download')"
        icon="i-lucide-download"
        color="neutral"
        variant="outline"
        :disabled="props.replacing"
        @click="emit('download')"
      />
      <p
        aria-live="polite"
        class="text-sm text-muted wrap-anywhere"
        :class="{ 'mt-3': props.downloaded }"
      >
        {{ props.downloaded ? t('site.sandbox.replace.check', { name: props.downloaded }) : '' }}
      </p>
    </template>
    <template #footer>
      <UButton
        :label="t('site.sandbox.replace.cancel')"
        color="neutral"
        variant="ghost"
        :disabled="props.replacing"
        @click="open = false"
      />
      <UButton
        :label="props.file ? t('site.sandbox.replace.openConfirm') : t('site.sandbox.restart')"
        :icon="props.file ? 'i-lucide-folder-open' : 'i-lucide-rotate-ccw'"
        color="error"
        :loading="props.replacing"
        @click="emit('confirm')"
      />
    </template>
  </UModal>
</template>
