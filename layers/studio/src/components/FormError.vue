<script setup lang="ts">
/** The error of a form, which a screen reader announces when it appears. */
defineProps<{ message: string }>()
</script>

<template>
  <UAlert
    v-if="message"
    role="alert"
    color="error"
    variant="subtle"
    icon="i-lucide-triangle-alert"
    :title="message"
  />
</template>
