import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineCollection, defineContentConfig } from '@nuxt/content'
import { locales } from './locales'
import { references } from './references'

// The `docs_<code>` collection of Docus for each language, published under
// `/<code>/docs` and extended with the references of `references.ts`, each
// published under its own path in that language.
export default defineContentConfig({
  collections: Object.fromEntries(locales.map(({ code }) => [`docs_${code}`, defineCollection({
    type: 'page',
    source: [
      {
        cwd: fileURLToPath(new URL(`./content/${code}/docs`, import.meta.url)),
        include: '**',
        prefix: `/${code}/docs`,
      },
      ...references.map(({ file, path }) => ({
        cwd: dirname(fileURLToPath(new URL(`../${file}`, import.meta.url))),
        include: basename(file),
        prefix: `/${code}${path}`,
      })),
    ],
  })])),
})
