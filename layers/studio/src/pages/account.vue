<script setup lang="ts">
import type { AccountProfile, AppSession } from '#shared/access'
import type { ButtonProps, DropdownMenuItem } from '@nuxt/ui'
import type { Ref } from 'vue'
import { ROLE_CONFIG } from '#shared/access'
import { CLOSING_DAYS, FIRST_SPACE } from '#shared/spaces'
import { useMutation, useQuery } from '@pinia/colada'
import { focusPlace, placesOfFocus } from '@vignettes/editor/focus-place'
import { accountApi, spacesApi } from '../api'
import { useAccountRefresh } from '../composables/useAccountRefresh'
import { useAppSession } from '../composables/useAppSession'
import { accountQuery } from '../queries'
import { longDate } from '../utils/short-date'
import { isAlmostFull } from '../utils/space-room'

/**
 * The account of the person and its spaces: change the name or the address of
 * one, see its room, download it, leave it, close it, reopen it, close the
 * account. A closed account reads here until when it reopens. An
 * instance whose accounts create no space only reopens what is closed.
 */
definePageMeta({
  layout: false,
  middleware: () => {
    const session = useState<AppSession | null>('app-session').value
    if (!session?.spaces)
      return abortNavigation(createError({ statusCode: 404, statusMessage: 'Not found' }))
    if (!session.loggedIn && !session.closingUntil)
      return navigateTo(useSpaceAddress().loginAddress('/account'))
  },
})

type Space = AccountProfile['spaces'][number]

const { t, locale } = useI18n()
const { session } = useAppSession()
const { spaceLink, archiveLink } = useSpaceAddress()
const route = useRoute()
const toast = useToast()
const { data: account, status, error, refetch } = useQuery(accountQuery(useRequestFetch()))
const refreshAccount = useAccountRefresh()

const closed = computed(() => session.value?.closingUntil)
const title = computed(() => t(closed.value ? 'account.closed.title' : 'account.page.title'))
useHead({ title })
const breadcrumb = computed(() => [{ label: t('common.home'), to: '/' }, { label: t('account.page.title') }])

const changes = computed(() => Boolean(session.value?.opensSpaces))
const identity = computed(() => account.value ? t(`account.page.${account.value.provider}`, { login: account.value.login }) : '')
const personal = computed(() => account.value?.spaces.find(space => space.kind === 'personal' && space.role === 'owner'))

const canReopen = (space: Space) => space.closingUntil !== null && space.role === 'owner' && !space.suspended && !space.invited

function stateOf(space: Space): string {
  if (space.invited)
    return t('common.header.invitation')
  if (space.suspended)
    return t('common.header.suspendedSpace')
  if (space.closingUntil)
    return canReopen(space) ? t('account.page.reopenBefore', { date: longDate(space.closingUntil, locale.value, 'short') }) : t('common.header.closedSpace')
  return t(space === personal.value ? 'space.kind.personal' : ROLE_CONFIG[space.role].labelKey)
}

// The space of a window stays named while the window closes.
const target = ref<Space>()
const current = computed(() => account.value?.spaces.find(space => space.id === target.value?.id) ?? target.value)
const renameOpen = ref(false)
const roomOpen = ref(false)
const leaveOpen = ref(false)
const closeOpen = ref(false)
const accountOpen = ref(false)

function openOn(space: Space, window: Ref<boolean>) {
  target.value = space
  window.value = true
}

function actionsOn(space: Space): DropdownMenuItem[] {
  if (space.invited)
    return []
  if (canReopen(space))
    return [{ label: t('account.space.download'), icon: 'i-lucide-download', ...archiveLink(space.id) }]
  if (!changes.value)
    return []
  const leaves = space !== personal.value && !(space.suspended && space.soleOwner)
  const closes = space.role === 'owner' && !space.suspended && space.id !== FIRST_SPACE
  const owns = space.role === 'owner' && !space.suspended
  return [
    ...(owns ? [{ label: t('account.rename.menu'), icon: 'i-lucide-pencil', onSelect: () => openOn(space, renameOpen) }] : []),
    ...(space.room.length > 0 ? [{ label: t('account.room.menu'), icon: 'i-lucide-gauge', onSelect: () => openOn(space, roomOpen) }] : []),
    ...(owns ? [{ label: t('account.space.download'), icon: 'i-lucide-download', ...archiveLink(space.id) }] : []),
    ...(leaves ? [{ label: t('account.space.leave'), icon: 'i-lucide-log-out', onSelect: () => openOn(space, leaveOpen) }] : []),
    ...(closes ? [{ label: t('account.space.close'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => openOn(space, closeOpen) }] : []),
  ]
}
const rows = computed(() => account.value?.spaces.map(space => ({ space, state: stateOf(space), full: space.room.some(isAlmostFull), actions: actionsOn(space) })) ?? [])

const { mutate: reopenSpace, isLoading: reopening, variables: reopened } = useMutation({
  mutation: (space: Space) => spacesApi.reopen($fetch, space.id),
  onSuccess: (_data, { name }) => toast.add({ title: t('account.space.reopened'), description: name, icon: 'i-lucide-check', color: 'success' }),
  onError: (_error, { name }) => toast.add({ title: t('account.space.reopenFailed'), description: name, icon: 'i-lucide-triangle-alert', color: 'error' }),
  onSettled: refreshAccount,
})
const { mutate: reopenAccount, isLoading: reopeningAccount } = useMutation({
  mutation: () => accountApi.reopen($fetch),
  onSuccess: () => toast.add({ title: t('account.closed.reopened'), icon: 'i-lucide-check', color: 'success' }),
  onError: () => toast.add({ title: t('account.closed.reopenFailed'), icon: 'i-lucide-triangle-alert', color: 'error' }),
  onSettled: refreshAccount,
})
useFocusAfterWait(() => reopening.value || reopeningAccount.value)

// Once closed, the account leaves the page without its window, nor the button that opened it.
let places: ReturnType<typeof placesOfFocus> = []
function openAccountWindow() {
  places = placesOfFocus()
  accountOpen.value = true
}
watch(closed, (until) => {
  if (!until || !accountOpen.value)
    return
  accountOpen.value = false
  // After the window has given the focus back.
  setTimeout(() => focusPlace(places))
}, { flush: 'post' })

const closedActions = computed<ButtonProps[]>(() => [
  { label: t('account.closed.reopen'), icon: 'i-lucide-undo-2', loading: reopeningAccount.value, onClick: () => reopenAccount() },
  ...(personal.value && !personal.value.suspended ? [{ label: t('account.space.download'), icon: 'i-lucide-download', color: 'neutral' as const, variant: 'subtle' as const, ...archiveLink(personal.value.id) }] : []),
])
</script>

<template>
  <NuxtLayout
    name="default"
    :breadcrumb="closed ? undefined : breadcrumb"
  >
    <div class="mx-auto max-w-2xl flex flex-col gap-10">
      <UAlert
        v-if="route.query.download === 'later'"
        role="alert"
        color="warning"
        variant="subtle"
        icon="i-lucide-clock"
        :title="t('account.page.later')"
      />
      <h1
        v-if="!closed"
        class="text-xl font-semibold text-highlighted -mb-6"
      >
        {{ title }}
      </h1>
      <AsyncSection
        :status="status"
        :error="error"
        :loaded="Boolean(account)"
        :retry="() => refetch()"
      >
        <template #pending>
          <div class="flex flex-col gap-2">
            <USkeleton
              v-for="i in 3"
              :key="i"
              class="h-14 rounded-lg"
            />
          </div>
        </template>

        <ErrorState
          v-if="account && closed"
          icon="i-lucide-user-round-x"
          :title="title"
          :description="t(`account.closed.${personal ? personal.closedItself ? 'descriptionApart' : 'descriptionPersonal' : 'description'}`, { date: longDate(closed, locale) })"
          :actions="closedActions"
        />
        <template v-else-if="account">
          <div class="flex items-center gap-3">
            <UAvatar
              :src="account.avatarUrl ?? undefined"
              :alt="account.name || account.login"
              size="lg"
            />
            <div class="min-w-0">
              <p class="font-medium text-highlighted wrap-anywhere">
                {{ account.name || account.login }}
              </p>
              <p class="flex flex-wrap gap-x-3 text-sm text-muted">
                <span class="wrap-anywhere">{{ identity }}</span>
                <span
                  v-if="account.email"
                  class="wrap-anywhere"
                >{{ account.email }}</span>
              </p>
            </div>
          </div>

          <section class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 class="font-semibold text-highlighted">
                {{ t('common.header.spaces') }}
              </h2>
              <UButton
                v-if="changes"
                to="/spaces/new"
                icon="i-lucide-plus"
                :label="t('space.create')"
                color="neutral"
                variant="outline"
                size="sm"
              />
            </div>
            <p
              v-if="rows.length === 0"
              class="text-sm text-muted"
            >
              {{ t('account.noSpace.title') }}
            </p>
            <ul
              v-else
              class="flex flex-col gap-2"
            >
              <li
                v-for="{ space, state, full, actions } in rows"
                :key="space.id"
                class="flex flex-wrap items-center gap-3 list-row"
              >
                <div class="min-w-0 flex-1">
                  <p
                    class="text-sm font-medium wrap-anywhere"
                    :class="space.closingUntil ? 'text-muted' : 'text-highlighted'"
                  >
                    <template v-if="space.closingUntil">
                      {{ space.name }}
                    </template>
                    <NuxtLink
                      v-else
                      v-bind="spaceLink('/', space.slug)"
                      class="rounded-sm hover:underline outline-primary/25 focus-visible:outline-3"
                    >
                      {{ space.name }}
                    </NuxtLink>
                  </p>
                  <p class="text-xs text-muted wrap-anywhere">
                    {{ state }}<template v-if="full">
                      · <UIcon
                        name="i-lucide-triangle-alert"
                        class="size-3.5 align-text-bottom text-warning"
                      /> {{ t('account.room.almostFull') }}
                    </template>
                  </p>
                </div>
                <UButton
                  v-if="canReopen(space)"
                  :label="t('account.space.reopen')"
                  :aria-label="t('account.space.reopenNamed', { space: space.name })"
                  icon="i-lucide-undo-2"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                  :loading="reopening && reopened?.id === space.id"
                  :disabled="reopening"
                  @click="reopenSpace(space)"
                />
                <UDropdownMenu
                  v-if="actions.length > 0"
                  :items="actions"
                  :content="{ align: 'end' }"
                >
                  <UButton
                    icon="i-lucide-ellipsis-vertical"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :aria-label="t('account.page.actionsOf', { space: space.name })"
                  />
                </UDropdownMenu>
              </li>
            </ul>
          </section>

          <section
            v-if="changes"
            class="flex flex-col items-start gap-3"
          >
            <h2 class="font-semibold text-highlighted">
              {{ t('account.close.section') }}
            </h2>
            <p class="text-sm text-muted text-pretty">
              {{ t(personal && !personal.closingUntil ? 'account.close.introPersonal' : 'account.close.intro', { days: CLOSING_DAYS }) }}
            </p>
            <UButton
              :label="t('account.close.open')"
              color="error"
              variant="outline"
              @click="openAccountWindow"
            />
          </section>

          <SpaceRenameModal
            v-if="current"
            v-model:open="renameOpen"
            :space="current"
          />
          <SpaceRoomModal
            v-if="current"
            v-model:open="roomOpen"
            :space="current"
          />
          <SpaceLeaveModal
            v-if="current"
            v-model:open="leaveOpen"
            :space="current"
          />
          <SpaceCloseModal
            v-if="current"
            v-model:open="closeOpen"
            :space="current"
          />
          <AccountCloseModal
            v-model:open="accountOpen"
            :account="account"
            :identity="identity"
            :personal="personal"
          />
        </template>
      </AsyncSection>
    </div>
  </NuxtLayout>
</template>
