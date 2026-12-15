<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { contactEmail } from '../../../contact'

/**
 * The header of the sandbox: the way back to the site, where the deck is kept,
 * and the menu of the page.
 */
const props = defineProps<{
  /** This tab writes the deck: the menu offers to start again. */
  writable: boolean
  /** The browser keeps what the person writes. */
  kept: boolean
}>()

const emit = defineEmits<{ restart: [] }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { header } = useAppConfig()

const items = computed<DropdownMenuItem[][]>(() => [
  [{ label: t('site.sandbox.restart'), icon: 'i-lucide-rotate-ccw', disabled: !props.writable, onSelect: () => emit('restart') }],
  [
    { label: t('site.documentation'), icon: 'i-lucide-book-open', to: localePath('/docs'), target: '_blank' },
    { label: t('site.sandbox.contact'), icon: 'i-lucide-mail', to: `mailto:${contactEmail}?subject=${encodeURIComponent(t('site.sandbox.contactSubject'))}` },
  ],
])
</script>

<template>
  <header class="flex items-center gap-3 px-3 h-14 shrink-0 border-b border-default bg-default">
    <NuxtLink
      :to="localePath('/')"
      :aria-label="t('site.sandbox.home')"
      class="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
    >
      <!-- Plain images: the image component of Docus writes an `onerror` attribute, which the policy of the page refuses. -->
      <img
        :src="header.logo.light"
        alt=""
        width="131"
        height="24"
        class="h-6 w-auto dark:hidden"
      >
      <img
        :src="header.logo.dark"
        alt=""
        width="131"
        height="24"
        class="h-6 w-auto hidden dark:block"
      >
    </NuxtLink>
    <USeparator
      orientation="vertical"
      class="h-6"
    />
    <h1 class="text-sm font-medium text-highlighted truncate">
      {{ t('site.sandbox.title') }}
    </h1>

    <div class="flex-1" />

    <span
      v-if="kept"
      class="text-xs text-muted max-md:hidden"
    >{{ t('site.sandbox.kept') }}</span>
    <UDropdownMenu
      :items="items"
      :content="{ align: 'end' }"
    >
      <!-- Below the `md` width, the header leaves this sentence to the menu. -->
      <template #content-top>
        <p
          v-if="kept"
          class="md:hidden max-w-56 px-2.5 py-2 text-xs text-muted border-b border-default"
        >
          {{ t('site.sandbox.kept') }}
        </p>
      </template>
      <UButton
        :label="t('site.sandbox.menu')"
        icon="i-lucide-menu"
        color="neutral"
        variant="ghost"
        size="sm"
      />
    </UDropdownMenu>
  </header>
</template>
