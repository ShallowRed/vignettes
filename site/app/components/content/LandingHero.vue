<script setup lang="ts">
// `::landing-hero` opens the landing page: the title, the lede and the two
// links on one axis. It is shorter than the screen, so that the head of the
// first section and its first line show under it. The page stops what moves
// when the visitor pauses it or asks the system for less motion.
defineProps<{
  title: string
  lede: string
  /** The two links: the first is the main one. One to the sandbox is `external`: a link of the router would load its editor on this page. */
  links: { label: string, to: string, external?: boolean }[]
}>()

const { paused } = useLandingMotion()
followReducedMotion()

onMounted(() => watch(paused, off => (document.documentElement.dataset.landingMotion = off ? 'off' : 'on'), { immediate: true }))
onBeforeUnmount(() => delete document.documentElement.dataset.landingMotion)
</script>

<template>
  <section class="hero">
    <h1 class="hero__title">
      {{ title }}<i
        class="gesture-caret"
        aria-hidden="true"
      />
    </h1>
    <p class="hero__lede">
      {{ lede }}
    </p>
    <div class="hero__links">
      <NuxtLink
        v-for="(link, index) in links"
        :key="link.to"
        :to="link.to"
        :external="link.external"
        :prefetch="!link.external"
        :class="index ? 'hero__link landing-focus' : 'hero__link hero__link--main landing-focus'"
      >
        {{ link.label }}<span
          v-if="!index"
          aria-hidden="true"
        >&nbsp;→</span>
      </NuxtLink>
    </div>
  </section>
</template>

<style scoped>
.hero {
  padding: 2.5rem 1rem 1.5rem;
  color: var(--landing-ink);
}

.hero__title {
  font-size: clamp(2.75rem, 12vw, 4.5rem);
  font-weight: 700;
  line-height: 0.98;
  letter-spacing: -0.045em;
}

.hero__title .gesture-caret {
  width: 0.06em;
  height: 0.8em;
  margin-left: 0.08em;
  vertical-align: -0.06em;
  background: var(--landing-accent);
}

.hero__lede {
  margin-top: 1.5rem;
  font-size: 1.125rem;
  line-height: 1.4;
}

.hero__links {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 1.5rem;
  margin-top: 0.75rem;
}

.hero__link {
  display: inline-flex;
  align-items: center;
  min-height: var(--landing-target);
  font-size: 0.9375rem;
}

.hero__link--main {
  font-size: 1.125rem;
  font-weight: 600;
  color: var(--landing-accent);
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 6px;
}

@media (min-width: 1024px) {
  /* The text stands after the margin of the page, at the middle of the height
     the screen leaves above the head of the first section. */
  .hero {
    --u: var(--landing-u);
    display: flex;
    flex-direction: column;
    justify-content: center;
    max-width: calc(var(--u) * 144);
    min-height: calc(100dvh - var(--ui-header-height) - var(--u) * 21);
    margin-inline: auto;
    padding: calc(var(--u) * 4) var(--landing-gutter) calc(var(--u) * 4) var(--landing-margin);
  }

  .hero__title {
    max-width: calc(var(--u) * 110);
    margin: 0;
    font-size: calc(var(--u) * 12.8);
    line-height: 0.95;
    letter-spacing: -0.048em;
  }

  .hero__lede {
    max-width: calc(var(--u) * 62);
    margin-top: calc(var(--u) * 4.4);
    font-size: calc(var(--u) * 2.7);
    line-height: 1.3;
  }

  .hero__links {
    gap: 0 calc(var(--u) * 4);
    margin-top: calc(var(--u) * 3.4);
  }

  .hero__link {
    min-height: 0;
    font-size: max(0.9375rem, calc(var(--u) * 1.8));
  }

  .hero__link--main {
    font-size: calc(var(--u) * 2.2);
  }
}
</style>
