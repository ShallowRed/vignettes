import { DomTextTransformer, transformerTexte } from '@vignettes/typographie'
import { describe, expect, it } from 'vitest'

// Nodes with the members the transformer reads: Vitest runs without a DOM.
function element(tagName: string, children: any[], isContentEditable = false): any {
  const node: any = { nodeType: 1, tagName, isContentEditable, parentElement: null }
  node.childNodes = children
  for (const child of children)
    child.parentElement = node
  return node
}

const text = (textContent: string): any => ({ nodeType: 3, textContent, parentElement: null })

const transformer = new DomTextTransformer({ transform: transformerTexte })

const THIN_SPACE = '\u202F'

describe('the French typography of a text', () => {
  it.each([
    'https://exemple.fr/reunion?date=12',
    'https://storybook.exemple.fr/?path=/story/bouton--principal',
    'www.exemple.fr/reunion--annuelle',
    'exemple.fr/reunion?date=12',
    '18:30',
  ])('leaves %s as typed', (typed) => {
    expect(transformerTexte(typed)).toBe(typed)
  })

  it.each([
    ['Bilan: fin', `Bilan${THIN_SPACE}: fin`],
    ['Bilan : fin', `Bilan${THIN_SPACE}: fin`],
    ['(Vraiment?)', `(Vraiment${THIN_SPACE}?)`],
    ['Vraiment?!', `Vraiment${THIN_SPACE}?!`],
    ['Vraiment ?!', `Vraiment${THIN_SPACE}?!`],
    ['À 18:30: la réunion', `À 18:30${THIN_SPACE}: la réunion`],
    ['Le lieu est sur https://exemple.fr/reunion?date=12 : on y va?', `Le lieu est sur https://exemple.fr/reunion?date=12${THIN_SPACE}: on y va${THIN_SPACE}?`],
    ['<<https://exemple.fr>>', `«${THIN_SPACE}https://exemple.fr${THIN_SPACE}»`],
  ])('sets one thin space where %s takes it', (typed, set) => {
    expect(transformerTexte(typed)).toBe(set)
    // A page watches its text, so the rule also reads what it wrote.
    expect(transformerTexte(set)).toBe(set)
  })
})

describe('the French typography of a page', () => {
  it('sets the French spaces of a text', () => {
    const typed = text('Bilan: fin')
    transformer.processNode(element('p', [typed]))
    expect(typed.textContent).not.toBe('Bilan: fin')
  })

  it('leaves the text of an editable element as typed, on the first pass and in its mutations', () => {
    const typed = text('Bilan: fin')
    const field = element('span', [typed], true)
    transformer.processNode(element('p', [field]))
    expect(typed.textContent).toBe('Bilan: fin')

    const added = text('Oui?')
    field.childNodes.push(added)
    added.parentElement = { isContentEditable: true }
    transformer.processMutation({ type: 'childList', target: field, addedNodes: [added] as any })
    transformer.processMutation({ type: 'characterData', target: typed, addedNodes: [] as any })
    expect(added.textContent).toBe('Oui?')
    expect(typed.textContent).toBe('Bilan: fin')
  })

  it.each(['style', 'code', 'pre'])('leaves a text added or changed in a %s element as typed', (tagName) => {
    const [added, changed] = [text('a: b'), text('a: b')]
    const nested = element('span', [changed])
    const skipped = element(tagName, [added, nested])
    transformer.processMutation({ type: 'childList', target: skipped, addedNodes: [added] as any })
    transformer.processMutation({ type: 'characterData', target: changed, addedNodes: [] as any })
    expect([added.textContent, changed.textContent]).toEqual(['a: b', 'a: b'])
  })

  it('transforms a text changed outside an editable element', () => {
    const changed = text('Oui?')
    element('p', [changed])
    transformer.processMutation({ type: 'characterData', target: changed, addedNodes: [] as any })
    expect(changed.textContent).not.toBe('Oui?')
  })
})
