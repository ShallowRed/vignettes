<script setup lang="ts">
import type { AccountProfile } from '#shared/access'
import type { RenameSpace } from '#shared/spaces/creation'
import { SPACE_NAME_LIMIT } from '#shared/spaces'
import { SPACE_TITLE_LENGTH } from '#shared/spaces/creation'
import { useMutation } from '@pinia/colada'
import { spacesApi } from '../api'
import { useAccountRefresh } from '../composables/useAccountRefresh'
import { useFormModal } from '../composables/useFormModal'
import { useSpaceName } from '../composables/useSpaceName'
import { refusalData } from '../utils/request-error'

// Change the name the studio shows for a space, and its address.
const props = defineProps<{ space: AccountProfile['spaces'][number] }>()
const open = defineModel<boolean>('open', { required: true })

const { t } = useI18n()
const toast = useToast()
const refreshAccount = useAccountRefresh()
const { state, errorMessage, runIfValid, openSinceSent, showRefusal } = useFormModal(open, () => ({ name: props.space.name, slug: props.space.slug, opened: props.space.slug }))
// Another owner may change the address while the window is open: the one it opened on tells what this person typed.
const moved = computed(() => state.slug !== state.opened)
const { slugError, blockedReason: slugBlocked, refuse } = useSpaceName(toRef(state, 'slug'))
const blockedReason = computed(() => state.name.trim() ? moved.value ? slugBlocked.value : undefined : t('catalog.form.missing.name'))
const help = computed(() => t(`account.rename.${props.space.addressFixed ? 'fixed' : moved.value ? 'moved' : 'address'}`))

const { mutate: rename, isLoading: pending } = useMutation({
  mutation: ({ id, title, slug }: RenameSpace & { id: number }) => spacesApi.rename($fetch, id, { title, slug }),
  async onSuccess(_data, { title }) {
    await refreshAccount()
    if (openSinceSent())
      open.value = false
    toast.add({ title: t('account.rename.done'), description: title, icon: 'i-lucide-check', color: 'success' })
  },
  async onError(error: any, { title, slug }) {
    if (openSinceSent() && slug && refuse(slug, error))
      return
    const fixed = refusalData(error)?.reason === SPACE_NAME_LIMIT
    showRefusal(t(fixed ? 'account.rename.fixed' : error?.statusCode === 429 ? 'common.tooManyAttempts' : 'account.rename.failed'), title)
    if (fixed) {
      state.slug = state.opened
      await refreshAccount()
    }
  },
})
function submit() {
  runIfValid(!blockedReason.value && !pending.value, () => rename({ id: props.space.id, title: state.name.trim(), slug: moved.value ? state.slug : undefined }))
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('account.rename.title')"
    :description="space.name"
  >
    <template #body>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField
          :label="t('common.fields.name')"
          required
        >
          <UInput
            v-model="state.name"
            autofocus
            :maxlength="SPACE_TITLE_LENGTH"
            class="w-full"
          />
        </UFormField>
        <SpaceAddressField
          v-model="state.slug"
          :error="moved ? slugError : undefined"
          :help="help"
          :fixed="space.addressFixed"
        />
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
