<script setup lang="ts">
import { postForm } from '../utils/post-form'

// The error screen of the deck routes. `loginRedirect` turns it into a sign-in
// prompt (private deck reached anonymously): the button goes to /login and
// comes back here after.
const props = defineProps<{
  icon: string
  title?: string
  message?: string
  loginRedirect?: string
  /** The signed-in login, on the not-found screen: names the account and offers to switch. */
  accountLogin?: string
  /** The page to show once the account is signed out, the home page by default. */
  switchRedirect?: string
}>()

const { t } = useI18n()
const { loginAddress, spaceLink } = useSpaceAddress()

const actions = computed(() => props.loginRedirect
  ? [{ label: t('common.actions.signIn'), icon: 'i-lucide-log-in', to: loginAddress(props.loginRedirect) }]
  : [])
</script>

<template>
  <ErrorState
    :icon="icon"
    :title="title || t('auth.deckError.defaultTitle')"
    :description="message || t('auth.deckError.defaultMessage')"
    :actions="actions"
    :back="spaceLink('/')"
  >
    <i18n-t
      v-if="accountLogin"
      keypath="auth.deckError.signedInAs"
      tag="p"
      class="text-sm text-muted"
      scope="global"
    >
      <template #login>
        <strong class="text-default">{{ accountLogin }}</strong>
      </template>
      <template #switchAccount>
        <ULink
          class="underline"
          @click="postForm('/auth/logout', switchRedirect ? { redirect: switchRedirect } : {})"
        >
          {{ t('auth.deckError.switchAccount') }}
        </ULink>
      </template>
    </i18n-t>
  </ErrorState>
</template>
