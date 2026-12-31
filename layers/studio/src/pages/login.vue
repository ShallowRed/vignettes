<script setup lang="ts">
import { outsideSpaces, safeRedirectPath } from '#shared/access'
import { isDeckPage } from '#shared/origins'
import { spacePath, splitSpacePath } from '#shared/origins/space-address'
import { presentationAddress } from '../utils/presentation-address'

definePageMeta({
  layout: false,
})

const { t, locale } = useI18n()
const route = useRoute()
const error = computed(() => route.query.error as string | undefined)

// Carry the intended destination across the OAuth round-trip: stash it in a
// short-lived cookie the GitHub onSuccess handler reads to redirect back. A login
// opened without a destination drops the one of a login the person gave up; the
// page keeps it after a failed login, which they may try again.
const redirectCookie = useCookie<string | null>('auth_redirect', { maxAge: 600, sameSite: 'lax' })
const redirect = computed(() => route.query.redirect ? safeRedirectPath(route.query.redirect) : undefined)
onMounted(() => {
  if (redirect.value)
    redirectCookie.value = redirect.value
  else if (!error.value)
    redirectCookie.value = null
})

// On an instance that serves its decks apart, a signed-in person sent here on
// their way to a deck opens it with a click in the studio, the navigation that
// receives the ticket of the deck origin.
const { session, loggedIn, user } = useAppSession()
const { spaceLink } = useSpaceAddress()
const originSide = useOriginSide()
const deckToOpen = computed(() => originSide.value === 'studio' && loggedIn.value && redirect.value && isDeckPage(splitSpacePath(redirect.value).path) ? redirect.value : undefined)

// The deck origin answers a deck closed to the account by asking to sign in,
// since it does not know the account of a request without a ticket: this page
// says that the account cannot open it, in the words of an address that names
// no deck. Any other failure leaves the deck to its page.
const requestFetch = useRequestFetch()
const { data: closed } = await useAsyncData('login-deck-closed', async () => {
  if (!deckToOpen.value)
    return false
  const { space, path } = splitSpacePath(deckToOpen.value)
  const check = '/api/auth/deck'
  return await requestFetch(space ? spacePath(space, check) : check, { query: { page: path } })
    .then(() => false, error => error?.statusCode === 404)
})
useHead({ title: () => closed.value ? t('auth.deckError.notFoundTitle') : t('auth.login.pageTitle') })

// With the space addresses, the studio leads a visitor here from its own
// address: the page tells a person who is in no space how to join or create one,
// and links to the site that presents Vignettes, which holds the documentation of
// `NUXT_PUBLIC_HELP_URL`. The way back is the catalog of the space the visitor
// comes from.
const { helpUrl, privacyContact } = useRuntimeConfig().public
const legal = useLegalPages()
const suspension = computed(() => session.value?.suspension)
const withoutSpace = computed(() => session.value?.spaces?.every(({ invited }) => invited) && !suspension.value)
const siteUrl = computed(() => presentationAddress(helpUrl, locale.value))
const catalogLink = computed(() => {
  if (!outsideSpaces(session.value))
    return spaceLink('/')
  const { space } = splitSpacePath(redirect.value ?? '/')
  return space ? spaceLink('/', space) : undefined
})

const errorMessage = computed(() => {
  switch (error.value) {
    case 'oauth_failed':
      return t('auth.login.oauthFailed')
    default:
      return error.value ? t('auth.login.genericError') : ''
  }
})

// Only offer the providers this deployment holds credentials for.
const { data: providers } = await useFetch('/api/auth/providers')
const noProvider = computed(() => providers.value && !providers.value.github && !providers.value.google)

// Dev-only shortcut: GitHub OAuth needs secrets + a network round-trip, so local
// iteration on gated features logs in as a synthetic per-role account instead.
// `import.meta.dev` is a build constant → this block is stripped from production.
const isDev = import.meta.dev
const devRedirect = computed(() => redirect.value ? `&redirect=${encodeURIComponent(redirect.value)}` : '')
const devRoles = computed(() => [
  { role: 'owner', label: t('common.role.owner'), icon: 'i-lucide-shield' },
  { role: 'editor', label: t('common.role.editor'), icon: 'i-lucide-pencil' },
  { role: 'viewer', label: t('common.role.viewer'), icon: 'i-lucide-eye' },
])
</script>

<template>
  <NuxtLayout
    v-if="closed"
    name="default"
  >
    <DeckError
      icon="i-lucide-file-question"
      :title="t('auth.deckError.notFoundTitle')"
      :message="t('auth.deckError.notFoundMessage')"
      :account-login="user?.login"
      :switch-redirect="route.fullPath"
    />
  </NuxtLayout>
  <div
    v-else
    class="tailwind-app min-h-dvh bg-muted flex items-center justify-center p-8"
  >
    <UCard
      class="w-full max-w-md"
      :ui="{ root: 'ring-0 border-0 shadow-lg' }"
    >
      <div class="flex flex-col items-center text-center gap-2">
        <div class="grid place-items-center size-14 rounded-2xl bg-primary/10 text-primary mb-1">
          <VignettesMark class="w-9" />
        </div>
        <h1 class="text-2xl font-bold text-highlighted">
          Vignettes
        </h1>
        <template v-if="deckToOpen">
          <p class="text-muted mb-4">
            {{ t('auth.login.openDeckDescription', { path: deckToOpen }) }}
          </p>
          <UButton
            :to="deckToOpen"
            external
            icon="i-lucide-presentation"
            :label="t('auth.login.openDeck')"
            size="lg"
            block
          />
        </template>

        <template v-else>
          <p class="text-muted mb-4 max-w-full wrap-anywhere">
            {{ user?.login ? t('auth.login.signedIn', { login: user.login }) : t('auth.login.tagline') }}
          </p>

          <UAlert
            v-if="errorMessage"
            role="alert"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :description="errorMessage"
            class="mb-2 text-left"
          />

          <UAlert
            v-if="suspension"
            color="warning"
            variant="subtle"
            icon="i-lucide-lock"
            :title="t('auth.login.suspended.title')"
            class="mb-2 text-left"
          >
            <template #description>
              <p class="wrap-anywhere">
                {{ t('auth.login.suspended.reason', { reason: suspension }) }}
              </p>
              <i18n-t
                v-if="privacyContact"
                keypath="auth.login.suspended.contact"
                tag="p"
                class="mt-2"
                scope="global"
              >
                <template #contact>
                  <ContactLink />
                </template>
              </i18n-t>
            </template>
          </UAlert>

          <ActionNotice
            v-if="noProvider"
            :title="t('auth.login.noProviderTitle')"
            :description="t('auth.login.noProviderDescription')"
            icon="i-lucide-key-round"
            class="w-full text-left"
          />

          <UButton
            v-if="providers?.github"
            to="/auth/github"
            external
            icon="i-lucide-github"
            :label="t('auth.login.withGithub')"
            color="neutral"
            size="lg"
            block
          />

          <UButton
            v-if="providers?.google"
            to="/auth/google"
            external
            icon="i-ri-google-fill"
            :label="t('auth.login.withGoogle')"
            color="neutral"
            size="lg"
            block
          />
          <p
            v-if="providers?.google"
            class="text-xs text-muted text-left"
          >
            {{ t('auth.login.sharedAccessHint') }}
          </p>

          <template v-if="isDev">
            <USeparator
              label="dev"
              class="my-3"
            />
            <div class="w-full rounded-lg border border-dashed border-warning/40 bg-warning/5 p-3">
              <p class="text-xs text-muted mb-2 flex items-center gap-1.5">
                <UIcon
                  name="i-lucide-flask-conical"
                  class="size-3.5 text-warning"
                />
                {{ t('auth.login.devLogin') }}
              </p>
              <div class="flex gap-2">
                <UButton
                  v-for="entry in devRoles"
                  :key="entry.role"
                  :to="`/auth/dev-login?role=${entry.role}${devRedirect}`"
                  external
                  :icon="entry.icon"
                  :label="entry.label"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  block
                />
              </div>
            </div>
          </template>
        </template>

        <USeparator
          :label="t('common.or')"
          class="my-3"
        />

        <i18n-t
          v-if="withoutSpace"
          :keypath="session?.opensSpaces ? 'auth.login.creation' : privacyContact ? 'auth.login.invitationContact' : 'auth.login.invitation'"
          tag="p"
          class="mb-1 text-sm text-muted text-pretty"
          scope="global"
        >
          <template #contact>
            <ContactLink />
          </template>
        </i18n-t>
        <UButton
          v-if="withoutSpace && loggedIn"
          to="/"
          icon="i-lucide-id-card"
          :label="t('auth.login.identifier')"
          color="neutral"
          variant="ghost"
          size="sm"
        />
        <UButton
          v-if="catalogLink"
          v-bind="catalogLink"
          icon="i-lucide-arrow-left"
          :label="t('common.actions.backToDecks')"
          color="neutral"
          variant="ghost"
          size="sm"
        />
        <UButton
          v-if="withoutSpace && siteUrl"
          :to="siteUrl"
          icon="i-lucide-presentation"
          :label="t('auth.login.discover')"
          color="neutral"
          variant="ghost"
          size="sm"
        />
        <div class="flex flex-wrap justify-center">
          <UButton
            to="/confidentialite"
            :label="t('common.header.privacy')"
            color="neutral"
            variant="link"
            size="xs"
          />
          <template v-if="legal">
            <UButton
              :to="legal.terms"
              :label="t('common.header.terms')"
              color="neutral"
              variant="link"
              size="xs"
            />
            <UButton
              :to="legal.notice"
              :label="t('common.header.legal')"
              color="neutral"
              variant="link"
              size="xs"
            />
          </template>
        </div>
      </div>
    </UCard>
  </div>
</template>
