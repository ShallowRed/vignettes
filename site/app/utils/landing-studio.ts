// What the page shows of the studio, copied from it: these values are in
// modules of the studio layer the site does not read. `test/unit/site-landing.test.ts`
// compares each copy with its source, and the colors of the editor written in
// `landing.css` with theirs.

/** The caret colors of the first two people of a draft (`PEER_COLORS` of `layers/studio/src/utils/editor-peers.ts`). */
export const STUDIO_PEER_COLORS = ['#e6194b', '#3cb44b'] as const

/** The ink of a name written on each of these colors: white on the dark one, the ink of the page on the light one. */
export const STUDIO_PEER_INKS = ['#fff', '#0b1f4d'] as const

/** The labels of a published version in the history, in each language (`deck.history` of `layers/studio/i18n/locales/<code>/deck.json`). */
export const STUDIO_LABELS = {
  en: {
    versionOnline: 'Version {version} · live',
    detailVersion: 'Published on {when} by {author}',
    version: 'Version {version}',
  },
  fr: {
    versionOnline: 'Version {version} · en ligne',
    detailVersion: 'Publiée le {when} par {author}',
    version: 'Version {version}',
  },
} as const

/** `label` with each `{name}` replaced by its value. */
export function fillLabel(label: string, values: Record<string, string | number>): string {
  return label.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''))
}
