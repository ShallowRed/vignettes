// Written by `node scripts/component-reference.ts` from the props of the components.
import type { ComponentAttribute } from '@vignettes/core/deck'

export const CHART_ATTRIBUTES: Readonly<Record<string, readonly ComponentAttribute[]>> = {
  Chart: [
    { name: 'alt', required: true, description: { fr: 'Texte alternatif du graphique : ce qu\'il montre, avec ses valeurs, lu par un lecteur d\'écran.', en: 'The text alternative of the chart: what it shows, with its values, read by a screen reader.' } },
    { name: 'title', description: { fr: 'Titre au-dessus du graphique.', en: 'Title above the chart.' } },
    { name: 'subtitle', description: { fr: 'Ligne sous le titre, comme l\'unité.', en: 'Line under the title, such as the unit.' } },
    { name: 'caption', description: { fr: 'Texte sous le graphique, comme la source des données.', en: 'Text under the chart, such as the source of the data.' } },
    { name: 'marks', object: true, required: true, description: { fr: 'Les marques, chacune `{ mark, …options }` : `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY` ou `cell`, avec des canaux qui nomment des champs des données.', en: 'The marks, each `{ mark, …options }`: `barX`, `barY`, `dot`, `line`, `lineX`, `lineY`, `areaY`, `text`, `ruleX`, `ruleY`, `tickX`, `tickY` or `cell`, with channels that name fields of the data.' } },
    { name: 'panels', object: true, description: { fr: 'Un panneau par entrée `{ field, title?, subtitle? }`, côte à côte, chacun sur son échelle ; `$panel` dans une marque nomme le champ du panneau.', en: 'One panel per entry `{ field, title?, subtitle? }`, side by side, each on its own scale; `$panel` in a mark names the field of the panel.' } },
    { name: 'x', object: true, description: { fr: 'Options de l\'échelle horizontale : `label`, `domain`, `grid`, `axis`, `reverse`, `nice`, `zero`, `type`.', en: 'Options of the horizontal scale: `label`, `domain`, `grid`, `axis`, `reverse`, `nice`, `zero`, `type`.' } },
    { name: 'y', object: true, description: { fr: 'Options de l\'échelle verticale, comme pour `x`.', en: 'Options of the vertical scale, as for `x`.' } },
    { name: 'fx', object: true, description: { fr: 'Options de l\'échelle des facettes horizontales, comme pour `x`.', en: 'Options of the scale of the horizontal facets, as for `x`.' } },
    { name: 'fy', object: true, description: { fr: 'Options de l\'échelle des facettes verticales, comme pour `x`.', en: 'Options of the scale of the vertical facets, as for `x`.' } },
    { name: 'color', object: true, description: { fr: 'Options de l\'échelle de couleur : `domain`, `range`, `scheme`, `legend`, `type` ; sans elles, les catégories prennent les teintes du thème.', en: 'Options of the color scale: `domain`, `range`, `scheme`, `legend`, `type`; without them, the categories take the tints of the theme.' } },
    { name: 'height', number: true, description: { fr: 'Hauteur de chaque panneau, en pixels de diapositive, avec le blanc entre son dessin, ses titres et `caption`. Elle augmente quand les textes en laissent moins de la moitié aux marques, et la légende des couleurs s\'y ajoute.', en: 'Height of each panel, in pixels of the slide, with the blank between its drawing, its titles and `caption`. It grows when the texts leave the marks less than half of it, and the legend of the colors adds its own height.' } },
    { name: 'marginLeft', number: true, description: { fr: 'Place minimale à gauche du premier panneau, qui en prend davantage quand ses textes le demandent.', en: 'Least room left of the first panel, which takes more when its texts need it.' } },
    { name: 'marginRight', number: true, description: { fr: 'Place minimale à droite de chaque panneau, comme pour `marginLeft`.', en: 'Least room right of each panel, as for `marginLeft`.' } },
    { name: 'marginTop', number: true, description: { fr: 'Place minimale au-dessus de chaque panneau, comme pour `marginLeft`.', en: 'Least room above each panel, as for `marginLeft`.' } },
    { name: 'marginBottom', number: true, description: { fr: 'Place minimale sous chaque panneau, comme pour `marginLeft`.', en: 'Least room under each panel, as for `marginLeft`.' } },
    { name: 'inset', number: true, description: { fr: 'Place entre le cadre d\'un panneau et ses marques.', en: 'Room between the frame of a panel and its marks.' } },
  ],
}
