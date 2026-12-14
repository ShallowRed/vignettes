import { fileURLToPath } from 'node:url'

/**
 * The editor of a deck, a layer that the application of a host extends: the
 * studio mounts `DeckEditor` in its edit page. `DeckEditor` reaches no route of
 * its host: the host passes what it reads from a server through its props, and
 * receives its events through `track` (docs/decisions/0035-the-editor-reaches-no-route-of-its-host.md).
 *
 * The host installs `@nuxtjs/i18n` and `@nuxt/ui`; the layer adds its messages
 * to the locales of the host, which merges them with its own.
 */
export default defineNuxtConfig({
  srcDir: 'src/',
  i18n: {
    locales: [
      { code: 'fr', files: ['fr/editor.json', 'fr/reference.json'] },
      { code: 'en', files: ['en/editor.json', 'en/reference.json'] },
    ],
  },
  css: [fileURLToPath(new URL('./src/assets/editor.css', import.meta.url))],
})
