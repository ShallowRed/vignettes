<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { uiThemeMenuItems } from '../../../../layers/studio/src/utils/ui-themes'

// The menu of the interface themes on trial, in the build made from staging
// only.
const uiTheme = useUiTheme()
const { t } = useI18n()
const localePath = useLocalePath()

const trialItems = computed<DropdownMenuItem[]>(() => uiThemeMenuItems(uiTheme.theme.value, uiTheme.setTheme))
</script>

<template>
  <UButton
    :to="localePath('/docs')"
    :label="t('site.documentation')"
    color="neutral"
    variant="ghost"
    class="hidden sm:inline-flex"
  />
  <!-- `external`: the sandbox opens in a document of its own, and a link of the router would load its editor on every page. -->
  <UButton
    :to="localePath('bac-a-sable')"
    :label="t('site.sandbox.title')"
    external
    color="neutral"
    variant="ghost"
    class="hidden sm:inline-flex"
  />
  <ClientOnly v-if="uiTheme.trials">
    <UDropdownMenu :items="trialItems">
      <UButton
        icon="i-lucide-palette"
        color="neutral"
        variant="ghost"
        :aria-label="t('site.uiTheme')"
      />
    </UDropdownMenu>
  </ClientOnly>
</template>
