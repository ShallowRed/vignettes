<script setup lang="ts">
import type { CreateProjectInput, Project, ProjectIcon } from '#shared/projects'
import { slugifyProject } from '#shared/projects'
import { useMutation } from '@pinia/colada'
import { isDeckSlug, joinFolderPath } from '@vignettes/core/deck'
import { projectApi } from '../api'
import { useCatalogCache } from '../composables/useCatalog'
import { useDerivedSlug } from '../composables/useDerivedSlug'
import { useFormModal } from '../composables/useFormModal'
import { requestErrorMessage } from '../utils/request-error'

// Create-project modal: a first-class catalog folder, or a subfolder of `parent`,
// a top-level folder shown read-only. The slug is one segment and follows the
// title until edited by hand (`useDerivedSlug`); left empty, the server derives it.
const props = defineProps<{ parent?: Project }>()
const emit = defineEmits<{ created: [Project] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const toast = useToast()
const { invalidateAll } = useCatalogCache()

const { state, errorMessage, runIfValid, onReset, openSinceSent, showRefusal } = useFormModal(
  open,
  () => ({ title: '', slug: '', color: null as string | null, icon: null as ProjectIcon | null }),
)
const { slug, fill: fillSlug } = useDerivedSlug(state, () => state.title, slugifyProject)
onReset(fillSlug)

const slugValid = computed(() => state.slug === '' || isDeckSlug(state.slug))
const path = computed(() => joinFolderPath(props.parent?.slug, state.slug || '…'))
const labels = computed(() => props.parent
  ? { title: t('common.actions.newSubfolder'), submit: t('catalog.projectCreate.submitSubfolder'), created: t('catalog.projectCreate.createdSubfolder'), name: t('catalog.projectCreate.subfolderNamePlaceholder') }
  : { title: t('common.actions.newFolder'), submit: t('catalog.projectCreate.submit'), created: t('catalog.projectCreate.created'), name: t('catalog.projectCreate.namePlaceholder') })

const { track } = useStudioEvent()
// The mutation receives the folder it creates: the window may close and open
// again on another form before the server answers.
const { mutate: runCreate, isLoading: pending } = useMutation({
  mutation: (folder: CreateProjectInput) => projectApi.create($fetch, folder),
  async onSuccess(project) {
    track('project-created', {})
    // Refetch the folders query so the new folder is present before we navigate.
    await invalidateAll()
    toast.add({ title: labels.value.created, description: project.title, icon: 'i-lucide-folder-plus', color: 'success' })
    // The page of the folder opens if the window stayed open since the form was sent.
    if (!openSinceSent())
      return
    open.value = false
    emit('created', project)
  },
  onError(e: any, folder) {
    showRefusal(e?.statusCode === 409
      ? t('catalog.form.addressTaken', { slug: joinFolderPath(folder.parent, folder.slug ?? '…') })
      : requestErrorMessage(e, t('catalog.form.createFailed')), folder.title)
  },
})

const blockedReason = computed(() => {
  if (!state.title.trim())
    return t('catalog.form.missing.name')
  return slugValid.value ? undefined : t('catalog.form.missing.addressInvalid')
})

function close() {
  open.value = false
}

function submit() {
  runIfValid(!blockedReason.value && !pending.value, () => runCreate({
    title: state.title.trim(),
    ...(state.color ? { color: state.color } : {}),
    ...(state.icon ? { icon: state.icon } : {}),
    ...(props.parent ? { parent: props.parent.slug } : {}),
    ...(state.slug ? { slug: state.slug } : {}),
  }))
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="labels.title"
  >
    <template #body>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField
          v-if="parent"
          :label="t('catalog.projectCreate.parent')"
        >
          <FolderName :folder="parent" />
        </UFormField>

        <ProjectFormFields
          v-model:title="state.title"
          v-model:slug="slug"
          v-model:icon="state.icon"
          v-model:color="state.color"
          :address-help="t('catalog.projectCreate.addressHelp', { slug: path })"
          :regenerate-label="t('catalog.projectCreate.fillFromName')"
          :slug-valid="slugValid"
          :name-placeholder="labels.name"
          :color-help="t('catalog.projectCreate.colorHelp')"
          @regenerate="fillSlug"
        />

        <UAlert
          v-if="errorMessage"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="errorMessage"
        />
      </form>
    </template>

    <template #footer>
      <FormModalFooter
        :label="labels.submit"
        icon="i-lucide-folder-plus"
        :loading="pending"
        :blocked-reason="blockedReason"
        @cancel="close"
        @submit="submit"
      />
    </template>
  </UModal>
</template>
