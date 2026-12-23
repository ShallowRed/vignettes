<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { contactEmail } from '../../../contact'
import { DECK_FILE_EXTENSIONS } from '../../composables/useSandboxArchive'

/**
 * The header of the sandbox: the way back to the site, where the deck is kept,
 * its download, and the menu of the page. The page shows the download beside
 * its notice when the browser does not keep the deck.
 */
const props = defineProps<{
  /** This tab writes the deck: the menu offers to put another one in its place. */
  writable: boolean
  /** The deck is the example of the page, as « Recommencer » would put it back. */
  restarted: boolean
  /** The browser keeps what the person writes. */
  kept: boolean
}>()

const emit = defineEmits<{ open: [file: File], download: [], restart: [] }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { header } = useAppConfig()
const { track } = useSandboxEvent()

const fileInput = useTemplateRef('fileInput')
function onFileChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const [file] = input.files ?? []
  if (file)
    emit('open', file)
  // Choosing the same file again must fire `change` again.
  input.value = ''
}

const items = computed<DropdownMenuItem[][]>(() => [
  [
    { label: t('site.sandbox.open'), icon: 'i-lucide-folder-open', disabled: !props.writable, onSelect: () => fileInput.value?.click() },
    { label: t('site.sandbox.restart'), icon: 'i-lucide-rotate-ccw', disabled: !props.writable || props.restarted, onSelect: () => emit('restart') },
  ],
  [
    { label: t('site.documentation'), icon: 'i-lucide-book-open', to: localePath('/docs'), target: '_blank' },
    { label: t('site.sandbox.contact'), icon: 'i-lucide-mail', to: `mailto:${contactEmail}?subject=${encodeURIComponent(t('site.sandbox.contactSubject'))}`, onSelect: () => track('contact-opened', {}) },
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

    <template v-if="kept">
      <span class="inline-flex items-center gap-1.5 text-xs text-muted max-md:hidden">
        <UIcon
          name="i-lucide-hard-drive"
          class="size-4 shrink-0"
        />
        {{ t('site.sandbox.kept') }}
      </span>
      <UTooltip :text="t('site.sandbox.erasable')">
        <UButton
          :label="t('site.sandbox.download')"
          :aria-label="t('site.sandbox.download')"
          icon="i-lucide-download"
          color="neutral"
          variant="ghost"
          size="sm"
          :ui="{ base: 'max-md:px-1.5', label: 'max-md:hidden' }"
          @click="emit('download')"
        />
      </UTooltip>
    </template>
    <UDropdownMenu
      :items="items"
      :content="{ align: 'end' }"
      :ui="{ content: 'max-w-72' }"
    >
      <!-- Below the `md` width, the header leaves this sentence to the menu. -->
      <template #content-top>
        <p
          v-if="kept"
          class="md:hidden px-2.5 py-2 text-xs text-muted border-b border-default"
        >
          {{ t('site.sandbox.kept') }} {{ t('site.sandbox.erasable') }}
        </p>
      </template>
      <UButton
        :label="t('site.sandbox.menu')"
        :aria-label="t('site.sandbox.menu')"
        icon="i-lucide-menu"
        color="neutral"
        variant="ghost"
        size="sm"
        :ui="{ base: 'max-md:px-1.5', label: 'max-md:hidden' }"
      />
    </UDropdownMenu>
    <input
      ref="fileInput"
      type="file"
      :accept="DECK_FILE_EXTENSIONS.join(',')"
      class="hidden"
      @change="onFileChosen"
    >
  </header>
</template>
