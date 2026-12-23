<script setup lang="ts">
import { useMutation } from '@pinia/colada'
import { projectApi } from '../api'
import { useCatalogCache } from '../composables/useCatalog'
import { requestErrorMessage } from '../utils/request-error'

// Delete a project: it, its subfolders and all their decks move to the trash
// together (reversible).
// Optimistic — the folder and its decks vanish from the catalog immediately,
// rolling back if the request fails.
const props = defineProps<{ project: { slug: string, title: string }, deckCount: number, subfolderCount?: number }>()
const emit = defineEmits<{ deleted: [slug: string] }>()

const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()

const notice = computed(() => {
  if (props.subfolderCount)
    return t('catalog.projectDelete.noticeWithSubfolders', { subfolders: t('catalog.projectDelete.subfolders', props.subfolderCount), n: props.deckCount }, props.deckCount)
  return props.deckCount > 0
    ? t('catalog.projectDelete.noticeWithDecks', props.deckCount)
    : t('catalog.projectDelete.noticeEmpty')
})
const toast = useToast()
const { removeProjectOptimistic, restoreSnapshot, invalidateAll } = useCatalogCache()

function close() {
  open.value = false
}

// The folder is the variable of the request: the page may open this modal, or
// another, on a second folder before the server answers.
const { mutate: confirm, isLoading: pending } = useMutation({
  mutation: (project: { slug: string, title: string }) => projectApi.trash($fetch, project.slug),
  onMutate: project => removeProjectOptimistic(project.slug),
  onSuccess(_data, project) {
    if (props.project.slug === project.slug)
      open.value = false
    toast.add({
      title: t('catalog.projectDelete.trashed'),
      description: project.title,
      icon: 'i-lucide-trash-2',
      color: 'success',
    })
    emit('deleted', project.slug)
  },
  onError(error: any, project, snapshot) {
    // Roll the optimistic removal back, then surface the failure.
    if (snapshot)
      restoreSnapshot(snapshot)
    toast.add({ title: requestErrorMessage(error, t('catalog.projectDelete.failed')), description: project.title, icon: 'i-lucide-triangle-alert', color: 'error' })
  },
  onSettled: invalidateAll,
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('catalog.projectDelete.title')"
    :description="project.title"
  >
    <template #body>
      <ActionNotice
        icon="i-lucide-trash-2"
        :title="t('catalog.projectDelete.noticeTitle')"
        :description="notice"
      />
    </template>

    <template #footer>
      <FormModalFooter
        :label="t('common.actions.moveToTrash')"
        color="warning"
        icon="i-lucide-trash-2"
        :loading="pending"
        @cancel="close"
        @submit="() => confirm({ ...project })"
      />
    </template>
  </UModal>
</template>
