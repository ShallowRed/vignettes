/** The source of a live slide of the landing page: it follows `body` a few times a second, while the body is typed too, and the language of the page. */
export function useLandingSlide(body: () => string) {
  const copy = useLandingCopy()
  const source = ref(copy.value.deck(body()))
  let timer: ReturnType<typeof setTimeout> | undefined
  watch([body, copy], () => {
    timer ??= setTimeout(() => {
      timer = undefined
      source.value = copy.value.deck(body())
    }, 200)
  })
  onBeforeUnmount(() => clearTimeout(timer))
  return source
}
