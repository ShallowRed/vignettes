import type { Ref } from 'vue'
import type { StudioPort } from './useStudioPort'

const PAUSE_MS = 300
const LONGEST_MS = 2_000

/**
 * Gives the text of the editor to the edit page, which saves it in solo and
 * compares it with the published one: at each pause, and every two seconds at
 * most while the person writes. The first change after a text sent is told at
 * once, so that the edit page knows that its text is late.
 */
export function useFrameText(text: Ref<string>, send: StudioPort['send'], replaced: number) {
  let replacement = replaced
  let sent = text.value
  let late = false
  let pause: ReturnType<typeof setTimeout> | undefined
  let longest: ReturnType<typeof setTimeout> | undefined

  function held() {
    clearTimeout(pause)
    clearTimeout(longest)
    late = false
    sent = text.value
    return { text: sent, replacement }
  }
  function flush() {
    if (late)
      send({ type: 'text', held: held() })
  }

  watch(text, () => {
    if (!late) {
      if (text.value === sent)
        return
      late = true
      send({ type: 'modified', replacement })
      longest = setTimeout(flush, LONGEST_MS)
    }
    clearTimeout(pause)
    pause = setTimeout(flush, PAUSE_MS)
  }, { flush: 'sync' })

  onMounted(() => window.addEventListener('blur', flush))
  onBeforeUnmount(() => {
    window.removeEventListener('blur', flush)
    clearTimeout(pause)
    clearTimeout(longest)
  })

  return {
    flush,
    /** Answers the edit page that asks for the text as it is now. */
    take: (id: number) => send({ type: 'taken', id, held: held() }),
    /** Puts the text of the edit page in the place of the one of the editor. */
    replace: (next: string, number: number) => {
      replacement = number
      held()
      sent = next
      text.value = next
    },
  }
}
