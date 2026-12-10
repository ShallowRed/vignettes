<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
</script>

<template>
  <div class="text-sm text-muted">
    © {{ new Date().getFullYear() }} Lucas Poulain, {{ t('site.license') }} ·
    <NuxtLink
      :to="localePath('/docs/privacy')"
      class="hover:text-default"
    >
      {{ t('site.privacy') }}
    </NuxtLink>
  </div>
</template>
