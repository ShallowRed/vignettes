<script setup lang="ts">
import type { AppSession } from '#shared/access'
import { providerOf } from '#shared/access'
import { MAX_SPACES_PER_ACCOUNT } from '#shared/spaces'
import { useQuery } from '@pinia/colada'
import { useAppSession } from '../../composables/useAppSession'
import { spaceOpeningQuery } from '../../queries'

// Where an account creates a space, on an instance that lets accounts do so.
definePageMeta({
  layout: false,
  middleware: (to) => {
    const session = useState<AppSession | null>('app-session').value
    if (!session?.opensSpaces)
      return abortNavigation(createError({ statusCode: 404, statusMessage: 'Not found' }))
    if (!session.loggedIn)
      return navigateTo(useSpaceAddress().loginAddress(to.path))
  },
})

const { t } = useI18n()
const { user, space } = useAppSession()
const { openHome, loginAddress } = useSpaceAddress()
useHead({ title: () => t('space.new.title') })

const { data: opening, error, status, refetch } = useQuery(spaceOpeningQuery(useRequestFetch()))

const breadcrumb = computed(() => space.value && [{ label: t('common.home'), to: '/' }, { label: t('space.new.title') }])
const provider = computed(() => providerOf(user.value?.login ?? ''))
</script>

<template>
  <NuxtLayout
    name="default"
    :breadcrumb="breadcrumb"
  >
    <div class="mx-auto max-w-lg flex flex-col gap-6">
      <h1 class="text-xl font-semibold text-highlighted">
        {{ t('space.new.title') }}
      </h1>
      <AsyncSection
        :status="status"
        :error="error"
        :loaded="Boolean(opening)"
        :retry="() => refetch()"
      >
        <template #pending>
          <div class="flex flex-col gap-6">
            <USkeleton class="h-32 rounded-lg" />
            <USkeleton
              v-for="i in 2"
              :key="i"
              class="h-14 rounded-lg"
            />
          </div>
        </template>

        <template v-if="opening">
          <UAlert
            v-if="!opening.emailVerified"
            color="warning"
            variant="subtle"
            icon="i-lucide-mail-warning"
            :title="t('space.new.unverified.title')"
            :description="t(`space.new.unverified.${provider}`)"
          >
            <template #actions>
              <UButton
                v-if="provider === 'github'"
                to="https://github.com/settings/emails"
                target="_blank"
                trailing-icon="i-lucide-arrow-up-right"
                :label="t('space.new.unverified.settings')"
                color="neutral"
                variant="outline"
                size="xs"
              />
              <UButton
                :to="loginAddress('/spaces/new')"
                :label="t('space.new.unverified.signIn')"
                color="neutral"
                variant="ghost"
                size="xs"
              />
            </template>
          </UAlert>
          <UAlert
            v-else-if="opening.created >= MAX_SPACES_PER_ACCOUNT"
            color="neutral"
            variant="subtle"
            icon="i-lucide-info"
            :title="t('space.new.tooMany', { count: MAX_SPACES_PER_ACCOUNT })"
          />
          <SpaceCreateForm
            v-else
            :has-personal="opening.hasPersonal"
            :personal-closing-until="opening.personalClosingUntil"
            :person="user?.name || user?.login || ''"
            @cancel="openHome"
            @refused="refetch()"
          />
        </template>
      </AsyncSection>
    </div>
  </NuxtLayout>
</template>
