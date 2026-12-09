<script setup lang="ts">
// `::landing-call` closes the landing page: one link, as large as a heading.
defineProps<{
  label: string
  to: string
  /** The number written in the margin, as a slide number. */
  number?: number
}>()
</script>

<template>
  <section class="call">
    <LandingHead :number="number" />
    <NuxtLink
      class="call__link landing-focus"
      :to="to"
    >
      {{ label }}<span aria-hidden="true"> →</span>
    </NuxtLink>
  </section>
</template>

<style scoped>
.call {
  padding: 3rem 1rem 4rem;
  color: var(--landing-ink);
}

.call__link {
  --landing-focus-offset: 6px;
  display: block;
  margin-top: 1.5rem;
  font-size: clamp(2rem, 9vw, 3.5rem);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.04em;
  color: var(--landing-accent);
  text-decoration: underline;
  text-decoration-thickness: 0.05em;
  text-underline-offset: 0.12em;
}

@media (min-width: 1024px) {
  .call {
    --u: var(--landing-u);
    position: relative;
    max-width: calc(var(--u) * 144);
    margin-inline: auto;
    padding: calc(var(--u) * 11) var(--landing-gutter) calc(var(--u) * 14) var(--landing-margin);
  }

  .call__link {
    max-width: calc(var(--u) * 100);
    margin: 0;
    font-size: calc(var(--u) * 8);
  }
}
</style>
