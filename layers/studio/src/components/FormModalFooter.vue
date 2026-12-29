<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'

/**
 * The footer of a modal: cancel, and the button that submits or confirms. While
 * a form cannot be sent, `blockedReason` says what is missing beside the
 * disabled button, which names it as its description.
 */
const props = defineProps<{
  label: string
  icon?: string
  color?: ButtonProps['color']
  loading?: boolean
  /** The window waits for the answer: the cancel button is disabled. */
  held?: boolean
  /** What the form still needs; the button is disabled while it is set. */
  blockedReason?: string
  /** `submit` when the footer stands inside its form, which then receives the event. */
  type?: 'button' | 'submit'
}>()

const emit = defineEmits<{ cancel: [], submit: [] }>()

const { t } = useI18n()
const reasonId = useId()
const blocked = computed(() => Boolean(props.blockedReason) && !props.loading)
useFocusAfterWait(() => props.loading)
</script>

<template>
  <div class="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 w-full">
    <p
      v-if="blocked"
      :id="reasonId"
      class="me-auto text-sm text-muted"
    >
      {{ blockedReason }}
    </p>
    <div class="flex gap-2">
      <UButton
        :label="t('common.actions.cancel')"
        color="neutral"
        variant="ghost"
        :disabled="held"
        @click="emit('cancel')"
      />
      <UButton
        :type="type ?? 'button'"
        :label="label"
        :icon="icon"
        :color="color"
        :loading="loading"
        :disabled="blocked"
        :aria-describedby="blocked ? reasonId : undefined"
        @click="emit('submit')"
      />
    </div>
  </div>
</template>
