import type { DeckExtension, MediaScheme } from '@vignettes/core/deck'

export const DEMO_TEXT = { fr: 'Démo', en: 'Demo' }

/** The media scheme `demo` of the test extensions, resolved by `resolve`. */
export function demoScheme(resolve: MediaScheme['resolve']): MediaScheme {
  return { name: 'demo', label: DEMO_TEXT, placeholder: DEMO_TEXT, icon: 'i-lucide-box', resolve }
}

/**
 * An extension whose check reads `<demo>/index.json`, the list of the ids
 * the key `demo` of the frontmatter knows, and reports an unknown id.
 */
export const DEMO_CHECK_EXTENSION: DeckExtension = {
  name: 'demo',
  mediaSchemes: [demoScheme(id => `https://demo.example/${id}`)],
  checks: [{
    scheme: 'demo',
    codes: { 'demo-unknown': 'warning', 'demo-unchecked': 'info' },
    addresses: (_, meta) => [`${String(meta.demo)}/index.json`],
    problems: (references, reads, meta) => references.flatMap(({ id, line, column, length }) => {
      const read = reads.get(`${String(meta.demo)}/index.json`)
      if (read?.state !== 'read')
        return [{ code: 'demo-unchecked', message: { fr: 'Index non lu', en: 'Index not read' }, line, column, length }]
      return (read.body as string[]).includes(id) ? [] : [{ code: 'demo-unknown', message: { fr: `${id} inconnu`, en: `${id} unknown` }, line, column, length }]
    }),
  }],
}
