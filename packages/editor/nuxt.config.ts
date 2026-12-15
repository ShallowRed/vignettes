import { fileURLToPath } from 'node:url'

/**
 * The editor of a deck, a layer that the application of a host extends: the
 * studio mounts `DeckEditor` in its edit page, the documentation site in its
 * sandbox. `DeckEditor` reaches no route of its host: the host passes what it
 * reads from a server through its props, and receives its events through `track`
 * (docs/decisions/0035-the-editor-reaches-no-route-of-its-host.md).
 *
 * The host installs `@nuxtjs/i18n` and `@nuxt/ui`. The layer registers its
 * messages as a module does, and the host merges them with its own: Nuxt would
 * add an `i18n.locales` of the layer to the languages of the host.
 */
export default defineNuxtConfig({
  srcDir: 'src/',
  hooks: {
    'i18n:registerModule': register => register({
      langDir: fileURLToPath(new URL('./i18n/locales', import.meta.url)),
      locales: [
        { code: 'fr', files: ['fr/editor.json', 'fr/reference.json'] },
        { code: 'en', files: ['en/editor.json', 'en/reference.json'] },
      ],
    }),
  },
  css: [fileURLToPath(new URL('./src/assets/editor.css', import.meta.url))],
})
