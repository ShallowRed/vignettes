<script setup lang="ts">
import { useStudioPort } from '../composables/useStudioPort'

/**
 * The page of the editor, which the edit page of the studio shows in a frame:
 * it draws a text that another person may have written, so it is served by the
 * deck origin, without the session. It holds nothing of a deck by itself; the
 * edit page gives it the text, by its port, and shows its own waiting state.
 */
definePageMeta({ layout: false })
useSeoMeta({ robots: 'noindex' })

const { start, port } = useStudioPort()
</script>

<template>
  <div class="tailwind-app h-screen flex flex-col overflow-hidden bg-muted">
    <FramedEditor
      v-if="start"
      :start="start"
      :port="port"
    />
  </div>
</template>
