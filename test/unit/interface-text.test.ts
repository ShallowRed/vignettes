import { registerDeckExtension, resetDeckComponents, resetDeckExtensions } from '@vignettes/core/deck'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { componentAttributeEntries, frontmatterKeyDescription, frontmatterKeys, groupedEntries } from '../../packages/editor/src/config/editor-reference'
import { referenceAt } from '../../packages/editor/src/utils/editor-hover'
import { editorIssues } from '../../packages/editor/src/utils/editor-issues'
import { interfaceText, searchText } from '../../packages/editor/src/utils/interface-text.ts'

describe('interfaceText', () => {
  it('keeps the French quotes and the double punctuation on the line of their word', () => {
    expect(interfaceText({ fr: 'Il manque « alt » : écrivez-le ; sinon ?', en: '' }, 'fr')).toBe('Il manque «\u00A0alt\u00A0»\u00A0: écrivez-le\u00A0; sinon\u00A0?')
  })

  it('leaves the code between backticks and the directives as written', () => {
    expect(interfaceText('Écrivez `« a » : b` dans :layout ou ::Chart, sous `x` : fin', 'fr')).toBe('Écrivez `« a » : b` dans :layout ou ::Chart, sous `x`\u00A0: fin')
  })

  it('leaves the texts of another language as written', () => {
    expect(interfaceText({ fr: 'a : b', en: 'a : b' }, 'en')).toBe('a : b')
  })
})

describe('searchText', () => {
  it('finds a text whose no-break space is typed as a plain one', () => {
    expect(searchText('Légende\u00A0: « à droite »')).toContain(searchText('legende : '))
  })
})

describe('the texts an extension declares', () => {
  afterEach(() => {
    resetDeckComponents()
    resetDeckExtensions()
  })

  it('reach the menus, the tooltips and the problems of the editor with their French spaces', () => {
    const declared = { fr: 'Un « mot » : ici' }
    registerDeckExtension({
      name: 'demo',
      components: [{ name: 'Demo', group: 'demo', label: declared, description: declared, example: {}, attributes: [{ name: 'size', description: declared }] }],
      componentGroup: { name: 'demo', label: declared, icon: 'i-lucide-box', after: 'diagram' },
      headerKey: { schema: z.string(), description: declared },
    })
    const t = (key: string) => key
    const group = groupedEntries(t, 'fr').find(({ group }) => group === 'demo')
    const header = frontmatterKeys().find(({ key }) => key === 'demo')
    const [issue] = editorIssues('a', {
      overflow: null,
      brokenImages: [],
      frontmatter: [],
      unknown: [],
      rendering: [],
      deck: [{ check: 'extension', severity: 'warning', code: 'demo-word', message: declared, line: 1, column: 0, length: 1 }],
    }, t as Parameters<typeof editorIssues>[2], 'fr', () => undefined)
    expect([
      group?.label,
      group?.entries[0]?.label,
      group?.entries[0]?.description,
      componentAttributeEntries('Demo', 'fr')?.[0]?.description,
      header && frontmatterKeyDescription(header, t, 'fr'),
      referenceAt('::Demo{size="1"}\n::', 1, 8, { lang: 'fr', docsUrl: () => undefined })?.card.description,
      issue?.message,
    ]).toEqual(Array.from({ length: 7 }).fill('Un «\u00A0mot\u00A0»\u00A0: ici'))
  })

  it('reach the problems of the forms a deck should no longer use', () => {
    const [issue] = editorIssues('center: true', {
      overflow: null,
      brokenImages: [],
      frontmatter: [],
      unknown: [],
      rendering: [],
      deck: [{ check: 'legacy', severity: 'info', form: 'center', line: 1, column: 0, length: 6, changes: [] }],
    }, ((key: string, params?: { description?: string }) => params?.description ?? key) as Parameters<typeof editorIssues>[2], 'fr', () => undefined)
    expect(issue?.message).toMatch(/^Sans effet\u00A0: /)
  })
})
