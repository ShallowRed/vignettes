<script setup lang="ts">
import DocusHeaderBody from 'docus/app/components/app/AppHeaderBody.vue'

// The menu of the header on a narrow screen: the sandbox, for which the header
// has no room below the `sm` width, then the pages of the documentation.
const { t } = useI18n()
const localePath = useLocalePath()
</script>

<template>
  <div>
    <UButton
      :to="localePath('sandbox')"
      :label="t('site.sandbox.title')"
      external
      block
      icon="i-lucide-square-play"
      color="neutral"
      variant="soft"
      class="sm:hidden mb-4"
    />
    <DocusHeaderBody />
  </div>
</template>
