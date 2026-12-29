<script setup lang="ts">
import type { AccountProfile } from '#shared/access'
import { closingEnd, FIRST_SPACE, SOLE_OWNER, SPACE_SUSPENDED } from '#shared/spaces'
import { useMutation } from '@pinia/colada'
import { accountApi } from '../api'
import { useAccountRefresh } from '../composables/useAccountRefresh'
import { refusalData } from '../utils/request-error'
import { longDate } from '../utils/short-date'

// Close the account, or learn which spaces keep it open: the ones the operator
// suspended, then the teams that would lose their only owner.
const props = defineProps<{ account: AccountProfile, identity: string, personal?: AccountProfile['spaces'][number] }>()
const open = defineModel<boolean>('open', { required: true })

const { t, locale } = useI18n()
const { spaceLink } = useSpaceAddress()
const { privacyContact } = useRuntimeConfig().public
const toast = useToast()
const refreshAccount = useAccountRefresh()

const suspended = computed(() => props.account.spaces.filter(space => space.suspended && space.soleOwner))
const orphans = computed(() => props.account.spaces.filter(space => space.soleOwner && space.kind === 'team' && !space.closingUntil))
const blocking = computed(() => suspended.value.length > 0 ? suspended.value : orphans.value)
const obstacle = computed(() => suspended.value.length > 0 ? 'account.close.suspended.description' : orphans.value.some(space => space.id === FIRST_SPACE) ? 'account.soleOwner.closeFirst' : 'account.soleOwner.close')
const title = computed(() => t(suspended.value.length > 0 ? 'account.close.suspended.title' : orphans.value.length > 0 ? 'account.soleOwner.title' : 'account.close.title'))

const teams = computed(() => props.account.spaces.filter(space => space.kind === 'team' && !space.invited && !space.closingUntil && space.role !== 'viewer').map(space => space.name))
const teamNames = computed(() => new Intl.ListFormat(locale.value).format(teams.value))
const until = computed(() => open.value ? longDate(closingEnd(new Date()), locale.value) : '')

const { mutate: close, isLoading: pending } = useMutation({
  mutation: () => accountApi.close($fetch),
  onError(error) {
    // A space changed meanwhile: once read again, the account names it in this window.
    if (![SOLE_OWNER, SPACE_SUSPENDED].includes(refusalData(error)?.reason as string))
      toast.add({ title: t('account.close.failed'), icon: 'i-lucide-triangle-alert', color: 'error' })
  },
  // The page closes this window as soon as it reads that the account is closed.
  async onSettled(_data, error) {
    await refreshAccount()
    if (!error)
      open.value = false
  },
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="identity"
  >
    <template #body>
      <div
        v-if="blocking.length > 0"
        class="flex flex-col gap-4"
      >
        <p class="text-sm text-default text-pretty">
          {{ t(obstacle, blocking.length) }}
        </p>
        <ul class="flex flex-col gap-2">
          <li
            v-for="space in blocking"
            :key="space.id"
            class="flex items-center gap-3 rounded-lg border border-default px-3 py-2"
          >
            <p class="min-w-0 flex-1 text-sm font-medium text-highlighted wrap-anywhere">
              {{ space.name }}
            </p>
            <UButton
              v-if="suspended.length === 0"
              v-bind="spaceLink('/users', space.slug)"
              :label="t('account.soleOwner.members')"
              :aria-label="t('account.soleOwner.membersOf', { space: space.name })"
              color="neutral"
              variant="subtle"
              size="xs"
            />
          </li>
        </ul>
        <i18n-t
          v-if="suspended.length > 0 && privacyContact"
          keypath="account.close.suspended.contact"
          tag="p"
          class="text-sm text-muted text-pretty"
          scope="global"
        >
          <template #contact>
            <ContactLink />
          </template>
        </i18n-t>
      </div>
      <template v-else>
        <ActionNotice
          :title="t(personal && !personal.closingUntil ? 'account.close.noticePersonal' : 'account.close.notice')"
          :description="t(`account.close.${personal ? personal.closingUntil ? 'descriptionApart' : 'descriptionPersonal' : 'description'}`, { date: until })"
        />
        <p
          v-if="teams.length > 0"
          class="mt-4 text-sm text-muted text-pretty"
        >
          {{ t('account.close.teams', { spaces: teamNames }, teams.length) }}
        </p>
      </template>
    </template>
    <template #footer>
      <div
        v-if="blocking.length > 0"
        class="flex justify-end w-full"
      >
        <UButton
          :label="t('common.actions.close')"
          color="neutral"
          variant="subtle"
          @click="open = false"
        />
      </div>
      <FormModalFooter
        v-else
        :label="t('account.close.submit')"
        icon="i-lucide-trash-2"
        color="error"
        :loading="pending"
        @cancel="open = false"
        @submit="close()"
      />
    </template>
  </UModal>
</template>
