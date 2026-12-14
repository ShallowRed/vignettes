/**
 * Writes each message key the page asks for and the locale lacks, as
 * `[i18n] missing <locale> <key>`, when the page carries
 * `globalThis.__vignettesMissingMessages`. The end-to-end tests set it before
 * the page loads, and fail on such a line for a key of the editor.
 */
export default defineNuxtPlugin({
  name: 'vignettes:missing-messages',
  dependsOn: ['i18n:plugin'],
  setup(nuxtApp) {
    if (!(globalThis as { __vignettesMissingMessages?: boolean }).__vignettesMissingMessages)
      return
    nuxtApp.$i18n.setMissingHandler((locale, key) => {
      console.error(`[i18n] missing ${locale} ${key}`)
    })
  },
})
