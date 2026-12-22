<script setup lang="ts">
import { DECK_IMAGE_URL } from '@vignettes/nuxt/injection-keys'

// The text of a deck names its files without the space: every page of the studio
// that draws one, the catalog and the editor, loads them from the space. A deck
// page reads them at the address of the text, on the origin of the space.
const { space, deckFileAddress } = useSpaceAddress()
if (space.value && useOriginSide().value === 'studio')
  provide(DECK_IMAGE_URL, deckFileAddress)
</script>

<template>
  <AppShell>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </AppShell>
</template>
