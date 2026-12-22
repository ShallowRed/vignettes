<script setup lang="ts">
// A value to copy: a read-only field, and a button that copies it and says so.
const props = defineProps<{
  label: string
  value: string
  /** The accessible name of the button, which starts with its text. */
  copyLabel: string
  copiedMessage: string
  failedMessage: string
}>()
const { t } = useI18n()
const toast = useToast()

const field = useTemplateRef<{ inputRef?: HTMLInputElement }>('field')
const copied = ref(false)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.value)
    copied.value = true
    toast.add({ title: props.copiedMessage, icon: 'i-lucide-clipboard-check', color: 'success' })
  }
  catch {
    // A browser may refuse the clipboard: the selected value is then copied by hand.
    field.value?.inputRef?.select()
    toast.add({ title: props.failedMessage, icon: 'i-lucide-triangle-alert', color: 'warning' })
  }
}
</script>

<template>
  <UFormField :label="label">
    <div class="flex gap-2">
      <UInput
        ref="field"
        :model-value="value"
        readonly
        class="flex-1 min-w-0"
        :ui="{ base: 'h-full font-mono text-xs' }"
        @focus="($event.target as HTMLInputElement).select()"
      />
      <UButton
        :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
        :label="t('common.actions.copy')"
        :aria-label="copyLabel"
        color="neutral"
        variant="subtle"
        @click="copy"
      />
    </div>
  </UFormField>
</template>
