<script setup lang="ts">
import type { NuxtError } from '#app'

/**
 * The page Nuxt renders when a request fails outside a page's own handling: a
 * wrong URL, a deck the actor may not open, a server error. Deck pages keep
 * their own texts (`DeckError`), which say more about access, on the same
 * `ErrorState`. The browser loads the way back: the server leads a member to the
 * last space from the error page of an address that names no space.
 */
const props = defineProps<{ error: NuxtError }>()

const { t } = useI18n()
const { loginAddress, pageAddress } = useSpaceAddress()
const route = useRoute()
const known = computed(() => [401, 403, 404].includes(props.error.statusCode) ? String(props.error.statusCode) : 'other')
const title = computed(() => t(`common.error.${known.value}.title`))
const description = computed(() => t(`common.error.${known.value}.description`))
useHead({ title })
</script>

<template>
  <AppShell>
    <NuxtLayout name="default">
      <ErrorState
        :icon="error.statusCode === 404 ? 'i-lucide-file-question' : 'i-lucide-triangle-alert'"
        :title="title"
        :description="description"
        :actions="error.statusCode === 401 ? [{ label: t('common.actions.signIn'), icon: 'i-lucide-log-in', to: loginAddress(route.fullPath) }] : []"
        :back="{ to: pageAddress('/'), external: true }"
      >
        <p class="text-xs text-dimmed">
          {{ error.statusCode }}
        </p>
      </ErrorState>
    </NuxtLayout>
  </AppShell>
</template>
