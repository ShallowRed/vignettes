import exampleEn from '../sandbox/example.en.md?raw'
import exampleFr from '../sandbox/exemple.fr.md?raw'

/** The text of a first visit, in the language of the page. */
export function sandboxExample(locale: string): string {
  return locale === 'fr' ? exampleFr : exampleEn
}

/** Whether a text is an example as the sandbox gives it, in either language. */
export function isSandboxExample(text: string): boolean {
  return text === exampleFr || text === exampleEn
}
