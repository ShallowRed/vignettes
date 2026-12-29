<script setup lang="ts">
import type { NuxtError } from '#app'
import type { ButtonProps } from '@nuxt/ui'
import { SPACE_CLOSING, SPACE_SUSPENDED } from '#shared/spaces'
import { useMutation } from '@pinia/colada'
import { spacesApi } from './api'
import { useAppSession } from './composables/useAppSession'
import { longDate } from './utils/short-date'

/**
 * The page Nuxt renders when a request fails outside a page's own handling: a
 * wrong URL, a deck the actor may not open, a server error. Deck pages keep
 * their own texts (`DeckError`), which say more about access, on the same
 * `ErrorState`. The browser loads the way back: the server leads a member to the
 * last space from the error page of an address that names no space.
 */
const props = defineProps<{ error: NuxtError<{ reason?: string, explanation?: string, until?: string, owner?: boolean }> }>()

const { t, locale } = useI18n()
const { loginAddress, pageAddress, homeLink, archiveLink } = useSpaceAddress()
const route = useRoute()
// A member of a suspended or closed space (`server/utils/space-state.ts`): its
// owner reads the reason, or reopens the space, and the page leads a member to
// another space of the account.
const suspended = computed(() => props.error.data?.reason === SPACE_SUSPENDED)
const closed = computed(() => props.error.data?.reason === SPACE_CLOSING)
const refused = computed(() => suspended.value || closed.value)
const explanation = computed(() => suspended.value ? props.error.data?.explanation : undefined)
const { space, spaces } = useAppSession()
const { privacyContact } = useRuntimeConfig().public
const back = computed(() => refused.value ? undefined : { to: pageAddress('/'), external: true })
const toast = useToast()
const { mutate: reopen, isLoading: reopening, status: reopened } = useMutation({
  mutation: (id: number) => spacesApi.reopen($fetch, id),
  onSuccess: () => window.location.reload(),
  onError: () => toast.add({ title: t('account.space.reopenFailed'), icon: 'i-lucide-triangle-alert', color: 'error' }),
})
const actions = computed<ButtonProps[]>(() => {
  if (closed.value && props.error.data?.owner && space.value) {
    const { id } = space.value
    return [
      // The page stays until the browser has loaded the space.
      { label: t('account.space.reopenSpace'), icon: 'i-lucide-undo-2', loading: reopening.value || reopened.value === 'success', onClick: () => reopen(id) },
      { label: t('account.space.download'), icon: 'i-lucide-download', color: 'neutral', variant: 'subtle', ...archiveLink(id) },
    ]
  }
  if (refused.value)
    return spaces.value.some(space => !space.suspended && !space.closingUntil && !space.invited) ? [{ label: t('common.error.openAnotherSpace'), ...homeLink() }] : []
  return props.error.statusCode === 401 ? [{ label: t('common.actions.signIn'), icon: 'i-lucide-log-in', to: loginAddress(route.fullPath) }] : []
})

const known = computed(() => suspended.value ? 'suspendedSpace' : closed.value ? 'closedSpace' : [401, 403, 404].includes(props.error.statusCode) ? String(props.error.statusCode) : 'other')
const title = computed(() => t(`common.error.${known.value}.title`))
const description = computed(() => {
  if (explanation.value)
    return t('common.error.suspendedSpace.reason', { reason: explanation.value })
  if (closed.value)
    return t(`common.error.closedSpace.${props.error.data?.owner ? 'owner' : 'member'}`, { date: longDate(props.error.data!.until!, locale.value) })
  return t(`common.error.${known.value}.description`)
})
useHead({ title })
</script>

<template>
  <AppShell>
    <NuxtLayout name="default">
      <ErrorState
        :icon="suspended ? 'i-lucide-lock' : closed ? 'i-lucide-trash-2' : error.statusCode === 404 ? 'i-lucide-file-question' : 'i-lucide-triangle-alert'"
        :title="title"
        :description="description"
        :actions="actions"
        :back="back"
      >
        <i18n-t
          v-if="explanation && privacyContact"
          keypath="common.error.suspendedSpace.contact"
          tag="p"
          class="max-w-md text-sm text-muted text-pretty"
          scope="global"
        >
          <template #contact>
            <ContactLink />
          </template>
        </i18n-t>
        <p
          v-if="!refused"
          class="text-xs text-dimmed"
        >
          {{ error.statusCode }}
        </p>
      </ErrorState>
    </NuxtLayout>
  </AppShell>
</template>
