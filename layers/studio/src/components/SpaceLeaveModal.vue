<script setup lang="ts">
import type { AccountProfile } from '#shared/access'
import { FIRST_SPACE, LAST_OWNER } from '#shared/spaces'
import { useMutation } from '@pinia/colada'
import { spacesApi } from '../api'
import { useAccountRefresh } from '../composables/useAccountRefresh'
import { refusalData } from '../utils/request-error'

// Leave a space, or learn that its only owner first gives the role to another member.
const props = defineProps<{ space: AccountProfile['spaces'][number] }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const { spaceLink } = useSpaceAddress()
const toast = useToast()
const refreshAccount = useAccountRefresh()

const { mutate: leave, isLoading: pending } = useMutation({
  mutation: (space: { id: number, name: string }) => spacesApi.leave($fetch, space.id),
  onSuccess: (_data, { name }) => toast.add({ title: t('account.leave.done'), description: name, icon: 'i-lucide-check', color: 'success' }),
  onError(error, { name }) {
    // The other owner left meanwhile: once read again, the account gives this window its other text.
    if (refusalData(error)?.reason !== LAST_OWNER)
      toast.add({ title: t('account.leave.failed'), description: name, icon: 'i-lucide-triangle-alert', color: 'error' })
  },
  async onSettled(_data, error, { id }) {
    await refreshAccount()
    // The page may have opened this window on another space meanwhile.
    if (!error && props.space.id === id)
      open.value = false
  },
})
const title = computed(() => t(props.space.soleOwner ? 'account.soleOwner.title' : 'account.leave.title'))
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="space.name"
  >
    <template #body>
      <p
        v-if="space.soleOwner"
        class="text-sm text-default text-pretty"
      >
        {{ t('account.soleOwner.leave') }}
        <template v-if="space.id !== FIRST_SPACE">
          {{ t('account.soleOwner.unused') }}
        </template>
      </p>
      <ActionNotice
        v-else
        :title="t('account.leave.notice')"
        :description="t('account.leave.description')"
      />
    </template>
    <template #footer>
      <div
        v-if="space.soleOwner"
        class="flex justify-end gap-2 w-full"
      >
        <UButton
          :label="t('common.actions.cancel')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          v-bind="spaceLink('/users', space.slug)"
          :label="t('account.soleOwner.members')"
          icon="i-lucide-users"
        />
      </div>
      <FormModalFooter
        v-else
        :label="t('account.leave.submit')"
        icon="i-lucide-log-out"
        color="error"
        :loading="pending"
        @cancel="open = false"
        @submit="leave({ ...space })"
      />
    </template>
  </UModal>
</template>
