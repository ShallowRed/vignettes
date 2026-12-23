<script setup lang="ts">
import type { PresentationListItem } from '#shared/presentations'
import { useMutation } from '@pinia/colada'
import { deckApi } from '../api'
import { useCatalogCache } from '../composables/useCatalog'
import { requestErrorMessage } from '../utils/request-error'

// Delete confirmation. Moves the deck to the trash (reversible); it can be
// restored or permanently erased from there.
const props = defineProps<{ item: PresentationListItem }>()

const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const toast = useToast()
const { invalidatePresentations } = useCatalogCache()

function close() {
  open.value = false
}

// The mutation receives the deck it moves: the page may open this modal on
// another deck before the server answers.
const { mutate: confirm, isLoading: pending } = useMutation({
  mutation: (item: PresentationListItem) => deckApi.trash($fetch, item.slug),
  onSuccess(_data, item) {
    if (props.item.slug === item.slug)
      open.value = false
    toast.add({
      title: t('deck.delete.trashed'),
      description: item.title,
      icon: 'i-lucide-trash-2',
      color: 'success',
    })
  },
  onError(error: any, item) {
    toast.add({ title: requestErrorMessage(error, t('deck.delete.failed')), description: item.title, icon: 'i-lucide-triangle-alert', color: 'error' })
  },
  // Refetch the deck listing so the trashed deck disappears from the catalog.
  onSettled: invalidatePresentations,
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('deck.delete.title')"
    :description="item.title"
  >
    <template #body>
      <ActionNotice
        icon="i-lucide-trash-2"
        :title="t('deck.delete.noticeTitle')"
        :description="t('deck.delete.noticeDescription')"
      />
    </template>

    <template #footer>
      <FormModalFooter
        :label="t('common.actions.moveToTrash')"
        color="warning"
        icon="i-lucide-trash-2"
        :loading="pending"
        @cancel="close"
        @submit="() => confirm(item)"
      />
    </template>
  </UModal>
</template>
