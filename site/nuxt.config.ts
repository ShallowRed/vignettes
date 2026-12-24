import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { SPEAKER_VIEW_SCRIPT_HASHES } from '@vignettes/core/render'
import { DECK_HIGHLIGHT, DECK_HIGHLIGHT_ALIAS } from '@vignettes/nuxt/build/highlight'
import { UI_FONT_FAMILIES } from '../layers/studio/src/utils/ui-themes'
import { COMPONENT_BLOCK, COMPONENT_REFERENCE_FR } from './component-reference'
import { contactEmail } from './contact'
import headingId from './heading-id'
import { defaultLocale, locales } from './locales'
import { redirects } from './redirects'
import { referenceFolder, references } from './references'

// The Umami service of the build, which `checks.yml` sets: a page of the sandbox
// reaches its origin, which its policy names.
const umamiHost = process.env.NUXT_PUBLIC_UMAMI_HOST ?? ''

/**
 * The policy of the pages of the sandbox, which show a deck anyone may have
 * written: the scripts of the site and its inline ones, whose hashes
 * `ssg.hashScripts` adds, and requests to the site and to Umami alone. The speaker
 * view inherits it, and Reveal writes its inline script there. The highlighter
 * and the search compile WebAssembly, and zod tries `new Function`, as in the
 * studio (`pagePolicy` of `layers/studio/server/utils/security-headers.ts`). The
 * images and the frames of a deck come from any site.
 */
const SANDBOX_POLICY = {
  'script-src': ['\'self\'', ...Object.values(SPEAKER_VIEW_SCRIPT_HASHES).map(hash => `'${hash}'` as const), '\'wasm-unsafe-eval\'' as const, '\'unsafe-eval\'' as const],
  'connect-src': ['\'self\'', 'blob:', ...(umamiHost ? [new URL(umamiHost).origin] : [])],
  'worker-src': ['\'self\'', 'blob:'],
  'base-uri': ['\'none\''],
  'object-src': ['\'none\''],
}

/** The address of the sandbox in each language, which `app/pages/sandbox` declares. */
const SANDBOX_PAGES = ['/fr/bac-a-sable', '/en/playground']
const SANDBOX_RULE = { security: { headers: { contentSecurityPolicy: SANDBOX_POLICY } } }

// The documentation site: a Docus application that installs the render module
// and its three extension modules, so the pages show live decks, in the
// languages of `locales.ts`, and the sandbox mounts the editor of the studio.
//
// `themes` links to the themes of the repository: the render module compiles
// the themes of `<rootDir>/themes` and has no option for another directory.
export default defineNuxtConfig({
  extends: ['docus', '../packages/editor'],

  // Nuxt would take the `srcDir` of the editor layer for the site too.
  srcDir: 'app/',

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
    // The pages of `app/pages` name their path in each language in their meta.
    customRoutes: 'meta',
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
        host: umamiHost,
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

  routeRules: {
    ...Object.fromEntries(Object.entries(redirects).map(([from, to]) => [from, { redirect: { to, statusCode: 301 as const } }])),
    ...Object.fromEntries(SANDBOX_PAGES.map(page => [`${page}/**`, SANDBOX_RULE])),
  },

  // The icons the editor and the extensions name in `.ts` files, which the scan of @nuxt/icon leaves out.
  icon: {
    clientBundle: {
      icons: ['lucide:app-window', 'lucide:arrow-down-to-line', 'lucide:arrow-right-left', 'lucide:arrow-up-to-line', 'lucide:book-open', 'lucide:chart-bar', 'lucide:clipboard-check', 'lucide:columns-2', 'lucide:copy', 'lucide:file-json', 'lucide:globe', 'lucide:highlighter', 'lucide:image', 'lucide:layout-grid', 'lucide:layout-panel-left', 'lucide:link', 'lucide:list-start', 'lucide:network', 'lucide:notebook-pen', 'lucide:presentation', 'lucide:quote', 'lucide:route', 'lucide:shapes', 'lucide:smile', 'lucide:triangle-alert', 'lucide:type', 'lucide:wallpaper', 'lucide:workflow'],
    },
  },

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
    // Nitro writes `.br` and `.gz` files next to the pages, scripts and stylesheets
    // of 1 KB or more: Caddy sends the one that the browser accepts (`precompressed`
    // of `file_server`).
    compressPublicAssets: true,
    prerender: {
      // The crawler follows the links of the pages; none leads to these.
      routes: [...Object.keys(redirects), ...SANDBOX_PAGES.map(page => `${page}/presenter`)],
    },
    // The pictograms of `Scheme` steps and the images of the example deck, served as the studio serves them.
    publicAssets: [
      { dir: fileURLToPath(new URL('../public/pictograms', import.meta.url)), baseURL: '/pictograms', maxAge: 0 },
      { dir: fileURLToPath(new URL('../public/images', import.meta.url)), baseURL: '/images', maxAge: 0 },
    ],
  },

  hooks: {
    // `%contact%` in a page stands for the address of the site, written as a link
    // before the parse: the Markdown that the site serves to agents gives it too.
    //
    // The README of a package of components gives the reference of each one in
    // English between `<!-- component: Name -->` and `<!-- /component -->`:
    // the French site publishes the French reference of `component-reference.ts` there.
    'content:file:beforeParse': ({ file, collection }) => {
      file.body = file.body.replaceAll('%contact%', `[${contactEmail}](mailto:${contactEmail})`)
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
