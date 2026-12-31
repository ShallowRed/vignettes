<script setup lang="ts">
// A legal page of the instance named in a sentence, in a new tab: the page that
// names it may hold a form. `eslint.config.js` lets this address leave the router.
defineProps<{ to: string }>()
</script>

<template>
  <ULink
    :to="to"
    target="_blank"
    class="text-default underline underline-offset-2"
  >
    <slot />
  </ULink>
</template>
