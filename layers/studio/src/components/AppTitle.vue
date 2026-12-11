<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'

// The brand mark, which leads to the home page, then the path to the page on
// screen; the name of the studio and of its instance on the home page. Below
// the `lg` width the breadcrumb shows its last two items, the home page apart:
// the brand mark leads there.
defineProps<{ items?: BreadcrumbItem[] }>()

const { t } = useI18n()
const { instanceName } = useRuntimeConfig().public
</script>

<template>
  <div class="flex items-center gap-2.5 min-w-0">
    <UTooltip :text="t('common.header.backHome')">
      <NuxtLink
        to="/"
        :aria-label="t('common.header.backHome')"
        class="grid place-items-center size-8 shrink-0 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
      >
        <VignettesMark class="w-5" />
      </NuxtLink>
    </UTooltip>
    <UBreadcrumb
      v-if="items?.length"
      :items="items"
      class="min-w-0"
      :ui="{ list: 'min-w-0', item: 'min-w-0 lg:not-last:shrink-0 max-lg:last:not-nth-3:shrink-0 max-lg:last:not-nth-3:max-w-[60%] max-lg:first:hidden max-lg:not-nth-last-[-n+3]:hidden', separator: 'max-lg:nth-2:hidden max-lg:not-nth-last-2:hidden', link: 'min-w-0', linkLabel: 'truncate' }"
    />
    <span
      v-else
      class="flex items-baseline gap-1.5 min-w-0"
    >
      <span class="text-highlighted font-bold">Vignettes</span>
      <span
        v-if="instanceName"
        class="text-muted truncate"
      >{{ instanceName }}</span>
    </span>
  </div>
</template>
