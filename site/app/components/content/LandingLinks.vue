<script setup lang="ts">
// `::landing-links` lists the pages of the documentation under the subjects of
// the landing page: the links alone, one group for each subject.
defineProps<{
  /** The heading of the section. */
  title: string
  /** The number written in the margin, as a slide number. */
  number?: number
  groups: {
    title: string
    links: { label: string, to: string }[]
  }[]
}>()

const id = useId()
</script>

<template>
  <nav
    class="links"
    :aria-labelledby="id"
  >
    <LandingHead
      :number="number"
      :title="title"
      :title-id="id"
    />
    <div class="links__groups">
      <section
        v-for="group in groups"
        :key="group.title"
      >
        <h3>{{ group.title }}</h3>
        <ul>
          <li
            v-for="link in group.links"
            :key="link.label"
          >
            <NuxtLink
              class="landing-focus"
              :to="link.to"
            >
              {{ link.label }}
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>
  </nav>
</template>

<style scoped>
.links {
  position: relative;
  padding: 3rem 1rem 1rem;
  color: var(--landing-ink);
}

.links__groups {
  display: grid;
  gap: 2rem;
  margin-top: 1.5rem;
}

.links h3 {
  font-size: 0.875rem;
  color: var(--landing-dim);
}

.links ul {
  margin-top: 0.25rem;
}

/* A link is as tall as a finger needs, and its text alone is underlined. */
.links a {
  display: flex;
  align-items: center;
  min-height: var(--landing-target);
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: -0.015em;
}

.links a:hover,
.links a:focus-visible {
  color: var(--landing-accent);
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 5px;
}

@media (min-width: 1024px) {
  .links {
    --u: var(--landing-u);
    max-width: calc(var(--u) * 144);
    margin-inline: auto;
    padding: calc(var(--u) * 12.8) var(--landing-gutter) calc(var(--u) * 9) var(--landing-margin);
  }

  .links__groups {
    grid-template-columns: repeat(3, 1fr);
    gap: calc(var(--u) * 6);
    margin: 0;
  }

  .links h3 {
    font-size: max(0.8125rem, calc(var(--u) * 1.5));
    font-weight: 500;
  }

  .links ul {
    margin-top: calc(var(--u) * 1);
  }

  .links a {
    min-height: calc(var(--u) * 4.4);
    font-size: calc(var(--u) * 2.4);
  }
}
</style>
