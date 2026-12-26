<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'
import type { Peer } from '../utils/editor-peers'
import { useAppSession } from '../composables/useAppSession'
import { peerInitials } from '../utils/editor-peers'

/**
 * The header of the editor. The way back reads as on the catalog pages. On the
 * right, in reading order: who edits, the versions of the deck, its sharing,
 * its settings, then the account. The draft's state shows while the shared draft is not
 * connected. Publishing sits in the bar of the preview.
 */
defineProps<{
  breadcrumb: BreadcrumbItem[]
  slug: string
  writable: boolean
  /** The draft is shared through the collab document. */
  collab: boolean
  collabStatus: 'connecting' | 'connected' | 'disconnected'
  peers: Peer[]
  /** What the header shows of the shared draft's state. */
  indicator: { icon: string, class: string, labelClass: string, label: string }
  /** The solo draft differs from the saved one. */
  dirty: boolean
  saving: boolean
  /** The account may edit the deck, so it may open its settings on the sharing. */
  canEdit: boolean
}>()

const emit = defineEmits<{
  save: []
  settings: []
  share: []
  versions: []
}>()

const { t } = useI18n()
const { pageAddress } = useSpaceAddress()
const { privileged } = useAppSession()

// The header buttons show their label from the `xl` width, which leaves the title
// of the deck its place after the names of its folders; below it they keep
// their icon, with the padding of an icon button, and their tooltip and
// accessible name carry the label.
const HEADER_BUTTON_UI = { base: 'max-xl:px-1.5', label: 'hidden xl:inline' }
const HEADER_TOOLTIP_UI = { content: 'xl:hidden' }
</script>

<template>
  <header
    class="flex items-center gap-2 sm:gap-3 px-3 h-14 shrink-0 border-b border-default bg-default"
    :data-collab-status="collab ? collabStatus : undefined"
  >
    <AppTitle :items="breadcrumb" />

    <div class="flex-1" />

    <span
      v-if="!writable"
      class="inline-flex items-center gap-1.5 text-xs text-muted"
    >
      <UIcon
        name="i-lucide-eye"
        class="size-4 shrink-0"
      />
      {{ t('editor.page.readOnly') }}
    </span>

    <div
      v-if="collab"
      class="flex items-center -space-x-1"
    >
      <span
        v-for="peer in peers"
        :key="peer.key"
        class="grid place-items-center size-6 rounded-full text-[10px] font-semibold text-white ring-2 ring-default"
        :style="{ backgroundColor: peer.color }"
        :title="peer.self ? t('editor.page.selfElsewhere') : t('editor.page.peerEditing', { name: peer.name })"
      >{{ peerInitials(peer.name) }}</span>
    </div>

    <!-- The shared draft's state, while it is not connected, and the way to
         the solo editor once the connection is lost. -->
    <template v-if="collab && collabStatus !== 'connected'">
      <span
        class="inline-flex items-center gap-1.5 text-xs"
        :class="indicator.labelClass"
      >
        <UIcon
          :name="indicator.icon"
          class="size-4 shrink-0"
          :class="indicator.class"
        />
        <span class="hidden sm:inline">{{ indicator.label }}</span>
      </span>
      <UButton
        v-if="collabStatus === 'disconnected'"
        :label="t('editor.collab.switchToSolo')"
        color="neutral"
        variant="link"
        size="xs"
        :to="pageAddress(`/edit/${slug}?solo`)"
        external
      />
    </template>
    <template v-else-if="!collab && writable">
      <UTooltip :text="t('editor.collab.soloTooltip')">
        <UButton
          :label="t('editor.collab.solo')"
          :aria-label="t('editor.collab.solo')"
          :ui="HEADER_BUTTON_UI"
          icon="i-lucide-user"
          color="neutral"
          variant="link"
          size="xs"
          :to="pageAddress(`/edit/${slug}`)"
          external
        />
      </UTooltip>
      <UChip
        :show="dirty"
        color="warning"
        size="lg"
      >
        <UTooltip
          :text="t('common.actions.save')"
          :ui="HEADER_TOOLTIP_UI"
        >
          <UButton
            :label="t('common.actions.save')"
            :aria-label="t('common.actions.save')"
            :ui="{ ...HEADER_BUTTON_UI, leadingIcon: saving ? 'animate-spin' : '' }"
            :icon="saving ? 'i-lucide-loader-circle' : 'i-lucide-save'"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-disabled="!dirty || saving"
            @click="dirty && emit('save')"
          />
        </UTooltip>
      </UChip>
    </template>

    <UTooltip
      v-if="writable"
      :text="t('editor.page.versions')"
      :ui="HEADER_TOOLTIP_UI"
    >
      <UButton
        :label="t('editor.page.versions')"
        :aria-label="t('editor.page.versions')"
        :ui="HEADER_BUTTON_UI"
        icon="i-lucide-history"
        color="neutral"
        variant="ghost"
        size="sm"
        class="shrink-0"
        @click="emit('versions')"
      />
    </UTooltip>
    <UTooltip
      v-if="privileged || canEdit"
      :text="t('editor.publication.share')"
      :ui="HEADER_TOOLTIP_UI"
    >
      <UButton
        :label="t('editor.publication.share')"
        :aria-label="t('editor.publication.share')"
        :ui="HEADER_BUTTON_UI"
        icon="i-lucide-share-2"
        color="neutral"
        variant="ghost"
        size="sm"
        class="shrink-0"
        @click="emit('share')"
      />
    </UTooltip>
    <UTooltip
      :text="t('editor.page.settings')"
      :ui="HEADER_TOOLTIP_UI"
    >
      <UButton
        :label="t('editor.page.settings')"
        :aria-label="t('editor.page.settings')"
        :ui="HEADER_BUTTON_UI"
        icon="i-lucide-settings-2"
        color="neutral"
        variant="ghost"
        size="sm"
        class="shrink-0"
        :disabled="!privileged && !canEdit"
        @click="emit('settings')"
      />
    </UTooltip>

    <USeparator
      orientation="vertical"
      class="h-6"
    />

    <AccountMenu />
  </header>
</template>
