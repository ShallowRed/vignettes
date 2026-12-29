<script setup lang="ts">
import type { NuxtError } from '#app'
import type { ButtonProps } from '@nuxt/ui'
import { SPACE_SUSPENDED } from '#shared/spaces'
import { useAppSession } from './composables/useAppSession'

/**
 * The page Nuxt renders when a request fails outside a page's own handling: a
 * wrong URL, a deck the actor may not open, a server error. Deck pages keep
 * their own texts (`DeckError`), which say more about access, on the same
 * `ErrorState`. The browser loads the way back: the server leads a member to the
 * last space from the error page of an address that names no space.
 */
const props = defineProps<{ error: NuxtError<{ reason?: string, explanation?: string }> }>()

const { t } = useI18n()
const { loginAddress, pageAddress, homeLink } = useSpaceAddress()
const route = useRoute()
// A member of a suspended space (`server/utils/space-suspension.ts`): its owner
// reads the reason, and the page leads to another space of the account.
const suspended = computed(() => props.error.data?.reason === SPACE_SUSPENDED)
const explanation = computed(() => suspended.value ? props.error.data?.explanation : undefined)
const { spaces } = useAppSession()
const { privacyContact } = useRuntimeConfig().public
const back = computed(() => suspended.value ? undefined : { to: pageAddress('/'), external: true })
const actions = computed<ButtonProps[]>(() => {
  if (suspended.value)
    return spaces.value.some(space => !space.suspended && !space.invited) ? [{ label: t('common.error.suspendedSpace.openAnother'), ...homeLink() }] : []
  return props.error.statusCode === 401 ? [{ label: t('common.actions.signIn'), icon: 'i-lucide-log-in', to: loginAddress(route.fullPath) }] : []
})

const known = computed(() => suspended.value ? 'suspendedSpace' : [401, 403, 404].includes(props.error.statusCode) ? String(props.error.statusCode) : 'other')
const title = computed(() => t(`common.error.${known.value}.title`))
const description = computed(() => explanation.value ? t('common.error.suspendedSpace.reason', { reason: explanation.value }) : t(`common.error.${known.value}.description`))
useHead({ title })
</script>

<template>
  <AppShell>
    <NuxtLayout name="default">
      <ErrorState
        :icon="suspended ? 'i-lucide-lock' : error.statusCode === 404 ? 'i-lucide-file-question' : 'i-lucide-triangle-alert'"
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
          v-if="!suspended"
          class="text-xs text-dimmed"
        >
          {{ error.statusCode }}
        </p>
      </ErrorState>
    </NuxtLayout>
  </AppShell>
</template>
