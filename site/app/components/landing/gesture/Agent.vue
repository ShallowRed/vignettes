<script setup lang="ts">
// A request to a coding agent and what the two commands of the command line
// print, then, beside them, the slide the agent wrote.
const props = defineProps<{ active: boolean }>()

const copy = useLandingCopy()
const steps = computed(() => copy.value.commands)

const request = ref<string>(copy.value.request)
const commands = steps.value.map(step => ref<string>(step.command))
const printed = ref(steps.value.length)

useGesture(() => props.active, {
  async run({ wait, type }) {
    request.value = ''
    commands.forEach(command => (command.value = ''))
    printed.value = 0
    await wait(400)
    await type(request, copy.value.request, 32)
    await wait(500)
    for (const [index, step] of steps.value.entries()) {
      await type(commands[index]!, step.command, 18)
      await wait(450)
      printed.value = index + 1
      await wait(450)
    }
    await wait(2600)
  },
  still() {
    request.value = copy.value.request
    commands.forEach((command, index) => (command.value = steps.value[index]!.command))
    printed.value = steps.value.length
  },
})
</script>

<template>
  <div
    class="gesture-pair"
    aria-hidden="true"
  >
    <div>
      <p class="agent__request">
        {{ request }}
      </p>
      <div class="agent__terminal">
        <template
          v-for="(step, index) in steps"
          :key="step.command"
        >
          <p v-if="commands[index]!.value || printed >= index">
            <b>$ </b>{{ commands[index]!.value }}
          </p>
          <p
            v-if="printed > index"
            class="agent__output"
          >
            {{ step.output }}
          </p>
        </template>
      </div>
    </div>
    <div class="gesture-result">
      <img
        class="gesture-slide agent__slide"
        :class="{ 'agent__slide--shown': printed === steps.length }"
        :src="copy.slides.form.src"
        alt=""
        width="1920"
        height="1080"
      >
    </div>
  </div>
</template>

<style scoped>
.agent__request {
  min-height: 2.5em;
  font-size: 1.5em;
  font-weight: 500;
  line-height: 1.25;
  letter-spacing: -0.01em;
}

.agent__terminal {
  /* The five lines the two commands print, seven on a phone, so that the gesture keeps its height. */
  min-height: calc(1.75em * 5);
  margin-top: 1.1em;
  font-family: var(--font-mono);
  font-size: var(--gesture-text);
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.agent__terminal b {
  font-weight: 400;
  color: var(--landing-accent);
}

.agent__output {
  color: var(--landing-dim);
}

/* The slide shows in its place once the deck is published. */
.agent__slide {
  opacity: 0;
  transition: opacity 0.35s;
}

.agent__slide--shown {
  opacity: 1;
}

@media (max-width: 430px) {
  .agent__terminal {
    min-height: calc(1.75em * 7);
  }
}

/* Beside the slide, the request is set for the width of its column. */
@media (min-width: 1024px) {
  .agent__request {
    font-size: 0.95em;
  }
}

@media (prefers-reduced-motion: reduce) {
  .agent__slide {
    transition: none;
  }
}
</style>
