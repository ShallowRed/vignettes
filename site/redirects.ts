import { references } from './references'

// The addresses without a language prefix, each with the French page it redirects
// to. One is the short address of the sandbox. The others are those of the site
// before its prefixes: the pages under `/docs`, the same pages at the root of the
// site where they were first published, and the references at the root and in the
// Écrire and Thèmes sections. A studio whose help address
// is `/docs` adds to it the path of a page in both languages, which leads to
// the French page too. The site is static: the prerenderer writes each
// redirect as a page, so `nuxt.config.ts` lists them for it.

/** The French addresses of the documentation pages, each with its path in both languages. */
const frenchPaths: Record<string, string> = {
  '/demarrer/premiere-presentation': '/getting-started/first-presentation',
  '/demarrer/le-markdown': '/getting-started/markdown',
  '/ecrire/syntaxe': '/writing/syntax',
  '/ecrire/composants': '/writing/components',
  '/ecrire/story-storybook': '/writing/storybook-stories',
  '/ecrire/image-a-cote-du-texte': '/writing/image-beside-text',
  '/ecrire/presenter': '/writing/presenting',
  '/ecrire/ecrire-avec-un-agent': '/writing/writing-with-an-agent',
  '/studio/roles-et-partage': '/studio/roles-and-sharing',
  '/studio/versions-et-brouillon': '/studio/versions-and-draft',
  '/studio/organiser-le-catalogue': '/studio/organizing-the-catalog',
  '/studio/jetons-d-acces': '/studio/access-tokens',
  '/studio/problemes-frequents': '/studio/troubleshooting',
  '/themes/theme-dsfr': '/themes/dsfr-theme',
  '/themes/theme-de-votre-equipe': '/themes/your-team-theme',
  '/confidentialite': '/privacy',
}

export const redirects: Record<string, string> = Object.fromEntries([
  ['/docs', '/fr/docs'],
  ['/bac-a-sable', '/fr/bac-a-sable'],
  ...['/docs/studio/comments', '/docs/studio/spaces', '/docs/terms', '/docs/legal-notice', '/docs/report'].map(path => [path, `/fr${path}`]),
  ['/docs/reference/components', '/fr/docs/reference/components'],
  ...Object.entries(frenchPaths).flatMap(([from, to]) => [[`/docs${from}`, `/fr/docs${to}`], [from, `/fr/docs${to}`], [`/docs${to}`, `/fr/docs${to}`]]),
  ...references.flatMap(({ path, previous }) => [
    [path, `/fr${path}`],
    [path.replace(/^\/docs/, ''), `/fr${path}`],
    ...(previous ? [[previous, `/fr${path}`]] : []),
  ]),
])
