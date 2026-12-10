<script setup lang="ts">
// The theme of the deck changes: its name is typed again, and the new colors
// come panel by panel, cut as the Vignettes mark is.
const props = defineProps<{ active: boolean }>()

const THEMES = ['dsfr', 'equipe', 'minimal'] as const
const copy = useLandingCopy()
const { t } = useI18n()

const shown = ref(0)
const coming = ref<number | null>(null)
const typed = ref<string>(THEMES[0])
const chosen = ref(false)
const { reduced } = useLandingMotion()

/** The header of the deck, where the name of the theme is typed. */
const head = computed(() => `---\ntitle: ${copy.value.title}\ntheme: `)
const text = computed(() => `${head.value}${typed.value}\n---`)

function choose(index: number) {
  chosen.value = true
  typed.value = THEMES[index]!
  if (reduced.value || index === shown.value) {
    shown.value = index
    return
  }
  coming.value = index
}

function arrived() {
  if (coming.value != null)
    shown.value = coming.value
  coming.value = null
}

useGesture(() => props.active, {
  async run({ wait, type }) {
    await wait(2200)
    const next = (shown.value + 1) % THEMES.length
    while (typed.value) {
      typed.value = typed.value.slice(0, -1)
      await wait(28)
    }
    await type(typed, THEMES[next]!, 55)
    coming.value = next
    await wait(1000)
    arrived()
  },
  still() {
    arrived()
    typed.value = THEMES[shown.value]!
  },
}, chosen)
</script>

<template>
  <div class="gesture-pair">
    <LandingSource
      :text="text"
      :rows="4"
      :carets="[{ at: head.length + typed.length }]"
      aria-hidden="true"
    />
    <div class="theme__slides">
      <img
        class="gesture-slide"
        :src="`${copy.captures}/titre-${THEMES[shown]!}.webp`"
        :alt="t('site.landing.themeSlide', { theme: t(`site.landing.themes.${THEMES[shown]!}`) })"
        width="1920"
        height="1080"
      >
      <img
        v-if="coming != null"
        class="gesture-slide theme__coming"
        :src="`${copy.captures}/titre-${THEMES[coming]!}.webp`"
        alt=""
        width="1920"
        height="1080"
        @animationend="arrived"
      >
    </div>
    <div
      class="gesture-choices"
      role="group"
      :aria-label="t('site.landing.deckTheme')"
    >
      <button
        v-for="(theme, index) in THEMES"
        :key="theme"
        type="button"
        :aria-pressed="(coming ?? shown) === index"
        @click="choose(index)"
      >
        {{ theme }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.theme__slides {
  position: relative;
}

/* The new colors come panel by panel, with a stop at the edge of each panel of the mark. */
.theme__coming {
  --parts: calc(var(--landing-part-1) + var(--landing-part-2) + var(--landing-part-3));
  position: absolute;
  inset: 0;
  animation: theme-wipe 0.9s cubic-bezier(0.6, 0, 0.2, 1) forwards;
}

@keyframes theme-wipe {
  0% { clip-path: inset(0 100% 0 0); }
  30%, 38% { clip-path: inset(0 calc((var(--landing-part-2) + var(--landing-part-3)) / var(--parts) * 100%) 0 0); }
  62%, 70% { clip-path: inset(0 calc(var(--landing-part-3) / var(--parts) * 100%) 0 0); }
  100% { clip-path: inset(0); }
}
</style>
