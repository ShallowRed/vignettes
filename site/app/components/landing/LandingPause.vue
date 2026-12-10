<script setup lang="ts">
// The button that pauses what moves on the landing page and starts it again.
const { paused } = useLandingMotion()
const { t } = useI18n()
const label = computed(() => t(paused.value ? 'site.landing.play' : 'site.landing.pause'))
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
