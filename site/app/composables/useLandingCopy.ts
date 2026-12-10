import type { Locale } from '../../locales'

/** The deck of the landing page in the language of the page, with the labels the page copies from the studio; it follows the language. */
export function useLandingCopy() {
  const { locale } = useI18n()
  return computed(() => ({ ...landingCopy(locale.value as Locale), labels: STUDIO_LABELS[locale.value as Locale], locale: locale.value as Locale }))
}
