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
      :to="localePath('bac-a-sable')"
      :label="t('site.sandbox.title')"
      external
      icon="i-lucide-pencil"
      color="neutral"
      variant="link"
      class="sm:hidden mb-3 px-0.5 gap-2 font-semibold text-highlighted"
      :ui="{ leadingIcon: 'size-4' }"
    />
    <DocusHeaderBody />
  </div>
</template>
