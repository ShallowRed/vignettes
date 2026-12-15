import { setIconFallbackTheme } from '@vignettes/core/theme'
import { drawIconsFromMemory, loadIconDrawings } from '@vignettes/editor/editor-symbols'

/**
 * The icons of a page of the sandbox, drawn from the files of the site: the
 * bundle of the interface and the whole Remix set. An icon outside them draws
 * nothing, as in the studio, and the page asks no other server for it. The icons
 * of a theme the site does not know are judged as those of `dsfr`.
 *
 * Both settings belong to the document: `sandbox-navigation.global.ts` loads
 * another one when a visitor leaves the sandbox. Call it in the setup of the
 * page; `load` settles before the page mounts a deck.
 */
export function useSandboxIcons() {
  if (import.meta.client) {
    setIconFallbackTheme('dsfr')
    drawIconsFromMemory()
  }
  return { load: () => loadIconDrawings().catch(() => {}) }
}
