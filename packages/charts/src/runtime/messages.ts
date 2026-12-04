import type { LocalizedText } from '@vignettes/core/deck'
import type { ChartDataError } from './data.ts'
import type { ChartSpecError } from './spec.ts'
import { inLanguage } from '@vignettes/core/deck'

/** What keeps a chart from being drawn: its description, its data, or the drawing itself. */
export type ChartError = ChartSpecError | ChartDataError | { code: 'draw' }

// Each message as a template whose `{name}` is a field of the error.
export const CHART_MESSAGES: Record<ChartError['code'] | 'alt' | 'unknown-key-in', LocalizedText> = {
  'alt': { fr: 'Le graphique n\'a pas de texte alternatif : écrivez « alt » dans sa tête YAML.', en: 'The chart has no text alternative: write “alt” in its YAML head.' },
  'missing': { fr: 'Il manque « {path} » à la description du graphique.', en: 'The description of the chart lacks “{path}”.' },
  'unknown-key': { fr: 'Le graphique ne lit pas la clé « {key} » : retirez-la ou corrigez son nom.', en: 'The chart reads no key “{key}”: remove it or fix its name.' },
  'unknown-key-in': { fr: 'Le graphique ne lit pas la clé « {key} » de « {path} » : retirez-la ou corrigez son nom.', en: 'The chart reads no key “{key}” in “{path}”: remove it or fix its name.' },
  'invalid': { fr: 'La valeur de « {path} » est à corriger : la référence de Chart donne les valeurs possibles.', en: 'The value of “{path}” needs a fix: the reference of Chart gives the values it takes.' },
  'unknown-field': { fr: 'Le graphique nomme le champ « {field} », absent des données.', en: 'The chart names the field “{field}”, which the data lacks.' },
  'panel-without-panels': { fr: 'Une marque emploie $panel, et la description n\'a pas de « panels ».', en: 'A mark uses $panel, and the description has no “panels”.' },
  'panel-sort': { fr: 'Avec plusieurs panneaux, retirez « sort » des marques : chaque panneau trierait ses lignes par son propre champ. Donnez l\'ordre par « domain » de l\'échelle des catégories.', en: 'With several panels, remove “sort” from the marks: each panel would sort its rows by its own field. Give the order with the “domain” of the scale of the categories.' },
  'no-data': { fr: 'Le graphique n\'a pas de données : ajoutez un bloc csv, avec une ligne d\'en-tête et une ligne de données au moins.', en: 'The chart has no data: add a csv block, with a header row and one data row at least.' },
  'empty-field': { fr: 'La ligne d\'en-tête des données a un nom vide.', en: 'The header row of the data has an empty name.' },
  'duplicate-field': { fr: 'La ligne d\'en-tête des données nomme deux fois « {field} ».', en: 'The header row of the data names “{field}” twice.' },
  'row-length': { fr: 'La ligne {line} des données a {found} cellules, et l\'en-tête en nomme {expected}.', en: 'Line {line} of the data has {found} cells, and the header names {expected}.' },
  'mixed-decimals': { fr: 'La colonne « {field} » emploie la virgule et le point comme séparateur décimal : choisissez l\'un des deux.', en: 'The column “{field}” uses both the comma and the point as decimal mark: pick one.' },
  'draw': { fr: 'Le graphique n\'a pas pu être tracé.', en: 'The chart could not be drawn.' },
}

/** The message of `error` in the language of the deck, its `{name}` replaced by the fields of the error. */
export function chartErrorMessage(error: ChartError, lang: string): string {
  const key = error.code === 'missing' && error.path === 'alt'
    ? 'alt'
    : error.code === 'unknown-key' && error.path ? 'unknown-key-in' : error.code
  const fields = error as unknown as Record<string, unknown>
  return inLanguage(CHART_MESSAGES[key], lang).replace(/\{(\w+)\}/g, (_, name: string) => String(fields[name] ?? ''))
}
