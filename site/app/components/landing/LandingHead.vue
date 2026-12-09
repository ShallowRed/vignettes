<script setup lang="ts">
// The head of a section of the landing page: a rule, the number of the
// section and its title, written as a Markdown heading, beside the button
// that pauses the page when the section moves. On a wide screen it stands at the top of the section, which is the
// positioned element around it.
defineProps<{
  /** The number written in the margin, as a slide number. */
  number?: number
  title?: string
  /** The `id` of the title, for the element the title names. */
  titleId?: string
  /** Whether the section moves, and shows the button that pauses the page. */
  motion?: boolean
}>()
</script>

<template>
  <span
    class="head__rule"
    aria-hidden="true"
  />
  <span
    v-if="number"
    class="landing-number head__number"
    aria-hidden="true"
  >{{ number }}</span>
  <div
    v-if="title"
    class="head__bar"
  >
    <h2
      :id="titleId"
      class="head__title"
    >
      <span aria-hidden="true">## </span>{{ title }}
    </h2>
    <LandingPause
      v-if="motion"
      class="head__motion"
    />
  </div>
</template>

<style scoped>
.head__rule,
.head__number {
  display: none;
}

.head__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 1rem;
}

.head__title {
  font-family: var(--font-mono);
  font-size: 0.875rem;
  color: var(--landing-accent);
}

/* The button is as large as a finger needs, its icon ends where the section
   does, and the bar stays as tall as the title. */
.head__motion {
  display: grid;
  place-items: center end;
  width: var(--landing-target);
  height: var(--landing-target);
  margin: -1rem 0;
  color: var(--landing-dim);
  cursor: pointer;
}

.head__motion:hover {
  color: var(--landing-accent);
}

@media (min-width: 1024px) {
  .head__rule {
    position: absolute;
    top: calc(var(--landing-u) * 4);
    right: 0;
    left: var(--landing-margin);
    display: block;
    border-top: 2px solid var(--landing-ink);
  }

  .head__number {
    position: absolute;
    top: calc(var(--landing-u) * 7.6);
    right: var(--landing-gutter);
    display: block;
  }

  .head__bar {
    position: absolute;
    top: calc(var(--landing-u) * 7.6);
    right: calc(var(--landing-gutter) + var(--landing-u) * 4);
    left: var(--landing-margin);
    margin: 0;
  }

  .head__title {
    font-size: max(0.75rem, calc(var(--landing-u) * 1.4));
  }

  .head__motion {
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    margin: -0.25rem 0;
  }
}
</style>
