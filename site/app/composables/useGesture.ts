import type { MaybeRefOrGetter, Ref } from 'vue'

export interface GestureTools {
  /** Resolves after `ms`, and rejects once the gesture stopped. */
  wait: (ms: number) => Promise<void>
  /** Appends `text` to `target` one character at a time, about one every `speed` ms, at the pace of a person. */
  type: (target: Ref<string>, text: string, speed?: number) => Promise<void>
}

/** The pause after a typed character: uneven inside a word, longer after a word and at the end of a line. */
function pauseAfter(character: string, speed: number) {
  if (character === '\n')
    return speed * 7
  if (character === ' ')
    return speed * 1.8
  return speed * (0.5 + Math.random())
}

const STOPPED = Symbol('stopped')

/**
 * A gesture of the landing page: `run` plays in a loop while the gesture is
 * active and the page may move. `still` draws its last image, for a gesture
 * that is not on screen and for a visitor who asked for less motion. A paused
 * gesture keeps the image it stopped on, and one the visitor took over, named
 * by `taken`, keeps what the visitor made of it until the language of the page
 * changes: every gesture then draws its last image in the new language.
 */
export function useGesture(active: MaybeRefOrGetter<boolean>, script: { run: (tools: GestureTools) => Promise<void>, still: () => void }, taken?: MaybeRefOrGetter<boolean>) {
  const { paused, reduced } = useLandingMotion()
  let turn = 0

  function play() {
    const mine = ++turn
    const wait = (ms: number) => new Promise<void>((resolve, reject) => setTimeout(() => (mine === turn ? resolve() : reject(STOPPED)), ms))
    const type = async (target: Ref<string>, text: string, speed = 42) => {
      for (const character of text) {
        target.value += character
        await wait(pauseAfter(character, speed))
      }
    }
    void (async () => {
      try {
        for (;;)
          await script.run({ wait, type })
      }
      catch (error) {
        if (error !== STOPPED)
          throw error
      }
    })()
  }

  const state = computed(() => toValue(taken) ? 'taken' : reduced.value || !toValue(active) ? 'still' : paused.value ? 'paused' : 'playing')
  function follow(now: typeof state.value) {
    turn++
    if (now === 'playing')
      play()
    else if (now === 'still')
      script.still()
  }
  // A change of language draws the last image again in the new language, then the gesture goes on.
  const { locale } = useI18n()
  onMounted(() => {
    watch(state, follow, { immediate: true })
    watch(locale, () => {
      script.still()
      follow(state.value)
    }, { flush: 'post' })
  })
  onBeforeUnmount(() => turn++)
}
