<script setup lang="ts">
/**
 * The image of a Markdown `![alt](src)` in a deck: an `<img>` element at the
 * address `useDeckImageUrl` gives, whatever image module the host installs.
 */
import { useRuntimeConfig } from '#imports'
import { computed } from 'vue'
import { useDeckImageUrl } from '../composables/useDeckImageUrl.ts'

const props = withDefaults(defineProps<{
  src?: string
  alt?: string
  width?: string | number
  height?: string | number
}>(), { src: '', alt: '' })

const imageUrl = useDeckImageUrl(useRuntimeConfig().app.baseURL)
const address = computed(() => imageUrl(props.src))
</script>

<template>
  <img
    :src="address"
    :alt="alt"
    :width="width"
    :height="height"
  >
</template>
