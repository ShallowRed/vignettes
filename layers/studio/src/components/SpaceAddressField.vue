<script setup lang="ts">
// The address of a space: its name after the host of the studio.
defineProps<{
  error?: string
  help: string
  disabled?: boolean
  /** The space takes no other address, as `help` tells. */
  fixed?: boolean
}>()
const slug = defineModel<string>({ required: true })

const { t } = useI18n()
const { host } = useRequestURL()
</script>

<template>
  <UFormField
    :label="t('common.fields.address')"
    :required="!fixed"
    :error="error"
    :help="help"
  >
    <UFieldGroup class="w-full">
      <UBadge
        color="neutral"
        variant="outline"
        class="font-mono text-muted max-w-1/2"
        :label="`${host}/`"
        :ui="{ label: 'truncate' }"
      />
      <UInput
        :model-value="slug"
        :maxlength="63"
        :disabled="disabled || fixed"
        :variant="fixed ? 'subtle' : undefined"
        autocapitalize="none"
        spellcheck="false"
        class="flex-1 min-w-0 font-mono"
        @update:model-value="slug = String($event).trim().toLowerCase()"
      />
    </UFieldGroup>
  </UFormField>
</template>
