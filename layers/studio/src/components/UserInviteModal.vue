<script setup lang="ts">
import type { AccountRole, AccountSummary, IdentityProvider } from '#shared/access'
import { ACCOUNT_ROLES, handleField, IDENTITY_PROVIDER_ITEMS, isProviderHandle } from '#shared/access'
import { useMutation, useQueryCache } from '@pinia/colada'
import { usersApi } from '../api'
import { useSentWindow } from '../composables/useFormModal'
import { usersKeys } from '../queries/keys'
import { refetchAfterWrite } from '../queries/refetch'
import { requestErrorMessage } from '../utils/request-error'

/**
 * Add an account from the accounts page: name it by its provider handle (Google
 * email or GitHub username) and give it a global role. The account exists right
 * away, so it can be granted deck or folder access before its first login.
 */
const emit = defineEmits<{ invited: [account: AccountSummary] }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const toast = useToast()
const requestFetch = useRequestFetch()
const queryCache = useQueryCache()

const provider = ref<IdentityProvider>('google')
const handle = ref('')
const role = ref<AccountRole>('viewer')
const field = computed(() => handleField(provider.value))
const blockedReason = computed(() => isProviderHandle(provider.value, handle.value) ? undefined : t(field.value.missingKey))

const roleItems = computed(() => ACCOUNT_ROLES.map(value => ({ label: t(`common.role.${value}`), value })))

watch(open, (isOpen) => {
  if (isOpen) {
    handle.value = ''
    role.value = 'viewer'
  }
})

const { markSent, openSinceSent } = useSentWindow(open)
// The mutation receives the account it adds: the window may open again on an
// empty form before the server answers.
const { mutate: submit, isLoading: busy } = useMutation({
  async mutation(invited: { provider: IdentityProvider, handle: string, role: AccountRole }) {
    const account = await usersApi.invite(requestFetch, invited.provider, invited.handle)
    // `invite` always creates a viewer; a stronger role is a second, explicit step.
    if (invited.role !== 'viewer' && account.role !== invited.role)
      await usersApi.setRole(requestFetch, account.id, invited.role)
    return account
  },
  async onSuccess(account) {
    await refetchAfterWrite(queryCache, usersKeys.all)
    toast.add({ title: t('admin.invite.added'), description: t('admin.invite.addedDescription', { login: account.login }), icon: 'i-lucide-user-plus', color: 'success' })
    if (openSinceSent())
      open.value = false
    emit('invited', account)
  },
  onError(error: any, invited) {
    toast.add({ title: requestErrorMessage(error, t('admin.invite.addFailed')), description: invited.handle, icon: 'i-lucide-triangle-alert', color: 'error' })
  },
})

function add() {
  if (blockedReason.value || busy.value)
    return
  markSent()
  submit({ provider: provider.value, handle: handle.value.trim(), role: role.value })
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('admin.invite.title')"
    :description="t('admin.invite.description')"
  >
    <template #body>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="add"
      >
        <UFormField :label="t(field.labelKey)">
          <div class="flex items-center gap-2">
            <USelect
              v-model="provider"
              :items="IDENTITY_PROVIDER_ITEMS"
              class="w-28"
              :aria-label="t('admin.invite.provider')"
            />
            <UInput
              v-model="handle"
              :type="provider === 'google' ? 'email' : 'text'"
              :placeholder="t(field.placeholderKey)"
              :aria-label="t(field.labelKey)"
              autofocus
              class="flex-1"
            />
          </div>
        </UFormField>

        <UFormField
          :label="t('admin.invite.globalRole')"
          :description="t('admin.invite.globalRoleDescription')"
        >
          <USelect
            v-model="role"
            :items="roleItems"
            class="w-full"
          />
        </UFormField>

        <p class="text-xs text-muted">
          {{ t('admin.invite.noEmail', { provider: provider === 'google' ? 'Google' : 'GitHub' }) }}
        </p>
      </form>
    </template>
    <template #footer>
      <FormModalFooter
        :label="t('admin.invite.submit')"
        icon="i-lucide-user-plus"
        :loading="busy"
        :blocked-reason="blockedReason"
        @cancel="() => { open = false }"
        @submit="add"
      />
    </template>
  </UModal>
</template>
