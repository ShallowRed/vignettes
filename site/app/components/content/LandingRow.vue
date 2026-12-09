<script setup lang="ts">
import { LANDING_GESTURES } from '../../utils/landing-gestures'

// `::landing-row` is one section of the landing page: lines that read as a
// sentence, each with the gesture that shows it. The lines follow each other
// down the page, a screen each on a wide screen. The head of the section stays
// at the top of the screen while its lines pass.
defineProps<{
  /** The subject of the row, its heading. */
  title: string
  /** The number written in the margin, as a slide number. */
  number?: number
  lines: {
    /** The line, a part of the sentence of the row. */
    text: string
    /** The gesture that shows the line, a key of `LANDING_GESTURES`. */
    gesture: string
    /** What the gesture shows, read by a screen reader and kept off the screen. */
    description: string
  }[]
}>()

const id = useId()
const seen = ref<boolean[]>([])
const gestures = useTemplateRef<HTMLElement[]>('gestures')

// A gesture plays while it crosses the middle of the screen: one plays at a time.
let frame = 0
function follow() {
  frame ||= requestAnimationFrame(() => {
    frame = 0
    const height = window.innerHeight
    seen.value = (gestures.value ?? []).map((gesture) => {
      const { top, bottom } = gesture.getBoundingClientRect()
      return top < height * 0.55 && bottom > height * 0.45
    })
  })
}

onMounted(() => {
  follow()
  window.addEventListener('scroll', follow, { passive: true })
  window.addEventListener('resize', follow)
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', follow)
    window.removeEventListener('resize', follow)
    cancelAnimationFrame(frame)
  })
})
</script>

<template>
  <section
    class="row"
    :aria-labelledby="id"
  >
    <div class="row__head">
      <LandingHead
        :number="number"
        :title="title"
        :title-id="id"
        motion
      />
    </div>
    <ol class="row__lines">
      <li
        v-for="(line, index) in lines"
        :key="line.text"
        class="row__line"
      >
        <h3>{{ line.text }}</h3>
        <p class="row__description">
          {{ line.description }}
        </p>
        <div
          ref="gestures"
          class="row__gesture"
        >
          <component
            :is="LANDING_GESTURES[line.gesture]?.is"
            v-bind="LANDING_GESTURES[line.gesture]?.props"
            :active="Boolean(seen[index])"
          />
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.row {
  padding: 1.5rem 1rem 0;
  color: var(--landing-ink);
}

/* The head of the section stays under the header of the site while the lines
   of the section pass. On a narrow screen it is one row: the title and the
   button. */
.row__head {
  position: sticky;
  top: var(--ui-header-height);
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-inline: -1rem;
  padding: 0.5rem 1rem;
  background: var(--ui-bg);
}

.row__head :deep(.head__bar) {
  flex: 1;
  margin: 0;
}

.row__lines {
  margin-top: 1rem;
}

.row__line + .row__line {
  margin-top: 3rem;
}

.row__line h3 {
  font-size: 1.875rem;
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: -0.03em;
}

.row__description {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.row__gesture {
  margin-top: 1.25rem;
  font-size: 0.9375rem;
}

@media (min-width: 1024px) {
  .row {
    --u: var(--landing-u);
    --head: calc(var(--u) * 11);
    max-width: calc(var(--u) * 144);
    margin-inline: auto;
    padding: 0;
  }

  .row__head {
    display: block;
    height: var(--head);
    margin: 0;
    padding: 0;
  }

  .row__lines {
    margin: 0;
  }

  /* Each line is a screen under the head: the line, then its gesture. */
  .row__line {
    min-height: calc(100dvh - var(--ui-header-height) - var(--head));
    padding: calc(var(--u) * 2) 0 calc(var(--u) * 6) var(--landing-margin);
  }

  .row__line + .row__line {
    margin-top: 0;
  }

  .row__line h3 {
    font-size: calc(var(--u) * 3);
  }

  .row__gesture {
    width: calc(var(--u) * 121);
    margin-top: calc(var(--u) * 4);
    font-size: calc(var(--u) * 2.56);
  }
}
</style>
