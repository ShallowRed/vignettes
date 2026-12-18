<script setup lang="ts">
import { MAX_COMMENT_BODY_LENGTH } from '#shared/comments'

const props = withDefaults(defineProps<{
  modelValue?: string
  placeholder: string
  submitLabel: string
  secondarySubmitLabel?: string
  cancelLabel?: string
  busy?: boolean
  autofocus?: boolean
  rows?: number
}>(), {
  modelValue: '',
  busy: false,
  autofocus: false,
  rows: 3,
})

const emit = defineEmits<{
  submit: [body: string]
  submitSecondary: [body: string]
  cancel: []
}>()

const { t } = useI18n()
const body = ref(props.modelValue)
const textareaRef = useTemplateRef<HTMLTextAreaElement>('textarea')

watch(() => props.modelValue, (value) => {
  body.value = value
})

onMounted(() => {
  if (props.autofocus) {
    nextTick(() => textareaRef.value?.focus())
  }
})

const trimmed = computed(() => body.value.trim())
const tooLong = computed(() => body.value.length > MAX_COMMENT_BODY_LENGTH)
const canSubmit = computed(() => !props.busy && trimmed.value.length > 0 && !tooLong.value)

function onSubmit() {
  if (!canSubmit.value)
    return
  emit('submit', trimmed.value)
}

function onSubmitSecondary() {
  if (!canSubmit.value)
    return
  emit('submitSecondary', trimmed.value)
}

function onKeydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    onSubmit()
  }
}

defineExpose({
  focus: () => textareaRef.value?.focus(),
  reset: () => {
    body.value = ''
  },
})
</script>

<template>
  <form
    class="space-y-2"
    @submit.prevent="onSubmit"
  >
    <textarea
      ref="textarea"
      v-model="body"
      :rows="rows"
      :maxlength="MAX_COMMENT_BODY_LENGTH + 50"
      :placeholder="placeholder"
      :aria-label="placeholder"
      :disabled="busy"
      class="w-full resize-y rounded-md border border-default bg-default px-2.5 py-2 text-sm text-default placeholder:text-dimmed focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
      @keydown="onKeydown"
    />
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span
        v-if="body.length > MAX_COMMENT_BODY_LENGTH - 400"
        class="text-xs tabular-nums"
        :class="tooLong ? 'text-error' : 'text-muted'"
      >
        {{ body.length }} / {{ MAX_COMMENT_BODY_LENGTH }}
      </span>
      <span
        v-else-if="!secondarySubmitLabel"
        class="text-xs text-dimmed"
      >
        {{ t('deck.comments.submitShortcut') }}
      </span>
      <div
        class="flex flex-wrap items-center justify-end gap-1.5"
        :class="{ 'ml-auto': secondarySubmitLabel }"
      >
        <UButton
          v-if="cancelLabel"
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="busy"
          @click="emit('cancel')"
        >
          {{ cancelLabel }}
        </UButton>
        <UButton
          v-if="secondarySubmitLabel"
          type="button"
          size="xs"
          color="neutral"
          variant="soft"
          :disabled="!canSubmit"
          @click="onSubmitSecondary"
        >
          {{ secondarySubmitLabel }}
        </UButton>
        <UButton
          type="submit"
          size="xs"
          color="primary"
          :loading="busy"
          :disabled="!canSubmit"
        >
          {{ submitLabel }}
        </UButton>
      </div>
    </div>
  </form>
</template>
