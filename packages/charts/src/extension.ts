import type { DeckExtension } from '@vignettes/core/deck'
import { CHART_COMPONENTS } from './components.ts'

/** The charts of a deck: the `::Chart` component, drawn with Observable Plot. */
export const CHARTS_EXTENSION: DeckExtension = {
  name: 'charts',
  components: CHART_COMPONENTS,
}
