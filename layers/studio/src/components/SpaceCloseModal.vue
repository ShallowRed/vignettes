<script setup lang="ts">
import type { AccountSpace } from '#shared/access'
import { closingEnd } from '#shared/spaces'
import { useMutation } from '@pinia/colada'
import { spacesApi } from '../api'
import { useAccountRefresh } from '../composables/useAccountRefresh'
import { longDate } from '../utils/short-date'

// Close a space, which its owners may reopen for `CLOSING_DAYS`.
const props = defineProps<{ space: AccountSpace }>()
const open = defineModel<boolean>('open', { required: true })

const { t, locale } = useI18n()
const toast = useToast()
const refreshAccount = useAccountRefresh()

const { mutate: close, isLoading: pending } = useMutation({
  mutation: (space: { id: number, name: string }) => spacesApi.close($fetch, space.id),
  onSuccess: (_data, { name }) => toast.add({ title: t('account.closeSpace.done'), description: name, icon: 'i-lucide-trash-2', color: 'success' }),
  onError: (_error, { name }) => toast.add({ title: t('account.closeSpace.failed'), description: name, icon: 'i-lucide-triangle-alert', color: 'error' }),
  async onSettled(_data, error, { id }) {
    await refreshAccount()
    // The page may have opened this window on another space meanwhile.
    if (!error && props.space.id === id)
      open.value = false
  },
})
const until = computed(() => open.value ? longDate(closingEnd(new Date()), locale.value) : '')
const description = computed(() => props.space.kind === 'personal' ? t('account.closeSpace.personal', { space: props.space.name }) : props.space.name)
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('account.closeSpace.title')"
    :description="description"
  >
    <template #body>
      <ActionNotice
        :title="t(`account.closeSpace.notice.${space.kind}`)"
        :description="t(`account.closeSpace.description.${space.kind}`, { date: until })"
      />
    </template>
    <template #footer>
      <FormModalFooter
        :label="t('account.closeSpace.submit')"
        icon="i-lucide-trash-2"
        color="error"
        :loading="pending"
        @cancel="open = false"
        @submit="close({ ...space })"
      />
    </template>
  </UModal>
</template>
