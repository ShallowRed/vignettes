<script setup lang="ts">
import type { AppSession } from '#shared/access'
import { outsideSpaces } from '#shared/access'
import { useAppSession } from '../composables/useAppSession'

// The home page of a space is its catalog. With the space addresses, the
// address of the studio without a space leads a member to a space on the server
// (`server/middleware/01.origins.ts`): here, a visitor goes to the login page,
// also from a link of a page of the instance, a closed account to its own page,
// and an account without a space reads how to join one.
definePageMeta({
  middleware: () => {
    const session = useState<AppSession | null>('app-session').value
    if (outsideSpaces(session) && !session?.loggedIn)
      return navigateTo(session?.closingUntil ? '/account' : '/login')
  },
})

const { session } = useAppSession()
</script>

<template>
  <AccountWithoutSpace v-if="outsideSpaces(session)" />
  <CatalogHome v-else />
</template>
