<script setup lang="ts">
/**
 * The error of a form, which a screen reader announces when it appears. It
 * scrolls into view, since the fields may leave it under the edge of the window.
 */
const props = defineProps<{ message: string }>()

const alert = useTemplateRef<{ $el: HTMLElement }>('alert')
watch(() => props.message, () => alert.value?.$el.scrollIntoView({ block: 'nearest' }), { flush: 'post' })
</script>

<template>
  <UAlert
    v-if="message"
    ref="alert"
    role="alert"
    color="error"
    variant="subtle"
    icon="i-lucide-triangle-alert"
    :title="message"
    class="scroll-my-6"
  />
</template>
