/* eslint-disable no-template-curly-in-string -- `${…}` is the snippet placeholder syntax */
import type { ComponentExample } from '@vignettes/core/deck'
import { readFileSync } from 'node:fs'
import { CHART_COMPONENTS } from '@vignettes/charts/components'
import { BUILT_IN_COMPONENTS, componentAttributeIssues, DECK_ANNOTATIONS, exampleOpening, exampleSource, malformedAttributeMentions, registerDeckComponents, registerDeckExtension, resetDeckComponents, resetDeckExtensions, RevealConfigSchema, unclosedBlocks, yamlHeads } from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_COMPONENTS } from '@vignettes/storybook/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterEach, describe, expect, it } from 'vitest'
import { annotationEntries, componentEntries, directiveEntry, DOCS_SECTIONS, docsAddress, frontmatterKeyDescription, frontmatterKeys, groupedEntries, helpAddress, presentationAddress, SKETCH_FRAME, SLIDE_TEMPLATES } from '../../packages/editor/src/config/editor-reference'
import { slideTemplateFor } from '../../packages/editor/src/utils/editor-commands'
import { locales } from '../../site/locales.ts'
import { anchors, documentationFiles, pageSource } from './helpers/documentation.ts'

afterEach(() => resetDeckComponents())

describe('componentEntries', () => {
  it('offers each registered component that has an example, in the order of the registry', () => {
    registerDeckComponents(SCHEMA_COMPONENTS)
    registerDeckComponents(STORYBOOK_COMPONENTS)
    const labels = componentEntries('fr').map(entry => entry.syntax)
    expect(labels).toEqual([
      '::Quote',
      '::Iframe',
      '::Image',
      '::Mermaid',
      ':i',
      ':::Columns',
      '::Highlight',
      '::Notes',
      '::Fragments',
      ':::Scheme',
      ':::Diagram',
      ':::Sequence',
      ':::JsonTour',
      '::StoryFrame',
      ':::Screens',
    ])
  })

  it('offers a component the application registers, with its texts in the interface language', () => {
    registerDeckComponents([{ name: 'Cover', example: { content: [{ fr: '${Titre}', en: '${Title}' }] }, description: { fr: 'Couverture', en: 'Cover' } }])
    expect(componentEntries('en').at(-1)).toEqual({ name: 'Cover', syntax: '::Cover', label: 'Cover', description: 'Cover', icon: 'i-lucide-shapes', snippet: '::Cover\n${Title}\n::' })
  })

  it('falls back to French for a language a component lacks', () => {
    registerDeckComponents([{ name: 'Cover', example: { content: [{ fr: '${Titre}' }] }, description: { fr: 'Couverture' } }])
    expect(componentEntries('en').at(-1)).toEqual({ name: 'Cover', syntax: '::Cover', label: 'Cover', description: 'Couverture', icon: 'i-lucide-shapes', snippet: '::Cover\n${Titre}\n::' })
  })
})

describe('groupedEntries', () => {
  afterEach(() => resetDeckExtensions())

  it('lists the groups in their order, that of an extension at its place, the annotations under the slide and the components outside every group last', () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    registerDeckComponents([{ name: 'Cover', label: { fr: 'Couverture' }, group: 'undeclared', example: {} }, { name: 'Story', group: 'storybook', example: {} }, { name: 'Plain', label: { fr: 'Simple' }, example: {} }])
    const groups = groupedEntries(key => key.replace('reference.groups.', ''), 'fr').map(({ label, entries }) => [label, entries.map(entry => entry.label)])
    expect(groups).toEqual([
      ['text', ['Citation', 'Icône', 'Colonnes', 'Message clé', 'Points un par un']],
      ['media', ['Page web', 'Image']],
      ['diagram', ['Schéma Mermaid']],
      ['Storybook', ['Écran Storybook', 'Galerie d\'écrans', 'Story']],
      ['slide', ['Notes de l\'orateur', 'Image de fond', 'Surtitre', 'Sous-titre', 'Mise en page', 'Lien en bas']],
      ['other', ['Couverture', 'Simple']],
    ])
    expect(directiveEntry('::', 'Story', 'fr')?.icon).toBe('i-lucide-app-window')
  })
})

describe('directiveEntry', () => {
  it('finds a component by an alias in any case, and a component written inside another', () => {
    expect(directiveEntry(':::', 'columns', 'fr')).toMatchObject({ syntax: ':::columns', label: 'Colonnes', docs: '/reference/nuxt#columns' })
    expect(directiveEntry('::', 'Column', 'fr')).toMatchObject({ label: 'Colonne', docs: '/reference/nuxt#column' })
  })

  it('finds an annotation written with one colon only', () => {
    expect(directiveEntry(':', 'layout', 'en')).toMatchObject({ syntax: ':layout', label: 'Layout' })
    expect(directiveEntry('::', 'layout', 'en')).toBeUndefined()
  })

  it('finds nothing for an unknown name', () => {
    expect(directiveEntry('::', 'Quot', 'fr')).toBeUndefined()
  })
})

describe('docsAddress', () => {
  it('reads a path under the help address of the instance, with or without its trailing slash', () => {
    expect(docsAddress('/reference/nuxt#quote', 'https://docs.example.com', 'fr')).toBe('https://docs.example.com/reference/nuxt#quote')
    expect(docsAddress('/reference/nuxt#quote', 'https://example.com/docs/', 'en')).toBe('https://example.com/docs/reference/nuxt#quote')
    expect(docsAddress('/reference/nuxt#quote', 'https://example.com/docs', 'fr')).toBe('https://example.com/docs/reference/nuxt#quote')
  })

  it('writes the language of the interface in place of `{lang}` in the help address', () => {
    expect(docsAddress('/reference/nuxt#quote', 'https://vignettes.io/{lang}/docs', 'en')).toBe('https://vignettes.io/en/docs/reference/nuxt#quote')
    expect(docsAddress('/', 'https://vignettes.io/{lang}/docs', 'fr')).toBe('https://vignettes.io/fr/docs/')
    expect(helpAddress('https://vignettes.io/{lang}/docs', 'en')).toBe('https://vignettes.io/en/docs')
    expect(helpAddress('https://vignettes.io/docs', 'en')).toBe('https://vignettes.io/docs')
  })

  it('give the home page of the documentation site, and none for a help address of another form', () => {
    expect(presentationAddress('https://vignettes.io/{lang}/docs', 'en')).toBe('https://vignettes.io/en')
    expect(presentationAddress('https://vignettes.io/fr/docs/', 'en')).toBe('https://vignettes.io/fr')
    for (const address of ['', 'https://aide.example.org/vignettes'])
      expect(presentationAddress(address, 'fr'), address).toBeUndefined()
  })

  it('keeps a full address, and gives none for a path when the instance has no help address', () => {
    expect(docsAddress('https://tenant.example.com/cover', '', 'fr')).toBe('https://tenant.example.com/cover')
    expect(docsAddress('/reference/nuxt#quote', '', 'fr')).toBeUndefined()
    expect(docsAddress(undefined, 'https://docs.example.com', 'fr')).toBeUndefined()
  })
})

describe('documentation addresses', () => {
  it('point to a heading of a page in each language of the documentation site', async () => {
    const paths = [
      ...[...BUILT_IN_COMPONENTS, ...SCHEMA_COMPONENTS, ...STORYBOOK_COMPONENTS, ...CHART_COMPONENTS, ...DECK_ANNOTATIONS].flatMap(entry => entry.docs ?? []),
      ...Object.values(DOCS_SECTIONS),
    ]
    for (const { code } of locales) {
      for (const docs of paths) {
        const [path, anchor] = docs.split('#')
        const source = pageSource(path!, code)
        if (anchor)
          expect(await anchors(source), `${code}: ${docs}`).toContain(anchor)
      }
    }
  })

  it('of the links of the pages and of the published references point to a page and a heading', async () => {
    // A Markdown link, or the `to` of a card or a button of the pages, in one of the languages of the site.
    const link = /(?:\]\(|\bto[=:]\s*"?)\/(\w+)\/docs(\/[^)\s"#]*)?(?:#([^)\s"]+))?/g
    const sameFile = /\]\(#([^)\s]+)\)/g
    const links = documentationFiles().flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return [
        ...[...source.matchAll(link)].map(([link, locale = '', path = '', anchor]) => ({ file, link, source: pageSource(path, locale), anchor })),
        ...[...source.matchAll(sameFile)].map(([link, anchor]) => ({ file, link, source, anchor })),
      ]
    })
    expect(links.some(({ link }) => link.startsWith('](#'))).toBe(true)
    expect(links.some(({ link }) => !link.startsWith('](#'))).toBe(true)
    for (const { file, link, source, anchor } of links) {
      if (anchor)
        expect(await anchors(source), `${file}: ${link}`).toContain(anchor)
    }
  })
})

describe('annotationEntries', () => {
  it('offers each annotation of the contract under its tag', () => {
    expect(annotationEntries('en').map(entry => entry.syntax)).toEqual(DECK_ANNOTATIONS.map(annotation => `:${annotation.tag}`))
  })
})

describe('frontmatter keys', () => {
  it('offers under `reveal` only options that reach Reveal', () => {
    const offered = frontmatterKeys().find(entry => entry.key === 'reveal')!.children!.map(child => child.key)
    expect(offered.filter(key => !Object.hasOwn(RevealConfigSchema.shape, key))).toEqual([])
  })

  it('offers the key of a registered extension before backgrounds, with its description in the language of the editor', () => {
    expect(frontmatterKeys().map(entry => entry.key)).not.toContain('storybook')
    registerDeckExtension(STORYBOOK_EXTENSION)
    const keys = frontmatterKeys()
    const storybook = keys.find(entry => entry.key === 'storybook')!
    expect(keys[keys.indexOf(storybook) + 1]!.key).toBe('backgrounds')
    expect(frontmatterKeyDescription(storybook, key => key, 'fr')).toBe(STORYBOOK_EXTENSION.headerKey!.description.fr)
    expect(frontmatterKeyDescription(storybook, key => key, 'en')).toBe(STORYBOOK_EXTENSION.headerKey!.description.en)
    resetDeckExtensions()
  })
})

describe('slide templates', () => {
  it('draw their sketch inside the frame of the slide', () => {
    for (const template of SLIDE_TEMPLATES) {
      for (const shape of template.sketch)
        expect(shape.x >= 0 && shape.y >= 0 && shape.x + shape.width <= SKETCH_FRAME.width && shape.y + shape.height <= SKETCH_FRAME.height, template.labelKey).toBe(true)
    }
  })

  it('carry their snippet in French and in English', () => {
    for (const template of SLIDE_TEMPLATES)
      expect(Object.keys(template.snippet).sort(), template.labelKey).toEqual(['en', 'fr'])
  })
})

describe('authoring texts of the packages', () => {
  // The texts of an example given per language.
  function localizedTexts(example: ComponentExample): object[] {
    const values = [...Object.values(example.attributes ?? {}), ...(example.content ?? [])]
    return values.flatMap(value => typeof value !== 'object' ? [] : 'name' in value ? localizedTexts(value) : [value])
  }

  it('carries each name, example text and description in French and in English', () => {
    const entries = [...DECK_ANNOTATIONS, ...[...BUILT_IN_COMPONENTS, ...SCHEMA_COMPONENTS, ...STORYBOOK_COMPONENTS].filter(c => c.example)]
    for (const entry of entries) {
      for (const text of localizedTexts(entry.example!))
        expect(Object.keys(text).sort(), JSON.stringify(text)).toEqual(['en', 'fr'])
      expect(Object.keys(entry.description ?? {}).sort(), JSON.stringify(entry.description)).toEqual(['en', 'fr'])
      expect(Object.keys(entry.label ?? {}).sort(), JSON.stringify(entry.label ?? entry)).toEqual(['en', 'fr'])
    }
  })
})

describe('snippets', () => {
  it('write a block inside a block with one more colon, a true attribute alone and an inline example on its line', () => {
    const example = { attributes: { cols: '2' }, content: [{ name: 'Frame', attributes: { lightbox: true as const }, content: [{ fr: 'Texte', en: 'Text' }] }, 'Fin'] }
    expect(exampleSource('Screens', example, 'en')).toBe(':::Screens{cols="2"}\n::Frame{lightbox}\nText\n::\nFin\n:::')
    expect(exampleOpening('Screens', example)).toBe(':::Screens')
    expect(exampleSource('IconInline', { name: 'i', inline: true, attributes: { name: '${ri:home-line}' } }, 'fr')).toBe(':i{name="${ri:home-line}"}')
  })

  it('write the attributes of a block past three in a YAML head with quoted placeholders, and those of a line component in braces', () => {
    const attributes = { from: '${a}', to: '${b}', time: '${10 h 00}', label: { fr: '${Demande : envoi}', en: '${Request}' }, mode: 'fixed', open: true as const }
    expect(exampleSource('Message', { attributes }, 'fr')).toBe('::Message\n---\nfrom: "${a}"\nto: "${b}"\ntime: "${10 h 00}"\nlabel: "${Demande : envoi}"\nmode: fixed\nopen: true\n---\n::')
    expect(exampleSource('Message', { attributes, inline: true }, 'en')).toBe(':Message{from="${a}" to="${b}" time="${10 h 00}" label="${Request}" mode="fixed" open}')
  })

  it('keep valid YAML heads when a French colon or hash is typed into a placeholder', () => {
    registerDeckComponents(STORYBOOK_COMPONENTS)
    const storySnippet = componentEntries('fr').find(entry => entry.name === 'StoryFrame')!.snippet
    const filled = storySnippet
      .replace('${Libellé}', 'Bouton : état survol')
      .replace('${id-de-la-story}', '#bouton')
    const [head] = yamlHeads(filled)
    expect(head?.error).toBeUndefined()
    expect(head?.attributes.find(attr => attr.name === 'label')?.value).toBe('Bouton : état survol')
    expect(head?.attributes.find(attr => attr.name === 'story')?.value).toBe('#bouton')
  })

  it('write numbers as text: a numeric `${…}` is an empty tab stop', () => {
    registerDeckComponents(SCHEMA_COMPONENTS)
    registerDeckComponents(STORYBOOK_COMPONENTS)
    const snippets = [
      ...componentEntries('fr'),
      ...annotationEntries('fr'),
      ...SLIDE_TEMPLATES.map(template => ({ label: template.labelKey, snippet: template.snippet.fr! })),
      ...frontmatterKeys().filter(key => key.snippet).map(key => ({ label: key.key, snippet: typeof key.snippet === 'string' ? key.snippet : key.snippet.fr! })),
    ]
    expect(snippets.filter(entry => /\$\{\d+\}/.test(entry.snippet)).map(entry => entry.label)).toEqual([])
  })

  it('insert a text the editor reads without an issue, in both languages', () => {
    registerDeckComponents(SCHEMA_COMPONENTS)
    registerDeckComponents(STORYBOOK_COMPONENTS)
    for (const lang of ['fr', 'en']) {
      const snippets = [
        ...componentEntries(lang),
        ...annotationEntries(lang),
        ...SLIDE_TEMPLATES.map(template => ({ label: template.labelKey, snippet: template.snippet[lang as 'fr']! })),
      ]
      for (const { label, snippet } of snippets) {
        const text = snippet.replace(/\$\{(?:\d+:)?([^}]*)\}/g, '$1')
        expect([...malformedAttributeMentions(text), ...unclosedBlocks(text), ...componentAttributeIssues(text)], `${lang} ${label}`).toEqual([])
      }
    }
  })

  it('close each block a slide template opens', () => {
    for (const template of SLIDE_TEMPLATES)
      expect(unclosedBlocks(template.snippet.fr!), template.labelKey).toEqual([])
  })
})

describe('slideTemplateFor', () => {
  const template = '---\n\n## ${Titre}\n\nTexte.'

  it('drops the leading break when headings split the deck', () => {
    expect(slideTemplateFor(template, 'heading')).toBe('## ${Titre}\n\nTexte.')
  })

  it('writes a content slide with ### when breaks split the deck, and keeps a section', () => {
    expect(slideTemplateFor(template, 'separator')).toBe('---\n\n### ${Titre}\n\nTexte.')
    expect(slideTemplateFor(template, 'separator', true)).toBe(template)
  })
})
