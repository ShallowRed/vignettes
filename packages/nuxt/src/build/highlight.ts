/**
 * What a host that renders decks gives to MDC as `mdc.highlight`: the themes
 * and the languages its highlighter loads for the code blocks of a deck, and
 * the alias MDC loads the roles theme from. The parse of a deck names its
 * themes itself (`DECK_CODE_THEME`, `runtime/utils/settled-parse.ts`): Nuxt
 * Content, which reads `mdc.highlight.theme` for the pages it parses, ignores
 * `themes`.
 */
import type { ModuleOptions } from '@nuxtjs/mdc'
import { fileURLToPath } from 'node:url'
import { DECK_CODE_THEME, ROLES_THEME } from '@vignettes/core/render'

type Highlight = Exclude<ModuleOptions['highlight'], false | undefined>

export const DECK_HIGHLIGHT = {
  // The type of MDC lists the themes of Shiki; the alias below adds the roles theme.
  themes: Object.values(DECK_CODE_THEME) as NonNullable<Highlight['themes']>,
  langs: ['json', 'yaml', 'markdown', 'js', 'ts', 'bash', 'mermaid'],
  // The default engine of MDC; a host built on Docus sets `javascript`, which this value replaces.
  shikiEngine: 'oniguruma',
  // `parseSettled` gives MDC the highlighter, on the server and in the browser.
  noApiRoute: true,
} satisfies Highlight

/** MDC loads the themes it highlights with from `@shikijs/themes/<name>`. */
export const DECK_HIGHLIGHT_ALIAS = {
  [`@shikijs/themes/${ROLES_THEME.name}`]: fileURLToPath(new URL('../runtime/shiki-roles-theme.ts', import.meta.url)),
}
