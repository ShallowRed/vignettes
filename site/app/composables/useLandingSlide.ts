/** The source of a live slide of the landing page: it follows `body` a few times a second, while the body is typed too. */
export function useLandingSlide(body: () => string) {
  const source = ref(landingDeck(body()))
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(body, () => {
    timer ??= setTimeout(() => {
      timer = undefined
      source.value = landingDeck(body())
    }, 200)
  })
  onBeforeUnmount(() => clearTimeout(timer))
  return source
}
