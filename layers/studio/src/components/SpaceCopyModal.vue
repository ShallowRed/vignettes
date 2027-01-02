<script setup lang="ts">
import type { AccountSpace } from '#shared/access'
import type { Project } from '#shared/projects'
import type { SpaceCopySource } from '../composables/useSpaceCopy'
import { spacePath } from '#shared/origins/space-address'
import { folderChoices } from '#shared/projects'
import { weightLabel } from '#shared/spaces'
import { useMutation } from '@pinia/colada'
import { TEXT_LIMIT_REFUSAL } from '@vignettes/core/deck'
import { deckApi, projectApi } from '../api'
import { refusalData } from '../utils/request-error'

// Copy a deck or a folder to another space of the person: the copies are private
// there. The window waits for the end of the copy.
const props = defineProps<{ source: SpaceCopySource, targets: AccountSpace[] }>()
const emit = defineEmits<{ close: [] }>()

const NONE = '__none__'
const { t, te, locale } = useI18n()
const toast = useToast()
const { openSpace } = useSpaceAddress()
const spaceId = ref(props.targets[0]?.id)
const target = computed(() => props.targets.find(({ id }) => id === spaceId.value))
const spaceItems = computed(() => props.targets.map(({ id, name }) => ({ label: name, value: id })))

const isFolder = computed(() => props.source.decks !== undefined)
const folder = ref(NONE)
const folders = ref<Project[]>([])
const folderItems = computed(() => [{ label: t('catalog.project.none'), value: NONE }, ...folderChoices(folders.value)])
const errorMessage = ref('')
watch(target, async (space) => {
  errorMessage.value = ''
  folder.value = NONE
  folders.value = []
  if (!space || isFolder.value)
    return
  // The router reaches the routes of the space of this page alone.
  const found = await window.fetch(spacePath(space.slug, '/api/projects')).then(answer => answer.ok ? answer.json() : [], () => [])
  if (target.value === space)
    folders.value = found
}, { immediate: true })

function refusalMessage(error: unknown): string {
  const refusal = refusalData(error)
  const key = `space.copy.limits.${refusal?.reason}`
  if (refusal?.reason === 'space-storage-full')
    return t('editor.imageUpload.spaceStorageFull')
  if (!te(key))
    return t('space.copy.failed')
  const limit = Number(refusal?.limit)
  const weighed = refusal?.reason === TEXT_LIMIT_REFUSAL || refusal?.reason === 'space-full'
  return t('space.copy.full', { limit: t(key, { limit: weighed ? weightLabel(limit, locale.value) : limit }) })
}

const { mutate: copy, isLoading: pending } = useMutation({
  mutation: ({ id }: AccountSpace) => isFolder.value
    ? projectApi.copy($fetch, props.source.slug, { space: id })
    : deckApi.copy($fetch, props.source.slug, { space: id, ...(folder.value !== NONE && { folder: folder.value }) }),
  onMutate() {
    errorMessage.value = ''
  },
  onSuccess(_data, { name, slug }) {
    emit('close')
    toast.add({
      title: t(isFolder.value ? 'space.copy.folderDone' : 'space.copy.deckDone'),
      description: t('space.copy.into', { title: props.source.title, space: name }),
      icon: 'i-lucide-copy',
      color: 'success',
      actions: [{ label: t('space.copy.open'), color: 'neutral', variant: 'outline', onClick: () => openSpace(slug) }],
    })
  },
  onError(error) {
    errorMessage.value = refusalMessage(error)
  },
})
</script>

<template>
  <UModal
    :title="t('space.copy.title')"
    :description="isFolder ? t('space.copy.folder', { title: source.title, decks: t('catalog.deck.count', source.decks ?? 0) }) : source.title"
    :close="!pending && { onClick: () => emit('close') }"
    :dismissible="!pending"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <UFormField :label="t('space.copy.space')">
          <USelect
            v-model="spaceId"
            :items="spaceItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="!isFolder"
          :label="t('catalog.fields.project')"
        >
          <USelect
            v-model="folder"
            :items="folderItems"
            class="w-full"
          />
        </UFormField>
        <p class="text-sm text-muted text-pretty">
          {{ t(isFolder ? 'space.copy.folderNote' : 'space.copy.deckNote') }}
        </p>
        <FormError :message="errorMessage" />
      </div>
    </template>
    <template #footer>
      <FormModalFooter
        :label="t('space.copy.submit')"
        icon="i-lucide-copy"
        :loading="pending"
        :held="pending"
        @cancel="emit('close')"
        @submit="target && copy(target)"
      />
    </template>
  </UModal>
</template>
