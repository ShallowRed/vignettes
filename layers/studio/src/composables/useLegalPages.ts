import { helpAddress } from '@vignettes/editor/docs-address'

/**
 * The legal pages of the instance, under `NUXT_PUBLIC_LEGAL_URL`, in the
 * language of the interface; undefined on an instance that has none.
 */
export function useLegalPages() {
  const { locale } = useI18n()
  const { legalUrl } = useRuntimeConfig().public
  return computed(() => {
    if (!legalUrl)
      return undefined
    const base = helpAddress(legalUrl, locale.value)
    return { terms: `${base}/terms`, notice: `${base}/legal-notice`, report: `${base}/report` }
  })
}
