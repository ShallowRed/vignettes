import { docsAddress } from '@vignettes/editor/editor-reference'

/**
 * The address of a documentation section under the help address of the
 * instance, in the language of the interface (see `docsAddress`).
 */
export function useDocsAddress() {
  const { helpUrl } = useRuntimeConfig().public
  const { locale } = useI18n()
  return (docs?: string) => docsAddress(docs, helpUrl, locale.value)
}
