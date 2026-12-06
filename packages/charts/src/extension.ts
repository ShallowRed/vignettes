import type { DeckExtension } from '@vignettes/core/deck'
import { CHART_CHECK } from './chart-check.ts'
import { CHART_COMPONENTS } from './components.ts'

/** The charts of a deck: the `::Chart` component, drawn with Observable Plot, and the check of its description and data. */
export const CHARTS_EXTENSION: DeckExtension = {
  name: 'charts',
  components: CHART_COMPONENTS,
  blockChecks: [CHART_CHECK],
}
