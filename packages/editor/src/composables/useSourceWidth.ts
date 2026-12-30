import { onMounted, ref } from 'vue'

/** The shares of the width that the source pane takes, in percent; `initial` splits it with the preview. */
export const SOURCE_WIDTH = { min: 35, max: 75, initial: 50 }

/** A share of the source pane within its bounds: a storage or a message may hold any number. */
export function sourceWidth(share: number): number {
  return Number.isFinite(share) ? Math.min(Math.max(share, SOURCE_WIDTH.min), SOURCE_WIDTH.max) : SOURCE_WIDTH.initial
}

/**
 * The width of the source pane for a host that keeps it. `UDashboardPanel` reads
 * its default size as it mounts, then for a double-click on its edge, which goes
 * back to the half. It tells no change: `changed` receives the share after each
 * gesture on the edge, which shows above the `md` width alone.
 */
export function useSourceWidth(kept: number | undefined, changed: (share: number) => void) {
  const firstWidth = ref(sourceWidth(kept ?? SOURCE_WIDTH.initial))
  onMounted(() => {
    firstWidth.value = SOURCE_WIDTH.initial
  })

  /** Reads the share once the panel has heard the gesture and drawn it. */
  function report(panel: HTMLElement) {
    requestAnimationFrame(() => requestAnimationFrame(() => changed(sourceWidth(Number.parseFloat(panel.style.getPropertyValue('--width'))))))
  }

  /** The start of a gesture on the edge, heard before the panel, which keeps it to itself. */
  function onEdgePress({ type, target }: Event) {
    const edge = (target as Element).closest('[data-slot="handle"]')
    const panel = edge && document.getElementById(edge.getAttribute('aria-controls') ?? '')
    if (!panel)
      return
    if (type === 'dblclick') {
      report(panel)
      return
    }
    const end = new AbortController()
    for (const name of type === 'mousedown' ? ['mouseup'] : ['touchend', 'touchcancel']) {
      document.addEventListener(name, () => {
        end.abort()
        report(panel)
      }, { signal: end.signal })
    }
  }

  return { firstWidth, onEdgePress }
}
