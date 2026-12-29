<script setup lang="ts">
import { handleField, providerOf } from '#shared/access'
import { useAppSession } from '../composables/useAppSession'

// The home page of an account without a space: the spaces that invite it, or the
// handle an owner needs to invite it, and the way to create one, or the address
// that opens one on an instance where accounts create none.
const { t } = useI18n()
const { session, user, spaces } = useAppSession()
const { spaceLink } = useSpaceAddress()
const { host } = useRequestURL()
const { privacyContact } = useRuntimeConfig().public

const invitations = computed(() => spaces.value.filter(({ invited, suspended, closingUntil }) => invited && !suspended && !closingUntil))
const invited = computed(() => invitations.value.length > 0)
useHead({ title: () => t(invited.value ? 'account.invitation.pageTitle' : 'account.noSpace.pageTitle') })

const login = computed(() => user.value?.login ?? '')
const provider = computed(() => providerOf(login.value))
const creates = computed(() => session.value?.opensSpaces)
</script>

<template>
  <div
    class="mx-auto max-w-md py-10 flex flex-col"
    :class="creates ? 'gap-10' : 'gap-6'"
  >
    <div
      v-if="invited"
      class="flex flex-col gap-4"
    >
      <div class="flex flex-col gap-2">
        <h1 class="text-xl font-semibold text-highlighted text-balance">
          {{ t('account.invitation.title', invitations.length) }}
        </h1>
        <p class="text-muted text-pretty">
          {{ t('account.invitation.description', invitations.length) }}
        </p>
      </div>
      <ul class="flex flex-col gap-2">
        <li
          v-for="space in invitations"
          :key="space.id"
          class="flex flex-wrap items-center gap-3 list-row"
        >
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-highlighted wrap-anywhere">
              {{ space.name }}
            </p>
            <p class="text-xs text-muted wrap-anywhere">
              {{ host }}/{{ space.slug }}
            </p>
          </div>
          <UButton
            v-bind="spaceLink('/', space.slug)"
            :label="t('account.invitation.open')"
            :aria-label="t('account.invitation.openNamed', { space: space.name })"
          />
        </li>
      </ul>
    </div>
    <div
      v-if="creates || !invited"
      class="flex flex-col items-start gap-4"
    >
      <div class="flex flex-col gap-2">
        <component
          :is="invited ? 'h2' : 'h1'"
          class="font-semibold text-highlighted text-balance"
          :class="{ 'text-xl': !invited }"
        >
          {{ t(invited ? 'space.create' : 'account.noSpace.title') }}
        </component>
        <p class="text-muted text-pretty">
          {{ t(creates ? 'account.noSpace.create' : 'account.noSpace.description') }}
        </p>
      </div>
      <UButton
        v-if="creates"
        to="/spaces/new"
        icon="i-lucide-plus"
        :label="t('space.create')"
        :color="invited ? 'neutral' : 'primary'"
        :variant="invited ? 'outline' : 'solid'"
      />
    </div>
    <div
      v-if="!invited"
      class="flex flex-col gap-4"
    >
      <div
        v-if="creates"
        class="flex flex-col gap-2"
      >
        <h2 class="font-semibold text-highlighted">
          {{ t('account.noSpace.join') }}
        </h2>
        <p class="text-muted text-pretty">
          {{ t('account.noSpace.joinDescription') }}
        </p>
      </div>
      <CopyField
        :label="t(creates ? `account.noSpace.${provider}` : handleField(provider).labelKey)"
        :value="login"
        :copy-label="t('account.noSpace.copy')"
        :copied-message="t('account.noSpace.copied')"
        :failed-message="t('account.noSpace.copyFailed')"
      />
    </div>
    <i18n-t
      v-if="privacyContact && !creates && !invited"
      keypath="account.noSpace.contact"
      tag="p"
      class="text-sm text-muted"
      scope="global"
    >
      <template #contact>
        <ContactLink />
      </template>
    </i18n-t>
  </div>
</template>
