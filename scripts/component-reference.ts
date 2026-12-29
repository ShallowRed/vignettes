#!/usr/bin/env node
/**
 * Writes the page of the documentation site that gives the reference of each
 * deck component, in each language: its other names, the example the editor
 * inserts, its attributes and its content. The names, the group and the example
 * come from the deck contract, the attributes and the content from the
 * `defineProps`, `withDefaults` and `defineSlots` of its Vue file and their
 * JSDoc, with the French description after `@fr` and the kind of symbol a prop
 * names after `@symbol`. It writes the attributes as data too, in the
 * `component-attributes.ts` of the package, which the editor reads.
 * `test/unit/component-reference.test.ts` fails when a page or a data file
 * drifts from its components.
 */
import type { ComponentAttribute, DeckComponent, SymbolKind } from '@vignettes/core/deck'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { CHART_COMPONENTS } from '@vignettes/charts/components'
import { BUILT_IN_COMPONENTS, exampleSource, SYMBOL_KINDS } from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_COMPONENTS } from '@vignettes/storybook/components'
import { compileScript, parse } from 'vue/compiler-sfc'

const PACKAGES = [
  { dir: 'packages/nuxt/src/runtime/components/mdc', components: BUILT_IN_COMPONENTS, data: { file: 'packages/core/src/deck/component-attributes.ts', name: 'BUILT_IN_ATTRIBUTES', types: './components.ts' } },
  { dir: 'packages/schemas/src/runtime/components', components: SCHEMA_COMPONENTS, data: { file: 'packages/schemas/src/component-attributes.ts', name: 'SCHEMA_ATTRIBUTES', types: '@vignettes/core/deck' } },
  { dir: 'packages/charts/src/runtime/components', components: CHART_COMPONENTS, data: { file: 'packages/charts/src/component-attributes.ts', name: 'CHART_ATTRIBUTES', types: '@vignettes/core/deck' } },
  { dir: 'packages/storybook/src/runtime/components', components: STORYBOOK_COMPONENTS, data: { file: 'packages/storybook/src/component-attributes.ts', name: 'STORYBOOK_ATTRIBUTES', types: '@vignettes/core/deck' } },
]

interface Entry {
  name: string
  type: string
  optional: boolean
  description: string
  /** The description after `@fr` in the JSDoc. */
  fr?: string
  /** What the value of a prop names, after `@symbol` in the JSDoc. */
  symbol?: SymbolKind
}

interface ComponentApi {
  props: (Entry & { default?: string })[]
  slots: Entry[]
}

type Node = { type: string, start: number, end: number, leadingComments?: { type: string, value: string }[] } & Record<string, any>

function walk(node: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(node))
    return node.forEach(child => walk(child, visit))
  if (!node || typeof node !== 'object' || !('type' in node))
    return
  visit(node as Node)
  for (const [key, value] of Object.entries(node)) {
    if (!['leadingComments', 'trailingComments', 'innerComments', 'loc'].includes(key))
      walk(value, visit)
  }
}

const SYMBOL_TAG = /\s*@symbol\s+(\S+)/

function jsdoc(node: Node): { description: string, fr?: string, symbol?: SymbolKind } {
  const comment = node.leadingComments?.findLast(c => c.type === 'CommentBlock' && c.value.startsWith('*'))
  const text = (comment?.value ?? '')
    .split('\n')
    .map(line => line.replace(/^\s*\*+\s?/, '').trim())
    .filter(Boolean)
    .join(' ')
  const symbol = SYMBOL_TAG.exec(text)?.[1] as SymbolKind | undefined
  if (symbol && !SYMBOL_KINDS.includes(symbol))
    throw new Error(`@symbol takes ${SYMBOL_KINDS.join(' or ')}, not ${symbol}: ${text}`)
  const [description, fr] = text.replace(SYMBOL_TAG, '').split(/\s*@fr\s+/)
  return { description: description ?? '', fr, ...(symbol ? { symbol } : {}) }
}

function callee(node: Node, name: string): boolean {
  return node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === name
}

/**
 * Reads the props, their defaults and the slots a component declares in its
 * `<script setup>`. The script reads a type literal, or an interface or a type
 * alias of the same file without `extends`, and throws on any other declaration.
 */
export function readComponent(file: string): ComponentApi {
  const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file })
  if (!descriptor.scriptSetup)
    return { props: [], slots: [] }
  const source = descriptor.scriptSetup.content
  const { scriptSetupAst } = compileScript(descriptor, { id: file })
  const text = (node: Node) => source.slice(node.start, node.end)
  const entries = (members: Node[]): Entry[] => members.map(member => ({
    name: member.key.name,
    type: member.typeAnnotation ? text(member.typeAnnotation.typeAnnotation) : '',
    optional: Boolean(member.optional),
    ...jsdoc(member),
  }))

  const types = new Map<string, Node[]>()
  walk(scriptSetupAst, (node) => {
    if (node.type === 'TSInterfaceDeclaration' && !node.extends?.length)
      types.set(node.id.name, node.body.body)
    if (node.type === 'TSTypeAliasDeclaration' && node.typeAnnotation.type === 'TSTypeLiteral')
      types.set(node.id.name, node.typeAnnotation.members)
  })
  const membersOf = (call: Node, macro: string): Node[] => {
    const typeArgument: Node | undefined = call.typeParameters?.params[0]
    const members = typeArgument?.type === 'TSTypeLiteral' ? typeArgument.members : types.get(typeArgument?.typeName?.name)
    if (call.arguments.length || !members)
      throw new Error(`${file}: declare ${macro} with a type literal, or an interface or a type of this file without extends`)
    return members
  }

  const defaults = new Map<string, string>()
  let props: Node[] = []
  let slots: Node[] = []
  walk(scriptSetupAst, (node) => {
    if (callee(node, 'withDefaults') && node.arguments[1]?.type === 'ObjectExpression') {
      for (const property of node.arguments[1].properties)
        defaults.set(property.key.name, text(property.value))
    }
    if (callee(node, 'defineProps'))
      props = membersOf(node, 'defineProps')
    if (callee(node, 'defineSlots'))
      slots = membersOf(node, 'defineSlots')
  })
  return {
    props: entries(props).map(prop => ({ ...prop, default: defaults.get(prop.name) })),
    slots: entries(slots),
  }
}

type Lang = 'en' | 'fr'

const LABELS = {
  en: { aliases: 'Also written', attributes: 'Attributes:', required: 'required', default: 'default', content: 'Content:', slot: 'Slot', colon: ':' },
  fr: { aliases: 'S\'écrit aussi', attributes: 'Attributs :', required: 'obligatoire', default: 'par défaut', content: 'Contenu :', slot: 'Emplacement', colon: ' :' },
} as const

function described(entry: Entry, lang: Lang): string | undefined {
  return lang === 'fr' ? entry.fr : entry.description
}

function attributeLine(prop: ComponentApi['props'][number], lang: Lang): string {
  const labels = LABELS[lang]
  const details = [`\`${prop.type}\``]
  if (!prop.optional)
    details.push(labels.required)
  if (prop.default !== undefined)
    details.push(`${labels.default} \`${prop.default}\``)
  return `- \`${prop.name}\` (${details.join(', ')})${labels.colon} ${described(prop, lang)}`
}

function example(snippet: string): string[] {
  const code = snippet.replace(/\$\{([^}]*)\}/g, '$1')
  const fence = code.includes('```') ? '````' : '```'
  return [`${fence}markdown`, code, fence]
}

/** The section of a component in the page of a language, with the descriptions after `@fr` in French. */
export function componentBlock(component: DeckComponent, api: ComponentApi, file: string, lang: Lang = 'en'): string {
  const undocumented = [...api.props, ...api.slots].filter(entry => !described(entry, lang)).map(entry => entry.name).join(', ')
  if (undocumented)
    throw new Error(lang === 'fr' ? `${file}: write the French description of ${undocumented} after @fr in its JSDoc` : `${file}: write a JSDoc comment on ${undocumented}`)
  const labels = LABELS[lang]
  const lines = [`### ${component.name}`, '']
  if (component.description)
    lines.push(`${component.description[lang]}.`, '')
  if (component.aliases?.length)
    lines.push(`${labels.aliases} ${component.aliases.map(alias => `\`${alias}\``).join(', ')}.`, '')
  if (component.example)
    lines.push(...example(exampleSource(component.name, component.example, lang)), '')
  if (api.props.length)
    lines.push(labels.attributes, '', ...api.props.map(prop => attributeLine(prop, lang)), '')
  for (const slot of api.slots)
    lines.push(slot.name === 'default' ? `${labels.content} ${described(slot, lang)}` : `${labels.slot} \`${slot.name}\`${labels.colon} ${described(slot, lang)}`, '')
  return lines.join('\n')
}

const STRING_LITERAL = /^'([^']*)'$/
// A list, a record or an object literal.
const OBJECT_TYPE = /\[\]$|^(?:readonly |Array<|ReadonlyArray<|Record<|Readonly<|\{)/

/** The attribute a prop gives to the editor. */
export function componentAttribute(prop: ComponentApi['props'][number], file: string): ComponentAttribute {
  if (!prop.fr)
    throw new Error(`${file}: write the French description of ${prop.name} after @fr in its JSDoc`)
  const members = prop.type.split('|').map(member => member.trim())
  const values = members.every(member => STRING_LITERAL.test(member)) ? members.map(member => member.replace(STRING_LITERAL, '$1')) : undefined
  const fallback = prop.default?.replace(STRING_LITERAL, '$1')
  return {
    name: prop.name,
    ...(values ? { values } : {}),
    ...(prop.type === 'boolean' ? { boolean: true } : {}),
    ...(prop.type !== 'boolean' && members.includes('boolean') ? { acceptsTrue: true } : {}),
    // The deck writes an object in the YAML head of the block.
    ...(members.every(member => OBJECT_TYPE.test(member)) ? { object: true } : {}),
    ...(prop.type === 'number' ? { number: true } : {}),
    ...(prop.optional ? {} : { required: true }),
    ...(fallback === undefined ? {} : { default: fallback }),
    ...(prop.symbol ? { symbol: prop.symbol } : {}),
    description: { fr: prop.fr, en: prop.description },
  }
}

const quoted = (text: string) => `'${text.replaceAll('\\', '\\\\').replaceAll('\'', '\\\'').replaceAll('\n', '\\n')}'`

function attributeSource(attribute: ComponentAttribute): string {
  const fields = [`name: ${quoted(attribute.name)}`]
  if (attribute.values)
    fields.push(`values: [${attribute.values.map(quoted).join(', ')}]`)
  if (attribute.boolean)
    fields.push('boolean: true')
  if (attribute.acceptsTrue)
    fields.push('acceptsTrue: true')
  if (attribute.object)
    fields.push('object: true')
  if (attribute.number)
    fields.push('number: true')
  if (attribute.required)
    fields.push('required: true')
  if (attribute.default !== undefined)
    fields.push(`default: ${quoted(attribute.default)}`)
  if (attribute.symbol)
    fields.push(`symbol: ${quoted(attribute.symbol)}`)
  fields.push(`description: { fr: ${quoted(attribute.description.fr!)}, en: ${quoted(attribute.description.en!)} }`)
  return `    { ${fields.join(', ')} },`
}

/** The `component-attributes.ts` of a package: the attributes of its components, by component name. */
export function attributesSource(name: string, types: string, attributes: Record<string, readonly ComponentAttribute[]>): string {
  const entries = Object.entries(attributes).filter(([, list]) => list.length)
  return [
    '// Written by `node scripts/component-reference.ts` from the props of the components.',
    `import type { ComponentAttribute } from '${types}'`,
    '',
    `export const ${name}: Readonly<Record<string, readonly ComponentAttribute[]>> = {`,
    ...entries.flatMap(([component, list]) => [`  ${component}: [`, ...list.map(attributeSource), '  ],']),
    '}',
    '',
  ].join('\n')
}

type Group = NonNullable<DeckComponent['group']>

// The sections of the page, with the same address in each language.
const SECTIONS: { group: Group, id: string, en: string, fr: string, intro?: Record<Lang, string> }[] = [
  { group: 'text', id: 'text', en: 'Text', fr: 'Texte' },
  { group: 'media', id: 'media', en: 'Images and web pages', fr: 'Images et pages web' },
  {
    group: 'diagram',
    id: 'diagrams',
    en: 'Diagrams and charts',
    fr: 'Schémas et graphiques',
    intro: {
      en: 'If an arrow, a color or a pictogram does not show, see [Diagrams](/en/docs/reference/schemas#when-something-does-not-show). For the values that each option of a chart takes, see [Charts](/en/docs/reference/charts#accepted-values).',
      fr: 'Si une flèche, une couleur ou un pictogramme ne s\'affiche pas, voyez [Schémas](/fr/docs/reference/schemas#when-something-does-not-show). Pour les valeurs que prend chaque option d\'un graphique, voyez [Graphiques](/fr/docs/reference/charts#accepted-values).',
    },
  },
  { group: 'storybook', id: 'storybook', en: 'Storybook', fr: 'Storybook' },
  { group: 'slide', id: 'speaker-notes', en: 'Speaker notes', fr: 'Notes de l\'orateur' },
]

const PAGE = {
  en: {
    title: 'Component reference',
    navigation: 'Components',
    description: 'Each component you can write in a presentation, with an example and all its attributes.',
    intro: '[The components](/en/docs/writing/components) shows when to use each one, and how to write its attributes.',
  },
  fr: {
    title: 'Référence des composants',
    navigation: 'Composants',
    description: 'Chaque composant que vous pouvez écrire dans une présentation, avec un exemple et tous ses attributs.',
    intro: 'La page [Les composants](/fr/docs/writing/components) montre quand employer chacun, et comment écrire ses attributs.',
  },
} as const

/** The page of the reference in a language, by path from the repository root. */
export const referencePage = (lang: Lang) => `site/content/${lang}/docs/5.reference/0.components.md`

function pageSource(lang: Lang, blocks: Map<Group, string[]>): string {
  const { title, navigation, description, intro } = PAGE[lang]
  return [
    '---',
    '# Written by `node scripts/component-reference.ts` from the props and the slots of the components.',
    `title: ${title}`,
    `description: ${description}`,
    'navigation:',
    `  title: ${navigation}`,
    '---',
    '',
    intro,
    '',
    ...SECTIONS.flatMap(section => [`## ${section[lang]} {#${section.id}}`, '', ...section.intro ? [section.intro[lang], ''] : [], ...blocks.get(section.group)!]),
  ].join('\n')
}

/** The pages of the reference and the data files of the attributes, by path from the repository root. */
export function componentReferenceFiles(root: string): Record<string, string> {
  const files: Record<string, string> = {}
  const blocks = { en: new Map<Group, string[]>(), fr: new Map<Group, string[]>() }
  for (const { dir, components, data } of PACKAGES) {
    const attributes: Record<string, readonly ComponentAttribute[]> = {}
    for (const component of components) {
      const group = component.group ?? components.find(({ name }) => name === component.parent)?.group
      if (!group || !SECTIONS.some(section => section.group === group))
        throw new Error(`${component.name}: add a section for its group to scripts/component-reference.ts`)
      const file = join(dir, `${component.component ?? component.name}.vue`)
      const api = readComponent(join(root, file))
      attributes[component.name] = api.props.map(prop => componentAttribute(prop, file))
      for (const lang of ['en', 'fr'] as const)
        blocks[lang].set(group, [...blocks[lang].get(group) ?? [], componentBlock(component, api, file, lang)])
    }
    files[data.file] = attributesSource(data.name, data.types, attributes)
  }
  for (const lang of ['en', 'fr'] as const)
    files[referencePage(lang)] = pageSource(lang, blocks[lang])
  return files
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const files = componentReferenceFiles(root)
  for (const [path, content] of Object.entries(files))
    writeFileSync(join(root, path), content)
  console.log(`✓ ${Object.keys(files).length} page(s) and attribute files written; run \`node scripts/deck-plugin.ts\` to copy the English page into the deck plugin`)
}
