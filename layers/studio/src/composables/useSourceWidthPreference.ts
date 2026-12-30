import { SOURCE_WIDTH, sourceWidth } from '@vignettes/editor/source-width'
import { PREFERENCE_COOKIE } from '../utils/preference-cookie'

/**
 * The share of the width that the source pane of the editor takes, in percent,
 * kept per browser. The cookie has the name and the form that the resizable
 * panel of Nuxt UI gives to its own.
 */
export function useSourceWidthPreference() {
  const stored = useCookie<{ size?: number, collapsed?: boolean } | null>('editor-panel-source', PREFERENCE_COOKIE)
  return computed({
    get: () => sourceWidth(Number(stored.value?.size ?? SOURCE_WIDTH.initial)),
    set: (size) => {
      stored.value = { size: sourceWidth(size), collapsed: false }
    },
  })
}
