<script setup lang="ts">
/** Asks before the example replaces the deck of the sandbox. */
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()

function close() {
  open.value = false
}
function confirm() {
  close()
  emit('confirm')
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('site.sandbox.replace.title')"
    :description="t('site.sandbox.replace.description')"
    :ui="{ footer: 'justify-end' }"
  >
    <template #footer>
      <UButton
        :label="t('site.sandbox.replace.cancel')"
        color="neutral"
        variant="ghost"
        @click="close"
      />
      <UButton
        :label="t('site.sandbox.restart')"
        icon="i-lucide-rotate-ccw"
        color="error"
        @click="confirm"
      />
    </template>
  </UModal>
</template>
