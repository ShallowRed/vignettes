// The kinds of text in the source of a deck, as the editor of the studio colors
// them: the marks of Markdown recede, a heading is bold, a component, a key of
// YAML, a string and a literal each have their color.
export type SourceKind = 'text' | 'mark' | 'heading' | 'component' | 'key' | 'value' | 'literal'

export interface SourceToken {
  text: string
  kind: SourceKind
}

// The line that opens or closes fenced code, and the one that closes a block:
// a test compares them, on the decks of the page, with those of the core.
export const FENCE = /^\s*(?:`{3,}|~{3,})/
export const BLOCK_CLOSE = /^\s*:{2,}\s*$/
const COMPONENT = /^(\s*)(:+[a-z][\w-]*)((?:[^\w-].*)?)$/i
const HEADING = /^(#{1,6})(\s.*)?$/
const ITEM = /^(\s*)([-*+]|\d+[.)])(\s.*)?$/
const ATTRIBUTES = /("[^"]*"?)|([{}[\]=])|([^"{}[\]=]+)/g
const YAML = /("[^"]*"?|'[^']*'?)|([\w.-]+)(?=\s*:(?:\s|$))|(-?\d+(?:\.\d+)?|true|false|null)(?![\w.-])|([{}[\],]|:(?=\s|$)|^\s*-(?=\s))|(\s+)|([^\s{}[\],"']+)/g

function tokens(...parts: [text: string | undefined, kind: SourceKind][]): SourceToken[] {
  return parts.filter(([text]) => text).map(([text, kind]) => ({ text: text!, kind }))
}

function attributes(text: string): SourceToken[] {
  return [...text.matchAll(ATTRIBUTES)].map(([all, value, mark]) => ({ text: all, kind: value ? 'value' : mark ? 'mark' : 'text' }))
}

function yaml(line: string): SourceToken[] {
  return [...line.matchAll(YAML)].map(([all, value, key, literal, mark]) => ({ text: all, kind: value ? 'value' : key ? 'key' : literal ? 'literal' : mark ? 'mark' : 'text' }))
}

/** The lines of `source`, each cut into the tokens that color it; an unfinished line is colored as far as it is typed. */
export function highlightDeck(source: string): SourceToken[][] {
  let inYaml = false
  let inCode = false
  // A `---` opens a YAML block on the first line of the deck and under the line that opens a component.
  let opens = true
  return source.split('\n').map((line) => {
    const mayOpen = opens
    opens = false
    if (inCode) {
      inCode = !FENCE.test(line)
      return tokens([line, inCode ? 'text' : 'mark'])
    }
    if (line.trim() === '---') {
      inYaml = !inYaml && mayOpen
      return tokens([line, 'mark'])
    }
    if (inYaml)
      return yaml(line)
    if (FENCE.test(line)) {
      inCode = true
      return tokens([line, 'mark'])
    }
    if (BLOCK_CLOSE.test(line))
      return tokens([line, 'component'])
    const component = COMPONENT.exec(line)
    if (component) {
      opens = component[2]!.startsWith('::')
      return [...tokens([component[1], 'text'], [component[2], 'component']), ...attributes(component[3]!)]
    }
    const heading = HEADING.exec(line)
    if (heading)
      return tokens([heading[1], 'mark'], [heading[2], 'heading'])
    const item = ITEM.exec(line)
    if (item)
      return tokens([item[1], 'text'], [item[2], 'mark'], [item[3], 'text'])
    return tokens([line, 'text'])
  })
}
