<script setup lang="ts">
import type { PresentationListItem } from '#shared/presentations'
import type { LifecycleAction } from '../utils/deck-lifecycle-actions'
import { useMutation } from '@pinia/colada'
import { deckApi } from '../api'
import { useCatalogCache } from '../composables/useCatalog'
import { useDeckLinks } from '../composables/useDeckLinks'
import { LIFECYCLE_ICONS } from '../utils/deck-lifecycle-actions'
import { requestErrorMessage } from '../utils/request-error'

// Confirmation of a freeze, an archiving or an unfreeze, opened by the deck
// menu through `useOverlay`. A refusal reads as the sentence of its code.
const props = defineProps<{ item: PresentationListItem, action: LifecycleAction }>()

const emit = defineEmits<{ close: [done: boolean] }>()

const { t } = useI18n()
const toast = useToast()
const { invalidatePresentations } = useCatalogCache()
const { deckUrl } = useDeckLinks()

const key = computed(() => `catalog.lifecycle.${props.action}`)
const address = computed(() => deckUrl(props.item))
// Unfreezing an archived deck also brings it back to the public catalog.
const noticeKey = computed(() => props.action === 'unfreeze' && props.item.lifecycle === 'archived' ? 'noticeDescriptionArchived' : 'noticeDescription')

const { mutate: confirm, isLoading: pending } = useMutation({
  mutation: () => props.action === 'unfreeze'
    ? deckApi.unfreeze($fetch, props.item.slug)
    : deckApi.freeze($fetch, props.item.slug, props.action === 'archive' ? { archive: true } : {}),
  onSuccess() {
    emit('close', true)
    toast.add({ title: t(`${key.value}.done`), description: props.item.title, icon: LIFECYCLE_ICONS[props.action], color: 'success' })
  },
  onError(error: unknown) {
    toast.add({
      title: requestErrorMessage(error, t('catalog.lifecycle.failed'), reason => t(`catalog.lifecycle.refusals.${reason}`)),
      icon: 'i-lucide-triangle-alert',
      color: 'error',
    })
  },
  onSettled: invalidatePresentations,
})
</script>

<template>
  <UModal
    :title="t(`${key}.title`)"
    :description="item.title"
    :close="{ onClick: () => emit('close', false) }"
  >
    <template #body>
      <ActionNotice
        :icon="LIFECYCLE_ICONS[action]"
        :title="t(`${key}.noticeTitle`)"
        :description="t(`${key}.${noticeKey}`, { address })"
      />
    </template>

    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          :label="t('common.actions.cancel')"
          color="neutral"
          variant="ghost"
          @click="emit('close', false)"
        />
        <UButton
          :label="t(`${key}.confirm`)"
          :icon="LIFECYCLE_ICONS[action]"
          :color="action === 'unfreeze' ? 'primary' : 'warning'"
          :loading="pending"
          @click="() => confirm()"
        />
      </div>
    </template>
  </UModal>
</template>
