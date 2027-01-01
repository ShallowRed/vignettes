import type { Locale } from './locales'
import { z } from 'zod'

const operatorSchema = z.object({ fr: z.string().trim().min(1), en: z.string().trim().min(1) } satisfies Record<Locale, z.ZodType>)

const EXAMPLE: Record<Locale, string> = {
  fr: 'Entreprise Exemple, 1 rue de l\'Exemple, 75000 Paris.',
  en: 'Example Company, 1 rue de l\'Exemple, 75000 Paris, France.',
}

/**
 * The name and the contact details of the company that operates vignettes.io, in
 * Markdown, which the legal notice gives. This public repository holds none of
 * them: the build of `main` gives them in `SITE_OPERATOR`, a JSON object with a
 * text for each language. Without it, or with `example`, the page shows an
 * example; any other value stops the build.
 */
export function readOperator(value: string | undefined): Record<Locale, string> {
  if (value === undefined || value === 'example')
    return EXAMPLE
  const operator = z.string().transform((text, context) => {
    try {
      return JSON.parse(text)
    }
    catch {
      context.addIssue({ code: 'custom', message: 'not JSON' })
      return z.NEVER
    }
  }).pipe(operatorSchema).safeParse(value)
  if (!operator.success)
    throw new Error('SITE_OPERATOR gives the operator of the site in each language: {"fr": "…", "en": "…"}.')
  return operator.data
}
