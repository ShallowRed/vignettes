<script setup lang="ts">
import type { Project, ProjectPatch } from '#shared/projects'
import { lastFolderSegment, PROJECT_ICONS, slugifyProject } from '#shared/projects'
import { useMutation } from '@pinia/colada'
import { isDeckSlug, joinFolderPath, parentOf } from '@vignettes/core/deck'
import { projectApi } from '../api'
import { useCatalogCache } from '../composables/useCatalog'
import { useFormModal } from '../composables/useFormModal'
import { requestErrorMessage } from '../utils/request-error'

// Edit a project's metadata (name, color, slug). Changing the slug cascades to
// the folder's subtree and grants; old /projects/<slug> links stop resolving.
// The slug field edits the last segment of the path; a subfolder keeps its parent.
const props = defineProps<{ project: { slug: string, title: string, color?: string | null, icon?: string | null } }>()
/** `saved` gives the folder and the address it had before. */
const emit = defineEmits<{ saved: [project: Project, previousSlug: string] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const toast = useToast()
const { invalidateAll } = useCatalogCache()

const parent = computed(() => parentOf(props.project.slug))
const { state, errorMessage, runIfValid, showRefusal } = useFormModal(open, () => ({
  title: props.project.title,
  slug: lastFolderSegment(props.project.slug),
  color: props.project.color ?? null,
  icon: PROJECT_ICONS.find(icon => icon === props.project.icon) ?? null,
}))

const slugValid = computed(() => isDeckSlug(state.slug))
const path = computed(() => joinFolderPath(parent.value, state.slug || '…'))
const slugChanged = computed(() => path.value !== props.project.slug)

// The mutation receives the folder it changes: the page may open this modal, or
// another, on a second folder before the server answers.
const { mutate: runSave, isLoading: pending } = useMutation({
  mutation: ({ slug, patch }: { slug: string, title: string, patch: ProjectPatch }) => projectApi.update($fetch, slug, patch),
  async onSuccess(project, { slug }) {
    // Title/color/slug all change the folders query; a slug change also cascades
    // to the decks' project, so refresh both catalog queries.
    await invalidateAll()
    // Opened again on the same folder, the form still holds the earlier values.
    if (props.project.slug === slug)
      open.value = false
    toast.add({ title: t('catalog.projectEdit.saved'), description: project.title, icon: 'i-lucide-check', color: 'success' })
    emit('saved', project, slug)
  },
  onError(e: any, { title, patch }) {
    showRefusal(e?.statusCode === 409
      ? t('catalog.form.addressTaken', { slug: patch.slug })
      : requestErrorMessage(e, t('catalog.projectEdit.saveFailed')), title)
  },
})

const blockedReason = computed(() => {
  if (!state.title.trim())
    return t('catalog.form.missing.name')
  if (!state.slug)
    return t('catalog.form.missing.address')
  return slugValid.value ? undefined : t('catalog.form.missing.addressInvalid')
})

function submit() {
  runIfValid(!blockedReason.value && !pending.value, () => runSave({
    slug: props.project.slug,
    title: props.project.title,
    patch: {
      title: state.title.trim(),
      color: state.color,
      icon: state.icon,
      ...(slugChanged.value ? { slug: path.value } : {}),
    },
  }))
}

function close() {
  open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('catalog.projectEdit.title')"
  >
    <template #body>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ProjectFormFields
          v-model:title="state.title"
          v-model:slug="state.slug"
          v-model:icon="state.icon"
          v-model:color="state.color"
          :address-help="t('catalog.projectEdit.addressHelp', { slug: path })"
          :regenerate-label="t('catalog.projectEdit.regenerateFromName')"
          :slug-valid="slugValid"
          @regenerate="state.slug = slugifyProject(state.title)"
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
        :label="t('common.actions.save')"
        icon="i-lucide-check"
        :loading="pending"
        :blocked-reason="blockedReason"
        @cancel="close"
        @submit="submit"
      />
    </template>
  </UModal>
</template>
