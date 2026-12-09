// Whether the landing page may move: the visitor pauses it with its button,
// and the system setting for reduced motion stops it from the start. The first
// screen of the page reads that setting with `followReducedMotion`.
export function useLandingMotion() {
  const paused = useState('landing-paused', () => false)
  const reduced = useState('landing-reduced', () => false)
  return { paused, reduced }
}

/** Keeps `reduced` in step with the system setting while the component that calls it is mounted. */
export function followReducedMotion() {
  const { reduced } = useLandingMotion()
  onMounted(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const read = () => (reduced.value = query.matches)
    read()
    query.addEventListener('change', read)
    onBeforeUnmount(() => query.removeEventListener('change', read))
  })
}
