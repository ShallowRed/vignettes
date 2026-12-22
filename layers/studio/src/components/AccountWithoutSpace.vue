<script setup lang="ts">
import { handleField, isProviderHandle } from '#shared/access'
import { useAppSession } from '../composables/useAppSession'

// The home page of an account that is a member of no space: the handle an owner
// needs to invite it, and the address that opens a space.
const { t } = useI18n()
const { user } = useAppSession()
const { privacyContact } = useRuntimeConfig().public
useHead({ title: () => t('account.noSpace.pageTitle') })

const login = computed(() => user.value?.login ?? '')
const labelKey = computed(() => handleField(isProviderHandle('google', login.value) ? 'google' : 'github').labelKey)
</script>

<template>
  <div class="mx-auto max-w-md py-10 flex flex-col gap-6">
    <div class="flex flex-col gap-2">
      <h1 class="text-xl font-semibold text-highlighted text-balance">
        {{ t('account.noSpace.title') }}
      </h1>
      <p class="text-muted text-pretty">
        {{ t('account.noSpace.description') }}
      </p>
    </div>
    <CopyField
      :label="t(labelKey)"
      :value="login"
      :copy-label="t('account.noSpace.copy')"
      :copied-message="t('account.noSpace.copied')"
      :failed-message="t('account.noSpace.copyFailed')"
    />
    <i18n-t
      v-if="privacyContact"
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
