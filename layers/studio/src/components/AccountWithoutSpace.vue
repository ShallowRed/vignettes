<script setup lang="ts">
import { handleField, providerOf } from '#shared/access'
import { useAppSession } from '../composables/useAppSession'

// The home page of an account that is a member of no space: the way to create
// one, or the address that opens one on an instance where accounts create none,
// and the handle an owner needs to invite it.
const { t } = useI18n()
const { session, user } = useAppSession()
const { privacyContact } = useRuntimeConfig().public
useHead({ title: () => t('account.noSpace.pageTitle') })

const login = computed(() => user.value?.login ?? '')
const provider = computed(() => providerOf(login.value))
const creates = computed(() => session.value?.opensSpaces)
</script>

<template>
  <div
    class="mx-auto max-w-md py-10 flex flex-col"
    :class="creates ? 'gap-10' : 'gap-6'"
  >
    <div class="flex flex-col items-start gap-4">
      <div class="flex flex-col gap-2">
        <h1 class="text-xl font-semibold text-highlighted text-balance">
          {{ t('account.noSpace.title') }}
        </h1>
        <p class="text-muted text-pretty">
          {{ t(creates ? 'account.noSpace.create' : 'account.noSpace.description') }}
        </p>
      </div>
      <UButton
        v-if="creates"
        to="/spaces/new"
        icon="i-lucide-plus"
        :label="t('space.create')"
      />
    </div>
    <div class="flex flex-col gap-4">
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
      v-if="privacyContact && !creates"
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
