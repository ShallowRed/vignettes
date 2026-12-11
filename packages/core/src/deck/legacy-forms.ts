import type { LocalizedText } from './components.ts'
import type { LegacyComponentName } from './layout.ts'
import type { TextChange } from './text-edits.ts'
import { frontmatterLineCount, splitFrontmatter } from './frontmatter.ts'
import { layoutAnnotationChange, layoutAnnotations, layoutAnnotationValues, layoutSource, LEGACY_REFERENCE_ATTRIBUTES, legacyComponentLayout, legacyComponentName, readLayout, writtenAttributes } from './layout.ts'
import { parserIdFor } from './parser.ts'
import { COMPONENT_LINE_RE, walk } from './scan.ts'
import { slideIndexAt, splitSlides } from './split.ts'
import { applyTextChanges, lineStarts } from './text-edits.ts'

/**
 * The forms of the earlier format that a deck may still hold and that a
 * conversion rewrites into the current format. The parser reads the ones that have an
 * effect. The editor marks each form and converts it, the content import names
 * the decks that hold one, and the reference of the deck authoring plugin
 * lists them.
 */

export interface LegacyForm {
  /** The form as a deck writes it: `parser`, `:layout{name=…}`. */
  written: string
  /** The current form it converts into; none for a form without effect, which the conversion removes. */
  current?: string
  description: LocalizedText
  /** How far the form reaches in the decks, which sets how long the core reads it. */
  reach: LegacyReach
  /** The day we announced the end of its reading, `YYYY-MM-DD`. */
  announced: string
  /** The last day the core reads it, `YYYY-MM-DD`: `announced` plus the months of its reach. */
  readUntil: string
}

/**
 * A form has a wide reach when many decks hold it or when it structures a deck
 * (the split into slides, the meaning of a frontmatter key), and a narrow reach
 * when it sits inside one slide of few decks or is a key without effect. Decision 0019 sets the months.
 */
export type LegacyReach = 'narrow' | 'wide'

const LEGACY_READING_MONTHS: Readonly<Record<LegacyReach, number>> = { narrow: 3, wide: 12 }

/** What an entry declares of the end of its reading; `LEGACY_FORMS` adds `readUntil`. */
type Deprecation = Pick<LegacyForm, 'reach' | 'announced'>

function withEnd<T extends Deprecation>(form: T): T & { readUntil: string } {
  const [year, month, day] = form.announced.split('-').map(Number) as [number, number, number]
  const end = new Date(Date.UTC(year, month - 1 + LEGACY_READING_MONTHS[form.reach], day))
  return { ...form, readUntil: end.toISOString().slice(0, 10) }
}

/** Where the conversion moves a root key: a root key, or a key under a root key; none for a key it removes. */
interface KeyForm extends Deprecation {
  to?: readonly [string] | readonly [string, string]
  description: LocalizedText
}

/** The root keys of the frontmatter that the earlier format writes, by name. */
const FRONTMATTER_FORMS = {
  parser: {
    to: ['syntax', 'split'],
    description: { fr: 'Ancienne écriture de `split` sous la clé `syntax`.', en: 'Earlier form of `split` under the `syntax` key.' },
    reach: 'wide',
    announced: '2026-12-03',
  },
  access: {
    to: ['status'],
    description: { fr: 'Ancienne écriture de `status`.', en: 'Earlier form of `status`.' },
    reach: 'wide',
    announced: '2026-12-03',
  },
  transition: {
    to: ['reveal', 'transition'],
    description: { fr: 'Sans effet à la racine : écrivez la transition sous la clé `reveal`.', en: 'No effect at the root: write the transition under the `reveal` key.' },
    reach: 'narrow',
    announced: '2026-12-03',
  },
  center: {
    description: { fr: 'Sans effet : écrivez l\'alignement vertical d\'une diapositive dans l\'attribut `align` de `:layout`.', en: 'No effect: write the vertical alignment of a slide in the `align` attribute of `:layout`.' },
    reach: 'narrow',
    announced: '2026-12-03',
  },
  unlisted: {
    description: { fr: 'Sans effet : une présentation publique figure dans le catalogue ; pour la cacher, passez-la en privée ou mettez-lui un mot de passe.', en: 'No effect: a public deck is in the catalog; to hide it, make it private or give it a password.' },
    reach: 'narrow',
    announced: '2026-12-11',
  },
} satisfies Record<string, KeyForm>

type FrontmatterFormId = keyof typeof FRONTMATTER_FORMS

/** The components of the earlier format whose media `legacyComponentLayout` lays out with the text of their slide, by name. */
const COMPONENT_FORMS = {
  FullScreenImage: {
    current: ':layout{media="behind" src=…}',
    description: {
      fr: 'Ancien composant d\'image derrière le texte : le contenu du bloc va dans la diapositive, l\'image dans `:layout{media="behind"}`.',
      en: 'Earlier component of an image behind the text: the content of the block goes in the slide, the image in `:layout{media="behind"}`.',
    },
    reach: 'narrow',
    announced: '2026-12-03',
  },
  SplitSlide: {
    current: ':layout{media=… size=… src=…}',
    description: {
      fr: 'Ancien composant d\'un média à côté du texte : le contenu du bloc va dans la diapositive, le média dans `:layout`, avec sa place dans `media` et sa part dans `size`.',
      en: 'Earlier component of a media beside the text: the content of the block goes in the slide, the media in `:layout`, with its place in `media` and its share in `size`.',
    },
    reach: 'narrow',
    announced: '2026-12-03',
  },
} satisfies Record<LegacyComponentName, Omit<LegacyForm, 'written' | 'readUntil'>>

type ComponentFormId = LegacyComponentName

export type LegacyFormId = FrontmatterFormId | ComponentFormId | 'layout' | 'layout-story'

export const LEGACY_FORMS: Readonly<Record<LegacyFormId, LegacyForm>> = {
  ...Object.fromEntries(Object.entries<KeyForm>(FRONTMATTER_FORMS).map(([key, { to, description, reach, announced }]) =>
    [key, withEnd({ written: key, ...(to ? { current: to.join('.') } : {}), description, reach, announced })])) as Record<FrontmatterFormId, LegacyForm>,
  'layout': withEnd({
    written: ':layout{name=…}',
    current: ':layout{media=… size=…}',
    description: {
      fr: 'Ancienne écriture des attributs de `:layout` : `name="media-right-wide"`, `previewWidth`, `title`, `raw`.',
      en: 'Earlier form of the attributes of `:layout`: `name="media-right-wide"`, `previewWidth`, `title`, `raw`.',
    },
    reach: 'wide',
    announced: '2026-12-03',
  }),
  'layout-story': withEnd({
    written: ':layout{story=…}',
    current: ':layout{src="story:…"}',
    description: {
      fr: 'Écrire `src="story:…"`.',
      en: 'Write `src="story:…"`.',
    },
    reach: 'wide',
    announced: '2026-12-04',
  }),
  ...Object.fromEntries(Object.entries<Omit<LegacyForm, 'written' | 'readUntil'>>(COMPONENT_FORMS).map(([name, form]) => [name, withEnd({ written: `::${name}`, ...form })])) as Record<ComponentFormId, LegacyForm>,
}

/** The root keys of the frontmatter that only the earlier format writes. */
export const LEGACY_FRONTMATTER_KEYS: readonly string[] = Object.keys(FRONTMATTER_FORMS)

function isFrontmatterForm(key: string): key is FrontmatterFormId {
  return Object.hasOwn(FRONTMATTER_FORMS, key)
}

/** A legacy form written in a deck, and the changes that convert it. */
export interface LegacyMention {
  form: LegacyFormId
  /** 1-based line, 0-based column and length of the marked text. */
  line: number
  column: number
  length: number
  /** Empty when the form is written in a way the conversion does not rewrite (a flow mapping, a value on the next lines). */
  changes: TextChange[]
}

const ROOT_KEY_RE = /^([A-Z_][\w-]*)[ \t]*:(.*)$/i
const CHILD_KEY_RE = /^([ \t]+)([A-Z_][\w-]*)[ \t]*:/i

interface RootEntry {
  key: string
  value: string
  /** 0-based index of its line. */
  index: number
  /** 0-based indexes of the lines under it, the last non-blank one included. */
  children: number[]
}

/** The legacy forms a deck holds, in the order of the text. */
export function legacyMentions(raw: string): LegacyMention[] {
  return [...frontmatterMentions(raw), ...layoutFormMentions(raw), ...componentFormMentions(raw)].sort((a, b) => a.line - b.line || a.column - b.column)
}

function rootEntries(raw: string, lines: string[]): RootEntry[] {
  const entries: RootEntry[] = []
  // The block opens and closes with a `---` line.
  const end = frontmatterLineCount(raw) - 1
  for (let index = 1; index < end; index++) {
    const line = lines[index]!
    const match = ROOT_KEY_RE.exec(line)
    if (match) {
      entries.push({ key: match[1]!, value: match[2]!.trim(), index, children: [] })
    }
    else if (/^\s/.test(line) && line.trim() && entries.length) {
      entries.at(-1)!.children.push(index)
    }
  }
  return entries
}

function frontmatterMentions(raw: string): LegacyMention[] {
  const lines = raw.split('\n')
  const starts = lineStarts(raw)
  const entries = rootEntries(raw, lines)
  const removeLine = (index: number): TextChange => ({ from: starts[index]!, to: starts[index + 1]!, insert: '' })
  return entries.flatMap((entry) => {
    if (!isFrontmatterForm(entry.key))
      return []
    const form: KeyForm = FRONTMATTER_FORMS[entry.key]
    const mention = { form: entry.key, line: entry.index + 1, column: 0, length: entry.key.length }
    if (!form.to)
      return [{ ...mention, changes: [removeLine(entry.index)] }]
    if (!entry.value || entry.children.length)
      return [{ ...mention, changes: [] }]
    const [root, child] = form.to
    const target = entries.find(candidate => candidate.key === root)
    if (!child) {
      const changes = target ? [removeLine(entry.index)] : [{ from: starts[entry.index]!, to: starts[entry.index]! + entry.key.length, insert: root }]
      return [{ ...mention, changes }]
    }
    if (!target) {
      const lineEnd = starts[entry.index]! + lines[entry.index]!.replace(/\r$/, '').length
      return [{ ...mention, changes: [{ from: starts[entry.index]!, to: lineEnd, insert: `${root}:\n  ${child}: ${entry.value}` }] }]
    }
    // The current form, when written, wins over the earlier one.
    const written = target.children.map(index => CHILD_KEY_RE.exec(lines[index]!)).filter(match => match !== null)
    if (written.some(match => match[2] === child))
      return [{ ...mention, changes: [removeLine(entry.index)] }]
    if (target.value)
      return [{ ...mention, changes: [] }]
    const indent = written[0]?.[1] ?? '  '
    const last = target.children.at(-1) ?? target.index
    const at = starts[last]! + lines[last]!.replace(/\r$/, '').length
    return [{ ...mention, changes: [{ from: at, to: at, insert: `\n${indent}${child}: ${entry.value}` }, removeLine(entry.index)] }]
  })
}

/**
 * The earlier attributes of each `:layout` annotation: the attribute that
 * wrote a media reference under `layout-story`, on that attribute, and the
 * others under `layout`, on the annotation. Each mention converts the whole
 * annotation.
 */
function layoutFormMentions(raw: string): LegacyMention[] {
  const starts = lineStarts(raw)
  return layoutAnnotations(raw).flatMap((annotation) => {
    const values = layoutAnnotationValues(annotation)
    const legacy = readLayout(values).issues.filter(issue => issue.kind === 'legacy').map(issue => issue.attribute)
    if (!legacy.length)
      return []
    const changes = [layoutAnnotationChange(raw, annotation, layoutSource(values), starts)]
    const mentions: LegacyMention[] = []
    if (legacy.some(attribute => !Object.hasOwn(LEGACY_REFERENCE_ATTRIBUTES, attribute)))
      mentions.push({ form: 'layout', line: annotation.line, column: annotation.column, length: annotation.length, changes })
    const reference = annotation.attributes.find(attribute => legacy.includes(attribute.name) && Object.hasOwn(LEGACY_REFERENCE_ATTRIBUTES, attribute.name))
    if (reference)
      mentions.push({ form: 'layout-story', line: annotation.line, column: reference.column, length: reference.length, changes })
    return mentions
  })
}

/**
 * The changes that write a top-level block of `COMPONENT_FORMS`, from its
 * 0-based opening line to its closing line, as the parser reads it: its
 * content in the slide, set apart from a paragraph above it, and the
 * `:layout` of its attributes in place of its closing line, set apart by
 * blank lines so that it stays a paragraph of its own. The `:layout` goes
 * in place of the closing line because the block may hold the heading of the
 * slide, and a line written above that heading would open a slide of its own.
 */
function componentFormChanges(lines: string[], starts: number[], opening: number, closing: number): TextChange[] {
  const written = COMPONENT_LINE_RE.exec(lines[opening]!.replace(/\r$/, ''))
  if (!written || written[3])
    return []
  const source = layoutSource(legacyComponentLayout(written[2]!, writtenAttributes(written[4]))!)
  const eol = lines[closing]!.endsWith('\r') ? '\r\n' : '\n'
  const apart = (line: string | undefined) => line?.trim() ? eol : ''
  const content = closing - 1 > opening
  const before = lines[content ? closing - 1 : opening - 1]
  return [
    { from: starts[opening]!, to: starts[opening + 1]!, insert: content && lines[opening - 1]?.trim() && lines[opening + 1]!.trim() ? eol : '' },
    { from: starts[closing]!, to: starts[closing]! + lines[closing]!.replace(/\r$/, '').length, insert: `${apart(before)}${source}${apart(lines[closing + 1])}` },
  ]
}

/**
 * The top-level blocks of the components of `COMPONENT_FORMS`. The parser lays
 * a slide out with the first of them when the slide writes no `:layout`; the
 * conversion rewrites that one when it leaves the slides of the deck as they
 * are cut.
 */
function componentFormMentions(raw: string): LegacyMention[] {
  const lines = raw.split('\n')
  const starts = lineStarts(raw)
  const parser = parserIdFor(splitFrontmatter(raw).data)
  const slides = splitSlides(raw, parser)
  const slideOf = (line: number) => slideIndexAt(slides, line)
  const annotated = new Set(layoutAnnotations(raw).map(annotation => slideOf(annotation.line)))
  const laidOut = new Set<number>()
  const blocks: { form: ComponentFormId, opening: number, closing?: number, column: number, length: number }[] = []
  for (const { index, open } of walk(lines, frontmatterLineCount(raw))) {
    const block = blocks.at(-1)
    if (block && block.closing === undefined && !open.some(found => found.line === block.opening + 1))
      block.closing = index
    const opened = open[0]
    const form = open.length === 1 && opened!.line === index + 1 ? legacyComponentName(opened!.name) : undefined
    if (form)
      blocks.push({ form, opening: index, column: opened!.column, length: opened!.length })
  }
  // Reads the changed slide with the next one, whose first line may join its
  // last, after a title slide and a section as in the deck.
  const keepsCut = (slide: number, changes: readonly TextChange[]) => {
    const from = starts[slides[slide]!.startLine - 1]!
    const to = starts[(slides[slide + 2]?.startLine ?? Infinity) - 1] ?? raw.length
    const before = slide > 0 && parser === 'heading' ? '# A\n\n## B\n\nText\n\n' : ''
    const text = raw.slice(from, to)
    const changed = applyTextChanges(text, changes.map(change => ({ ...change, from: change.from - from, to: change.to - from })))
    return splitSlides(before + changed, parser).length === splitSlides(before + text, parser).length
  }
  return blocks.map(({ form, opening, closing, column, length }) => {
    const mention = { form, line: opening + 1, column, length }
    const slide = slideOf(opening + 1)
    const first = !laidOut.has(slide)
    laidOut.add(slide)
    if (closing === undefined || !first || annotated.has(slide))
      return { ...mention, changes: [] }
    const changes = componentFormChanges(lines, starts, opening, closing)
    return { ...mention, changes: changes.length && keepsCut(slide, changes) ? changes : [] }
  })
}
