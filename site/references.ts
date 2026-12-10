// The references kept beside the code and published in the Reference section
// of each language, in the order of the navigation. `file` is relative to the
// repository root, `path` is the address of the page after the language
// prefix, and `previous`, for a page older than the Reference section, is the
// address it had in the Écrire and Thèmes sections of the French site.
// The folder of the reference pages under the `docs` folder of each language,
// whose number places the section in the navigation.
export const referenceFolder = 'docs/5.reference'

export const references = [
  { file: 'packages/cli/README.md', path: '/docs/reference/cli', title: { en: 'Command line', fr: 'Ligne de commande' } },
  { file: 'packages/nuxt/README.md', path: '/docs/reference/nuxt', title: { en: 'Render module', fr: 'Module de rendu' }, previous: '/ecrire/reference/nuxt' },
  { file: 'packages/schemas/README.md', path: '/docs/reference/schemas', title: { en: 'Schema components', fr: 'Composants de schéma' }, previous: '/ecrire/reference/schemas' },
  { file: 'packages/storybook/README.md', path: '/docs/reference/storybook', title: { en: 'Storybook components', fr: 'Composants Storybook' }, previous: '/ecrire/reference/storybook' },
  { file: 'packages/charts/README.md', path: '/docs/reference/charts', title: { en: 'Charts', fr: 'Graphiques' } },
  { file: 'packages/core/README.md', path: '/docs/reference/core', title: { en: 'Format core', fr: 'Cœur du format' } },
  { file: 'docs/theme-system.md', path: '/docs/reference/theme-system', title: { en: 'Theme system', fr: 'Système de thèmes' }, previous: '/themes/reference/theme-system' },
  { file: 'packages/theme-kit/README.md', path: '/docs/reference/theme-kit', title: { en: 'Theme kit', fr: 'Kit de thèmes' }, previous: '/themes/reference/theme-kit' },
  { file: 'packages/theme-dsfr/README.md', path: '/docs/reference/theme-dsfr', title: { en: 'DSFR theme', fr: 'Thème DSFR' }, previous: '/themes/reference/theme-dsfr' },
]
