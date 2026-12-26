import type { LocalizedText } from '@vignettes/core/deck'
import { inLanguage } from '@vignettes/core/deck'

const CODE = /(`[^`]*`)/
// A colon right before a word is Markdown syntax, such as `:layout`.
const SPACE_BEFORE_MARK = / (?=[»;?!]|:(?![:\w{]))/g

/**
 * A label, a description or a message that the core or an extension declares, as
 * the editor shows it. In French, a no-break space keeps the quotes and the
 * double punctuation on the line of their word, outside the code between backticks.
 */
export function interfaceText(text: string | LocalizedText | undefined, lang: string): string {
  const shown = inLanguage(text, lang)
  if (!lang.startsWith('fr'))
    return shown
  return shown.split(CODE)
    .map((part, index) => index % 2 ? part : part.replaceAll('« ', '«\u00A0').replace(SPACE_BEFORE_MARK, '\u00A0'))
    .join('')
}

/** A text as a search compares it: without case or accents, a no-break space read as a plain one. */
export function searchText(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}
