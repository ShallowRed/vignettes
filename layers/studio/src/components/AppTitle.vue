<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'
import { useAppSession } from '../composables/useAppSession'

// The brand mark, which leads to the home page, then the path to the page on
// screen; the name of the studio and of its instance on the home page. Below
// the `lg` width the breadcrumb shows its last two items, the home page apart:
// the brand mark leads there. With the space addresses, the name of the space
// takes the place of the name of the studio and of the home page in the path.
// A closed account has one page, the one that reopens it.
defineProps<{ items?: BreadcrumbItem[] }>()

const { t } = useI18n()
const { instanceName } = useRuntimeConfig().public
const { space, session } = useAppSession()
const { spaceLink, accountLink } = useSpaceAddress()
const home = computed(() => session.value?.closingUntil
  ? { label: t('account.page.title'), link: accountLink() }
  : { label: t('common.header.backHome'), link: spaceLink('/') })
</script>

<template>
  <div class="flex items-center gap-2.5 min-w-0">
    <UTooltip :text="home.label">
      <NuxtLink
        v-bind="home.link"
        :aria-label="home.label"
        class="grid place-items-center size-8 shrink-0 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors outline-primary/25 focus-visible:outline-3"
      >
        <VignettesMark class="w-5" />
      </NuxtLink>
    </UTooltip>
    <UBreadcrumb
      v-if="items?.length"
      :items="space ? [{ slot: 'space' as const, ui: { item: 'lg:not-last:shrink' } }, ...items.slice(1)] : items"
      class="min-w-0"
      :ui="{ list: 'min-w-0', item: 'min-w-0 lg:not-last:shrink-0 max-lg:last:not-nth-3:shrink-0 max-lg:last:not-nth-3:max-w-[60%] max-lg:first:hidden max-lg:not-nth-last-[-n+3]:hidden', separator: 'max-lg:nth-2:hidden max-lg:not-nth-last-2:hidden', link: 'min-w-0', linkLabel: 'truncate' }"
    >
      <template #space>
        <SpaceSwitcher />
      </template>
    </UBreadcrumb>
    <SpaceSwitcher
      v-else-if="space"
      home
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
