<script setup lang="ts">
// A version is published: it takes the head of the history, with the labels
// of the studio, and the page the visitors open shows it.
const props = defineProps<{ active: boolean }>()

const copy = useLandingCopy()
const { t } = useI18n()

interface Version { number: number, when: string, author: string }
/** The history before the gesture publishes. */
function start(): Version[] {
  const [third, second, first] = copy.value.versions
  return [
    { number: 3, when: third, author: 'camille' },
    { number: 2, when: second, author: 'sacha' },
    { number: 1, when: first, author: 'camille' },
  ]
}
const versions = ref<Version[]>(start())
/** What the visitors see: each version brought a slide to the deck. */
const published = computed(() => [copy.value.slides.title, copy.value.slides.list, copy.value.slides.form])
const online = computed(() => published.value[versions.value[0]!.number % published.value.length]!)
const pressed = ref(false)
const taken = ref(false)

function publish() {
  const number = versions.value[0]!.number + 1
  // Version 3 is at 09:12 and each next one a minute later, written as the studio writes a date.
  const when = new Date(2026, 11, 8, 9, 9 + number).toLocaleString(copy.value.locale, { dateStyle: 'medium', timeStyle: 'short' })
  versions.value = [{ number, when, author: number % 2 ? 'sacha' : 'camille' }, ...versions.value].slice(0, 4)
}

function take() {
  taken.value = true
  publish()
}

useGesture(() => props.active, {
  async run({ wait }) {
    versions.value = start()
    for (let count = 0; count < 2; count++) {
      await wait(1500)
      pressed.value = true
      await wait(160)
      pressed.value = false
      publish()
    }
    await wait(2400)
  },
  still: () => (versions.value = start()),
}, taken)
</script>

<template>
  <div class="gesture-pair">
    <div>
      <button
        class="publish__button landing-focus"
        :class="{ 'publish__button--pressed': pressed }"
        type="button"
        @click="take"
      >
        {{ copy.publish }}
      </button>
      <TransitionGroup
        tag="ul"
        name="publish"
        class="publish__versions"
        :aria-label="t('site.landing.publishedVersions')"
      >
        <li
          v-for="(version, index) in versions"
          :key="version.number"
        >
          <strong>{{ fillLabel(index === 0 ? copy.labels.versionOnline : copy.labels.version, { version: version.number }) }}</strong>
          {{ fillLabel(copy.labels.detailVersion, { when: version.when, author: version.author }) }}
        </li>
      </TransitionGroup>
    </div>
    <figure class="publish__online">
      <Transition name="publish-slide">
        <img
          :key="online.src"
          class="gesture-slide"
          :src="online.src"
          :alt="t('site.landing.online', { version: versions[0]!.number, slide: online.alt })"
          width="1920"
          height="1080"
        >
      </Transition>
      <figcaption>vignettes.page/slides/{{ copy.file }}</figcaption>
    </figure>
  </div>
</template>

<style scoped>
.publish__button {
  min-height: var(--landing-target);
  padding: 0.55em 1.3em;
  background: var(--landing-accent);
  color: var(--ui-bg);
  font-size: max(1rem, 0.7em);
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.12s;
}

.publish__button--pressed {
  transform: scale(0.93);
}

.publish__versions {
  /* Four versions, so that the gesture keeps its height when one is added. */
  min-height: calc(var(--gesture-text) * 4.6 * 4 + 5px);
  margin-top: 1.2em;
  border-bottom: 1px solid var(--landing-hair);
}

.publish__versions li {
  overflow: hidden;
  height: 4.6em;
  border-top: 1px solid var(--landing-hair);
  font-size: var(--gesture-text);
  line-height: 1.4;
  color: var(--landing-dim);
}

.publish__versions strong {
  display: block;
  padding-top: 0.45em;
  font-size: 1.4em;
  line-height: 1.3;
  font-weight: 600;
}

.publish__versions li:first-child strong {
  color: var(--landing-ink);
}

.publish-enter-active,
.publish-leave-active {
  transition: height 0.4s cubic-bezier(0.3, 0, 0.2, 1), opacity 0.4s;
}

.publish__versions .publish-enter-from,
.publish__versions .publish-leave-to {
  height: 0;
  opacity: 0;
}

/* The slide of the new version comes over the one it replaces. */
.publish__online {
  position: relative;
}

.publish__online figcaption {
  margin-top: 0.8em;
  font-family: var(--font-mono);
  font-size: var(--gesture-text);
  color: var(--landing-dim);
}

.publish-slide-enter-active {
  position: absolute;
  inset: 0 0 auto;
  transition: opacity 0.4s;
}

.publish-slide-leave-active {
  transition: opacity 0s 0.4s;
}

.publish-slide-enter-from {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .publish-enter-active,
  .publish-leave-active,
  .publish-slide-enter-active,
  .publish__button {
    transition: none;
  }
}
</style>
