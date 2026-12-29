<script setup lang="ts">
import type { AccountRole, IdentityProvider, Invitation } from '#shared/access'
import { ACCOUNT_ROLES, handleField, IDENTITY_PROVIDER_ITEMS, isProviderHandle } from '#shared/access'
import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { usersApi } from '../api'
import { useAppSession } from '../composables/useAppSession'
import { useFormModal } from '../composables/useFormModal'
import { projectsQuery } from '../queries'
import { usersKeys } from '../queries/keys'
import { refetchAfterWrite } from '../queries/refetch'
import { requestErrorMessage } from '../utils/request-error'

/**
 * Invite a person by their provider handle (Google email or GitHub username),
 * with their role and, for a viewer, a folder to read. Once invited, the modal
 * shows the link to send them: the studio sends no email.
 */
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const toast = useToast()
const { space, owner, publishes } = useAppSession()
const { pageAddress } = useSpaceAddress()
const requestFetch = useRequestFetch()
const queryCache = useQueryCache()

const NONE = '__none__'
const providerName = (provider: IdentityProvider) => IDENTITY_PROVIDER_ITEMS.find(({ value }) => value === provider)!.label

const link = ref<string | null>(null)
const { state, errorMessage, runIfValid, onReset, openSinceSent, showRefusal } = useFormModal(
  open,
  () => ({ provider: 'google' as IdentityProvider, handle: '', role: 'viewer' as AccountRole, folder: NONE }),
)
const refusedHandle = ref('')
onReset(() => {
  link.value = null
  refusedHandle.value = ''
})
watch(() => [state.provider, state.handle], () => {
  refusedHandle.value = ''
})

const field = computed(() => handleField(state.provider))
const blockedReason = computed(() => isProviderHandle(state.provider, state.handle) ? undefined : t(field.value.missingKey))

// The other members of a personal space are viewers.
const choosesRole = computed(() => space.value?.kind !== 'personal')
const roleItems = computed(() => [...ACCOUNT_ROLES].reverse().map(value => ({
  value,
  label: t(`common.role.${value}`),
  description: t(`admin.invite.role.${value === 'viewer' && publishes.value ? 'viewerPublic' : value}`),
})))

// Read with the page, so that the window opens at its final height.
const { data: projects, refresh: refreshProjects } = useQuery({ ...projectsQuery(requestFetch), enabled: () => owner.value })
watch(open, now => now && refreshProjects())
const folders = computed(() => (projects.value ?? []).filter(({ slug }) => !slug.includes('/')))
const folderItems = computed(() => [
  { label: t('admin.invite.noFolder'), value: NONE },
  ...folders.value.map(({ slug, title }) => ({ label: title, value: slug })),
])

const { mutate: submit, isLoading: pending } = useMutation({
  mutation: (invitation: Invitation) => usersApi.invite(requestFetch, invitation),
  async onSuccess({ joined }, { provider, handle }) {
    if (joined)
      await refetchAfterWrite(queryCache, usersKeys.all)
    if (!joined && openSinceSent())
      refusedHandle.value = t('admin.invite.alreadyMember')
    else if (!joined)
      showRefusal(t('admin.invite.alreadyMember'), handle)
    else if (openSinceSent())
      link.value = new URL(pageAddress('/'), window.location.origin).href
    else
      toast.add({ title: t('admin.invite.readyTitle'), description: t('admin.invite.readyDescription', { login: handle, provider: providerName(provider) }), icon: 'i-lucide-user-plus', color: 'success' })
  },
  onError(error: any, { handle, folder }) {
    const message = error?.statusCode === 429
      ? t('common.tooManyAttempts')
      : error?.statusCode === 404
        ? t(folder ? 'admin.invite.folderMissing' : 'admin.invite.failed')
        : requestErrorMessage(error, t('admin.invite.failed'))
    showRefusal(message, handle)
  },
})

function invite() {
  const { provider, handle, role, folder } = state
  runIfValid(!blockedReason.value && !pending.value, () => submit({
    provider,
    handle: handle.trim(),
    role,
    ...(role === 'viewer' && folder !== NONE && { folder }),
  }))
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t(link ? 'admin.invite.readyTitle' : 'admin.invite.title')"
    :description="link
      ? t('admin.invite.readyDescription', { login: state.handle.trim(), provider: providerName(state.provider) })
      : space?.name"
  >
    <template #body>
      <CopyField
        v-if="link"
        :label="t('admin.invite.link')"
        :value="link"
        :copy-label="t('admin.invite.copy')"
        :copied-message="t('admin.invite.copied')"
        :failed-message="t('admin.invite.copyFailed')"
      />
      <form
        v-else
        class="flex flex-col gap-6"
        @submit.prevent="invite"
      >
        <UFormField
          :label="t(field.labelKey)"
          :help="t('admin.invite.linkNext')"
          :error="refusedHandle || undefined"
        >
          <div class="flex items-center gap-2">
            <USelect
              v-model="state.provider"
              :items="IDENTITY_PROVIDER_ITEMS"
              class="w-28 shrink-0"
              :aria-label="t('admin.invite.provider')"
            />
            <UInput
              v-model="state.handle"
              :type="state.provider === 'google' ? 'email' : 'text'"
              :placeholder="t(field.placeholderKey)"
              :aria-label="t(field.labelKey)"
              autofocus
              class="min-w-0 flex-1"
            />
          </div>
        </UFormField>

        <URadioGroup
          v-if="choosesRole"
          v-model="state.role"
          :legend="t('admin.invite.roleLegend')"
          :items="roleItems"
          :ui="{ fieldset: 'gap-3' }"
        />

        <UFormField
          v-if="state.role === 'viewer' && folders.length > 0"
          :label="t('admin.invite.folder')"
          :help="t('admin.invite.folderHelp')"
        >
          <USelect
            v-model="state.folder"
            :items="folderItems"
            class="w-full"
          />
        </UFormField>

        <FormError :message="errorMessage" />
      </form>
    </template>
    <template #footer>
      <div
        v-if="link"
        class="flex justify-end w-full"
      >
        <UButton
          :label="t('admin.invite.done')"
          @click="() => { open = false }"
        />
      </div>
      <FormModalFooter
        v-else
        :label="t('admin.invite.submit')"
        icon="i-lucide-user-plus"
        :loading="pending"
        :blocked-reason="blockedReason"
        @cancel="() => { open = false }"
        @submit="invite"
      />
    </template>
  </UModal>
</template>
