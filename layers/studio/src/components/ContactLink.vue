<script setup lang="ts">
// The address people write to on this instance (`NUXT_PUBLIC_PRIVACY_CONTACT`).
const { privacyContact } = useRuntimeConfig().public
</script>

<template>
  <ULink
    :to="`mailto:${privacyContact}`"
    class="text-default underline underline-offset-2"
  >
    {{ privacyContact }}
  </ULink>
</template>
