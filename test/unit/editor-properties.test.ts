import { EditorState } from '@codemirror/state'
import { registerDeckComponents, resetDeckComponents } from '@vignettes/core/deck'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { attributeChange, attributeGroups, attributeValue, componentAt, isEditable } from '../../packages/editor/src/utils/editor-properties'

// The state with the caret at `|` in `doc`.
function at(doc: string) {
  return EditorState.create({ doc: doc.replace('|', ''), selection: { anchor: doc.indexOf('|') } })
}

// The text after setting `name` of the component under the caret to `value`.
function set(doc: string, name: string, value: string) {
  const state = at(doc)
  const attribute = componentAt(state)!.directive.attributes!.find(candidate => candidate.name === name)!
  return state.update(attributeChange(state, attribute, value)).state.doc.toString()
}

describe('componentAt', () => {
  it('reads the component on the caret line, then the block around the caret', () => {
    expect(componentAt(at('::Fragments{dim}|\n- a\n::'))?.syntax).toBe('::Fragments')
    expect(componentAt(at(':::Columns{size="lg"}\nText|\n:::'))?.syntax).toBe(':::Columns')
    expect(componentAt(at('Plain text|'))).toBeUndefined()
    expect(componentAt(at(':layout{media="right"}|'))).toBeUndefined()
  })

  it('leaves a component written in fenced code', () => {
    expect(componentAt(at('```md\n::Fragments{dim}|\n::\n```'))).toBeUndefined()
  })

  it('reads the values a component gets, its defaults included', () => {
    const component = componentAt(at('::Fragments{dim effect="grow"}|\n::'))!
    const value = (name: string) => attributeValue(component, component.directive.attributes!.find(attribute => attribute.name === name)!)
    expect([value('dim'), value('effect'), value('collapse')]).toEqual(['true', 'grow', 'false'])
  })
})

describe('attributeChange', () => {
  it('writes a value, a flag and a false value against a true default', () => {
    expect(set('::Fragments|\n::', 'effect', 'grow')).toBe('::Fragments{effect="grow"}\n::')
    expect(set('::Fragments{effect="grow"}|\n::', 'dim', 'true')).toBe('::Fragments{effect="grow" dim}\n::')
    expect(set(':::Columns|\n:::', 'size', 'lg')).toBe(':::Columns{size="lg"}\n:::')
  })

  it('removes an attribute set back to its default, and the braces left empty', () => {
    expect(set('::Fragments{dim effect="grow"}|\n::', 'dim', 'false')).toBe('::Fragments{effect="grow"}\n::')
    expect(set('::Fragments{effect="grow"}|\n::', 'effect', 'fade-in')).toBe('::Fragments\n::')
  })

  it('writes a value holding quotes so that it reads back the same', () => {
    for (const value of ['Dire "oui"', 'L\'avis "net"']) {
      const component = componentAt(at(`${set(':quicklink|', 'text', value)}|`))!
      expect(attributeValue(component, component.directive.attributes!.find(attribute => attribute.name === 'text')!)).toBe(value)
    }
  })

  it('keeps the attributes the component does not declare', () => {
    expect(set(':quicklink{.big text="Voir"}|', 'href', '/demo')).toBe(':quicklink{.big text="Voir" href="/demo"}')
  })
})

describe('the YAML head of a block', () => {
  beforeAll(() => registerDeckComponents([{ name: 'Gauge', attributes: [{ name: 'height', number: true, description: { fr: 'Hauteur.', en: 'Height.' } }] }]))
  afterAll(() => resetDeckComponents())

  const quote = (...head: string[]) => ['::Quote', '---', ...head, '---', 'Text|', '::'].join('\n')

  it('reads the values the head writes, the caret inside the block', () => {
    const state = at(quote('author: Ada', 'role: "Autrice"'))
    const component = componentAt(state)!
    const author = component.directive.attributes!.find(attribute => attribute.name === 'author')!
    expect(attributeValue(component, author)).toBe('Ada')
  })

  it('rewrites a value in place, between quotes when YAML would read it otherwise', () => {
    expect(set(quote('author: Ada', 'role: "Autrice"'), 'author', 'Grace')).toBe(quote('author: Grace', 'role: "Autrice"').replace('|', ''))
    expect(set(quote('author: Ada'), 'author', 'Ada: la première')).toBe(quote('author: "Ada: la première"').replace('|', ''))
    expect(set(quote('author: Ada'), 'author', 'true')).toBe(quote('author: "true"').replace('|', ''))
  })

  it('removes the line of a value set back to empty, and adds a new attribute at the end of the head', () => {
    expect(set(quote('author: Ada', 'role: Autrice'), 'author', '')).toBe(quote('role: Autrice').replace('|', ''))
    expect(set(quote('author: Ada'), 'role', 'Autrice')).toBe(quote('author: Ada', 'role: Autrice').replace('|', ''))
  })

  it('adds to the head an attribute the braces do not write, and rewrites one they write in the braces', () => {
    const doc = ['::Quote{author="Ada"}', '---', 'role: Autrice', '---', 'Text|', '::'].join('\n')
    expect(set(doc, 'avatar', '/a.png')).toBe(doc.replace('role: Autrice', 'role: Autrice\navatar: /a.png').replace('|', ''))
    expect(set(doc, 'author', 'Grace')).toBe(doc.replace('Ada', 'Grace').replace('|', ''))
  })

  it('adds an attribute at the indent of the keys of the head', () => {
    expect(set(quote('  author: Ada'), 'role', 'Autrice')).toBe(quote('  author: Ada', '  role: Autrice').replace('|', ''))
  })

  it('writes a number as a number, in the head and between braces', () => {
    const gauge = (...head: string[]) => ['::Gauge', '---', ...head, '---', 'Text|', '::'].join('\n')
    expect(set(gauge('height: 220'), 'height', '240')).toBe(gauge('height: 240').replace('|', ''))
    expect(set(gauge('title: A'), 'height', '300')).toBe(gauge('title: A', 'height: 300').replace('|', ''))
    expect(set('::Gauge\nText|\n::', 'height', '300')).toBe('::Gauge{:height="300"}\nText\n::')
  })

  it('leaves a value written over several lines to the text', () => {
    const doc = quote('author: >-', '  Ada')
    const state = at(doc)
    const author = componentAt(state)!.directive.attributes!.find(attribute => attribute.name === 'author')!
    expect(isEditable(componentAt(state)!, author)).toBe(false)
    expect(set(doc, 'author', 'Grace')).toBe(doc.replace('|', ''))
  })
})

describe('a block past three attributes', () => {
  beforeAll(() => registerDeckComponents([{ name: 'Card', attributes: [
    { name: 'title', description: { fr: 'Titre.', en: 'Title.' } },
    { name: 'tone', description: { fr: 'Ton.', en: 'Tone.' } },
    { name: 'href', description: { fr: 'Adresse.', en: 'Address.' } },
    { name: 'icon', description: { fr: 'Icône.', en: 'Icon.' } },
    { name: 'height', number: true, description: { fr: 'Hauteur.', en: 'Height.' } },
    { name: 'wide', boolean: true, description: { fr: 'Large.', en: 'Wide.' } },
    { name: 'size', default: 'md', description: { fr: 'Taille.', en: 'Size.' } },
  ] }]))
  afterAll(() => resetDeckComponents())

  it('writes its attributes in a YAML head, at the indent of the block', () => {
    expect(set('::Card{title="A" tone="info" href="/a"}|\nText\n::', 'icon', 'ri:home'))
      .toBe('::Card\n---\ntitle: A\ntone: info\nhref: /a\nicon: ri:home\n---\nText\n::')
    expect(set('  ::Card{title="A" tone="info" href="/a"}|\n  ::', 'icon', 'ri:home'))
      .toBe('  ::Card\n  ---\n  title: A\n  tone: info\n  href: /a\n  icon: ri:home\n  ---\n  ::')
  })

  it('writes a flag as true and a number as a number', () => {
    expect(set('::Card{title="A" wide :height="3"}|\n::', 'tone', 'info'))
      .toBe('::Card\n---\ntitle: A\nwide: true\nheight: 3\ntone: info\n---\n::')
  })

  it('keeps an attribute written at its default', () => {
    expect(set('::Card{title="A" tone="info" size="md"}|\n::', 'href', '/a'))
      .toBe('::Card\n---\ntitle: A\ntone: info\nsize: md\nhref: /a\n---\n::')
  })

  it('keeps the braces of a block that already writes more than three attributes in them', () => {
    expect(set('::Card{title="A" tone="info" href="/a" icon="x"}|\n::', 'title', 'Z'))
      .toBe('::Card{title="Z" tone="info" href="/a" icon="x"}\n::')
  })

  it('keeps the braces of a block that already has a YAML head', () => {
    expect(set('::Card{title="A" tone="info" href="/a" icon="x"}|\n---\nheight: 3\n---\n::', 'title', 'Z'))
      .toBe('::Card{title="Z" tone="info" href="/a" icon="x"}\n---\nheight: 3\n---\n::')
  })

  it('keeps the braces of a line component, or of braces that write a class', () => {
    expect(set('::Card{.big title="A" tone="info"}|\n::', 'href', '/a')).toBe('::Card{.big title="A" tone="info" href="/a"}\n::')
    expect(set('Voir :Card{title="A" tone="info" href="/a"}|', 'icon', 'x')).toBe('Voir :Card{title="A" tone="info" href="/a" icon="x"}')
  })
})

describe('attributeGroups', () => {
  const description = { fr: 'Texte.', en: 'Text.' }
  beforeAll(() => registerDeckComponents([{ name: 'Plot', attributes: [
    { name: 'alt', required: true, description },
    { name: 'title', description },
    { name: 'height', number: true, description },
    { name: 'marks', object: true, description },
  ] }]))
  afterAll(() => resetDeckComponents())

  const names = (attributes: { name: string }[]) => attributes.map(attribute => attribute.name)

  it('shows the required and the written attributes, folds the others and names those only the text changes', () => {
    const groups = attributeGroups(componentAt(at('::Plot{height="200"}\nText|\n::'))!)
    expect(names(groups.editable)).toEqual(['alt', 'title', 'height'])
    expect(names(groups.shown)).toEqual(['alt', 'height'])
    expect(names(groups.inText)).toEqual(['marks'])
  })

  it('keeps showing a pinned attribute once the text no longer writes it', () => {
    const component = componentAt(at('::Plot\nText|\n::'))!
    expect(names(attributeGroups(component).shown)).toEqual(['alt'])
    expect(names(attributeGroups(component, new Set(['height'])).shown)).toEqual(['alt', 'height'])
  })
})
