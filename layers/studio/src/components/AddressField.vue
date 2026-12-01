<script setup lang="ts">
// The address of an item, with the button that writes it from the name.
defineProps<{
  help: string
  placeholder: string
  /** The label of the button that writes the address. */
  fillLabel: string
  /** False while there is no name to write the address from. */
  canFill: boolean
  error?: string
  required?: boolean
}>()
const emit = defineEmits<{ fill: [] }>()
const address = defineModel<string>({ required: true })
const { t } = useI18n()
</script>

<template>
  <UFormField
    :label="t('common.fields.address')"
    :error="error"
    :help="help"
    :required="required"
  >
    <div class="flex items-center gap-2">
      <UInput
        v-model="address"
        :placeholder="placeholder"
        class="flex-1 font-mono"
      />
      <UButton
        icon="i-lucide-wand-sparkles"
        color="neutral"
        variant="subtle"
        :aria-label="fillLabel"
        :disabled="!canFill"
        @click="emit('fill')"
      />
    </div>
  </UFormField>
</template>
