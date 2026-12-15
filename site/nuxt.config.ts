import { fileURLToPath } from 'node:url'
import { DECK_HIGHLIGHT, DECK_HIGHLIGHT_ALIAS } from '@vignettes/nuxt/build/highlight'
import { UI_FONT_FAMILIES } from '../layers/studio/src/utils/ui-themes'
import { COMPONENT_BLOCK, COMPONENT_REFERENCE_FR } from './component-reference'
import headingId from './heading-id'
import { defaultLocale, locales } from './locales'
import { redirects } from './redirects'
import { referenceFolder, references } from './references'

// The documentation site: a Docus application that installs the render module
// and its three extension modules, so the pages show live decks, in the
// languages of `locales.ts`.
//
// `themes` links to the themes of the repository: the render module compiles
// the themes of `<rootDir>/themes` and has no option for another directory.
export default defineNuxtConfig({
  extends: ['docus'],

  modules: ['@nuxt/fonts', '@nuxtjs/i18n', 'nuxt-security', '@vignettes/nuxt', '@vignettes/charts', '@vignettes/schemas', '@vignettes/storybook'],

  site: {
    name: 'Vignettes',
  },

  alias: DECK_HIGHLIGHT_ALIAS,

  // Docus publishes each language under its prefix. A visitor who opens `/`
  // reads the language of the browser, or the default one; the cookie keeps
  // the language chosen in the menu of the header for the next visit to `/`.
  // The messages of `i18n/locales` add the texts of the site to those of Docus.
  i18n: {
    defaultLocale,
    locales: locales.map(locale => ({ ...locale, file: `${locale.code}.json` })),
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'i18n_redirected',
      redirectOn: 'root',
      fallbackLocale: defaultLocale,
    },
  },

  fonts: {
    families: UI_FONT_FAMILIES,
  },

  runtimeConfig: {
    public: {
      // The menu of the interface themes on trial, opened in the build made
      // from staging by `NUXT_PUBLIC_UI_TRIALS`.
      uiTrials: false,
      // The Umami service of the site, off while empty: `checks.yml` sets it.
      umami: {
        host: '',
        websiteId: '',
      },
    },
  },

  // The site is generated as static files: the assistant and the MCP server of
  // Docus need a server or a key.
  docus: {
    assistant: {
      enabled: false,
    },
  },
  mcp: {
    enabled: false,
  },

  // A heading ends with `{#id}` to have the same id in each language.
  // Nuxt Content runs `instance` on the pages, and MDC imports `src` for
  // the Markdown it parses in the browser.
  content: {
    build: {
      markdown: {
        remarkPlugins: {
          'heading-id': { instance: headingId, src: fileURLToPath(new URL('./heading-id.ts', import.meta.url)), options: {} },
        },
      },
    },
  },

  // The decks are parsed in the browser, which highlights their code blocks
  // itself, as the studio does: a static site has no highlighting route to call.
  mdc: {
    highlight: DECK_HIGHLIGHT,
  },

  routeRules: Object.fromEntries(Object.entries(redirects).map(([from, to]) => [from, { redirect: { to, statusCode: 301 } }])),

  // Nuxt Security writes its headers and runs its middlewares on every page by
  // default. The documentation pages keep their own scripts and take none of
  // them: a page that needs a content security policy names it in `routeRules`,
  // and the generated page carries it in a meta element, with the hashes of its
  // inline scripts. Caddy serves the files of the site and reads no header that
  // Nitro would write.
  security: {
    headers: false,
    allowedMethodsRestricter: false,
    corsHandler: false,
    hidePoweredBy: false,
    nonce: false,
    rateLimiter: false,
    removeLoggers: false,
    requestSizeLimiter: false,
    sri: false,
    xssValidator: false,
    ssg: {
      meta: true,
      hashScripts: true,
      hashStyles: false,
      nitroHeaders: false,
      exportToPresets: false,
    },
  },

  nitro: {
    prerender: {
      routes: Object.keys(redirects),
    },
    // The pictograms of `Scheme` steps and the images of the example deck, served as the studio serves them.
    publicAssets: [
      { dir: fileURLToPath(new URL('../public/pictograms', import.meta.url)), baseURL: '/pictograms', maxAge: 0 },
      { dir: fileURLToPath(new URL('../public/images', import.meta.url)), baseURL: '/images', maxAge: 0 },
    ],
  },

  hooks: {
    // The README of a package of components gives the reference of each one in
    // English between `<!-- component: Name -->` and `<!-- /component -->`:
    // the French site publishes the French reference of `component-reference.ts` there.
    'content:file:beforeParse': ({ file, collection }) => {
      if (collection.name !== 'docs_fr')
        return
      file.body = file.body.replace(COMPONENT_BLOCK, (_, name: string) => {
        const french = COMPONENT_REFERENCE_FR[name]
        if (!french)
          throw new Error(`${file.id}: ${name} has no French reference; run \`node scripts/component-reference.ts\``)
        return french
      })
    },
    // A reference is published at its path, without the file name segment
    // its source adds, and sorted by its rank in `references.ts`. It has no
    // frontmatter: Nuxt Content takes its title and description from its first
    // heading and paragraph, which Docus shows above the body, so the hook
    // removes them from the body and gives the page its title in the language
    // of its collection.
    'content:file:afterParse': ({ content, collection }) => {
      const locale = locales.find(({ code }) => collection.name === `docs_${code}`)?.code
      const reference = locale && references.find(({ path }) => String(content.path).startsWith(`/${locale}${path}/`))
      if (!locale || !reference)
        return
      const { path } = reference
      const title = reference.title[locale]
      const rank = references.indexOf(reference) + 1
      content.path = `/${locale}${path}`
      content.stem = `${locale}/${referenceFolder}/${rank}.${path.split('/').pop()}`
      content.title = title
      content.seo = { ...content.seo as object, title }
      content.navigation = { title }
      const body = content.body as { value: [string, ...unknown[]][] }
      if (body.value[0]?.[0] === 'h1')
        body.value.shift()
      if (body.value[0]?.[0] === 'p')
        body.value.shift()
    },
  },

  compatibilityDate: '2025-07-22',
})
