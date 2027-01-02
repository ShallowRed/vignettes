<script setup lang="ts">
import type { AccountProfile } from '#shared/access'
import { weightLabel } from '#shared/spaces'
import { isAlmostFull, shareOf } from '../utils/space-room'

// What a space holds of its limits, and how to make room.
const props = defineProps<{ space: AccountProfile['spaces'][number] }>()
const open = defineModel<boolean>('open', { required: true })

const { t, locale } = useI18n()
const room = computed(() => props.space.room.map((part) => {
  const label = (value: number) => part.of === 'decks' ? String(value) : weightLabel(value, locale.value)
  return { key: part.of, share: shareOf(part), full: isAlmostFull(part), title: t(`account.room.${part.of}`), value: t('account.room.used', { used: label(part.used), limit: label(part.limit) }) }
}))
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('account.room.title')"
    :description="space.name"
  >
    <template #body>
      <div class="flex flex-col gap-5">
        <div
          v-for="{ key, title, value, share, full } in room"
          :key="key"
          class="flex flex-col gap-2"
        >
          <p class="flex justify-between gap-3 text-sm">
            <span class="font-medium text-highlighted">{{ title }}</span>
            <span class="tabular-nums text-muted">{{ value }}</span>
          </p>
          <UProgress
            :model-value="share"
            :color="full ? 'warning' : 'neutral'"
            size="sm"
            :get-value-label="() => title"
            :get-value-text="() => value"
          />
        </div>
        <p class="text-sm text-muted text-pretty">
          {{ t(`account.room.${space.role === 'owner' ? 'help' : 'helpMember'}`) }}
        </p>
      </div>
    </template>
  </UModal>
</template>
