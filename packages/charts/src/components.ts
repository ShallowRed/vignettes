/* eslint-disable no-template-curly-in-string -- `${…}` is the snippet placeholder syntax */
import type { DeckComponent } from '@vignettes/core/deck'
import { withAttributes } from '@vignettes/core/deck'
import { CHART_ATTRIBUTES } from './component-attributes.ts'

/** The chart component, as the deck dialect names it. */
export const CHART_COMPONENTS: readonly DeckComponent[] = withAttributes([
  {
    name: 'Chart',
    icon: 'i-lucide-chart-bar',
    label: { fr: 'Graphique', en: 'Chart' },
    group: 'diagram',
    aliases: ['chart'],
    example: {
      content: [
        {
          fr: '---\nalt: "${Poids des scripts par approche : HTMX 54 ko, îlots Vue 115 ko.}"\nmarks:\n  - { mark: barX, x: scripts, y: approche }\n---\n```csv\napproche,scripts\n${HTMX,54}\nÎlots Vue,115\n```',
          en: '---\nalt: "${Script weight by approach: HTMX 54 kB, Vue islands 115 kB.}"\nmarks:\n  - { mark: barX, x: scripts, y: approach }\n---\n```csv\napproach,scripts\n${HTMX,54}\nVue islands,115\n```',
        },
      ],
    },
    description: {
      fr: 'Graphique tracé avec Observable Plot à partir de données CSV, avec un tableau des données pour les lecteurs d\'écran',
      en: 'Chart drawn with Observable Plot from CSV data, with a data table for screen readers',
    },
    docs: '/reference/components#chart',
  },
], CHART_ATTRIBUTES)
