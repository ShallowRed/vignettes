import { helpAddress } from '@vignettes/editor/docs-address'

/**
 * The home page of the site that holds the documentation at `/docs`, which
 * presents Vignettes; undefined for a help address of another form.
 */
export function presentationAddress(helpUrl: string, lang: string): string | undefined {
  return /^(.+)\/docs\/?$/.exec(helpAddress(helpUrl, lang))?.[1]
}
