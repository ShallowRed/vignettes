<script setup lang="ts">
// The button that pauses what moves on the landing page and starts it again.
const { paused } = useLandingMotion()
const label = computed(() => paused.value ? 'Relancer les animations' : 'Mettre les animations en pause')
</script>

<template>
  <button
    class="landing-focus"
    type="button"
    :aria-label="label"
    @click="paused = !paused"
  >
    <UIcon
      :name="paused ? 'i-lucide-play' : 'i-lucide-pause'"
      aria-hidden="true"
    />
  </button>
</template>
