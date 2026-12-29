<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { ROLE_CONFIG } from '#shared/access'
import { useAppSession } from '../composables/useAppSession'

// The name of the space of the page. It opens the list of the spaces of the
// account when there is another one to go to, or when the account may create one.
defineProps<{
  /** On the home page of the space, where the name is the title of the header. */
  home?: boolean
}>()

const { t } = useI18n()
const { session, loggedIn, space, spaces } = useAppSession()
const { spaceLink, openSpace } = useSpaceAddress()

const creates = computed(() => loggedIn.value && session.value?.opensSpaces)
const switches = computed(() => creates.value || spaces.value.some(({ id }) => id !== space.value?.id))
const items = computed<DropdownMenuItem[][]>(() => [
  spaces.value.length ? [{ type: 'label' as const, label: t('common.header.spaces') }] : [],
  spaces.value.map(({ id, slug, name, kind, role, suspended, closingUntil, invited }) => ({
    label: name,
    description: suspended
      ? t('common.header.suspendedSpace')
      : closingUntil
        ? t('common.header.closedSpace')
        : invited
          ? t('common.header.invitation')
          : t(kind === 'personal' && role === 'owner' ? 'space.kind.personal' : ROLE_CONFIG[role].labelKey),
    type: 'checkbox' as const,
    checked: id === space.value?.id,
    onSelect: () => openSpace(slug),
  })),
  creates.value ? [{ label: t('space.create'), icon: 'i-lucide-plus', to: '/spaces/new' }] : [],
].filter(group => group.length > 0))
</script>

<template>
  <UDropdownMenu
    v-if="switches"
    :items="items"
    :content="{ align: 'start' }"
    :ui="{ content: 'min-w-56 max-w-(--reka-dropdown-menu-content-available-width)', itemLabel: 'whitespace-normal', label: 'text-muted font-normal' }"
  >
    <UButton
      :label="space?.name"
      :aria-label="t('common.header.switchSpace', { space: space?.name })"
      trailing-icon="i-lucide-chevrons-up-down"
      color="neutral"
      variant="ghost"
      class="-ms-1.5 px-1.5 min-w-0"
      :class="home ? 'text-highlighted font-bold text-base' : 'text-muted font-medium'"
      :ui="{ trailingIcon: 'size-4 text-dimmed', label: 'truncate' }"
    />
  </UDropdownMenu>
  <span
    v-else-if="home"
    :title="space?.name"
    class="text-highlighted font-bold truncate"
  >{{ space?.name }}</span>
  <NuxtLink
    v-else
    v-bind="spaceLink('/')"
    :title="space?.name"
    class="rounded-md hover:text-default transition-colors truncate outline-primary/25 focus-visible:outline-3"
  >
    {{ space?.name }}
  </NuxtLink>
</template>
