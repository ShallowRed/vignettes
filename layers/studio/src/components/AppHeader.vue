<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'
import { useAppSession } from '../composables/useAppSession'
import { postForm } from '../utils/post-form'

// App chrome: the brand and the path to the page on the left, the account menu
// on the right, or the way to sign out for a closed account.
defineProps<{ breadcrumb?: BreadcrumbItem[] }>()

const { t } = useI18n()
const { session } = useAppSession()
</script>

<template>
  <UHeader
    :toggle="false"
    :ui="{ left: 'min-w-0', right: 'lg:flex-none' }"
  >
    <template #left>
      <AppTitle :items="breadcrumb" />
    </template>

    <template #right>
      <UButton
        v-if="session?.closingUntil"
        :label="t('common.actions.signOut')"
        icon="i-lucide-log-out"
        color="neutral"
        variant="ghost"
        @click="postForm('/auth/logout')"
      />
      <AccountMenu v-else />
    </template>
  </UHeader>
</template>
