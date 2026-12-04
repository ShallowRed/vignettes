import { EditorState } from '@codemirror/state'
import { registerDeckComponents, resetDeckComponents } from '@vignettes/core/deck'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { attributeChange, attributeValue, componentAt, isEditable } from '../../layers/studio/src/utils/editor-properties'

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
