<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
const pages = computed(() => [
  { to: '/docs/privacy', label: t('site.privacy') },
  { to: '/docs/terms', label: t('site.terms') },
  { to: '/docs/legal-notice', label: t('site.legal') },
])
</script>

<template>
  <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
    <span>© {{ new Date().getFullYear() }} Lucas Poulain, {{ t('site.license') }}</span>
    <NuxtLink
      v-for="page in pages"
      :key="page.to"
      :to="localePath(page.to)"
      class="hover:text-default"
    >
      {{ page.label }}
    </NuxtLink>
  </div>
</template>
