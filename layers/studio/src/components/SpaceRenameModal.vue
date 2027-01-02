<script setup lang="ts">
import type { AccountProfile } from '#shared/access'
import { SPACE_TITLE_LENGTH } from '#shared/spaces/creation'
import { useMutation } from '@pinia/colada'
import { spacesApi } from '../api'
import { useAccountRefresh } from '../composables/useAccountRefresh'
import { useFormModal } from '../composables/useFormModal'

// Change the name the studio shows for a space; its address stays.
const props = defineProps<{ space: AccountProfile['spaces'][number] }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const toast = useToast()
const refreshAccount = useAccountRefresh()
const { state, errorMessage, runIfValid, openSinceSent, showRefusal } = useFormModal(open, () => ({ name: props.space.name }))
const blockedReason = computed(() => state.name.trim() ? undefined : t('catalog.form.missing.name'))

const { mutate: rename, isLoading: pending } = useMutation({
  mutation: ({ id, name }: { id: number, name: string }) => spacesApi.rename($fetch, id, name),
  async onSuccess(_data, { name }) {
    await refreshAccount()
    if (openSinceSent())
      open.value = false
    toast.add({ title: t('account.rename.done'), description: name, icon: 'i-lucide-check', color: 'success' })
  },
  onError: (_error, { name }) => showRefusal(t('account.rename.failed'), name),
})
function submit() {
  runIfValid(!blockedReason.value && !pending.value, () => rename({ id: props.space.id, name: state.name.trim() }))
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('account.rename.title')"
  >
    <template #body>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField
          :label="t('common.fields.name')"
          :help="t('account.rename.help')"
          required
        >
          <UInput
            v-model="state.name"
            autofocus
            :maxlength="SPACE_TITLE_LENGTH"
            class="w-full"
          />
        </UFormField>
        <FormError :message="errorMessage" />
      </form>
    </template>
    <template #footer>
      <FormModalFooter
        :label="t('common.actions.save')"
        icon="i-lucide-check"
        :loading="pending"
        :blocked-reason="blockedReason"
        @cancel="open = false"
        @submit="submit"
      />
    </template>
  </UModal>
</template>
