import type { ImageType } from '../media.ts'
import type { AddressRead, CheckFinding, DeckCheck, DeckMetadata, PlacedMediaReference } from './extensions.ts'
import type { ImagePath, TextPlace } from './images.ts'
import type { LayoutMention } from './layout.ts'
import type { LegacyMention } from './legacy-forms.ts'
import type { AttributeMention, ComponentAttributeIssue, ComponentMention, MalformedAttributes } from './mentions.ts'
import type { OpenBlock } from './scan.ts'
import type { DeckFileIssue } from './schema.ts'
import type { DeckWriteRefusal } from './source.ts'
import { MAX_MEDIA_BYTES } from '../media.ts'
import { iconCollection, themeIconName } from '../theme/icons.ts'
import { deckThemeName, isKnownTheme } from '../theme/tokens.ts'
import { checkedBlocks } from './checked-blocks.ts'
import { attributeNamed, deckComponentNamed } from './components.ts'
import { blockChecks, deckChecks } from './extensions.ts'
import { frontmatterKeyLines, splitFrontmatter, unclosedFrontmatterLine } from './frontmatter.ts'
import { deckImageSources, leftImagePaths, unreadImagePaths } from './images.ts'
import { layoutMentions, mediaReferences } from './layout.ts'
import { legacyMentions } from './legacy-forms.ts'
import { attributedDirective, attributeMentions, blocksInItems, componentAttributeIssues, componentMentions, malformedAttributeMentions, refusedMarkupMentions, unclosedBlocks, valueMentions, valuePlace, writtenComponentNames } from './mentions.ts'
import { longTable, slowParagraph } from './reading-cost.ts'
import { outsideComments } from './scan.ts'
import { readDeckFile } from './schema.ts'
import { DeckWriteError, isDeckSlug, prepareDeckWrite } from './source.ts'

/**
 * An error breaks or drops content, a warning changes what the author probably
 * meant, an info asks for a cleanup without effect on the slide.
 */
export type DeckProblemSeverity = 'error' | 'warning' | 'info'

/** A place in the text of a deck: 1-based line, 0-based column, length on the line. */
interface Place {
  line: number
  column: number
  length: number
}

/**
 * A refusal of `readDeckFile`, placed on the line of its key, else on the
 * heading of a block without its closing line, else on the line where the YAML
 * parser stops, else on the first line.
 */
export type FrontmatterProblem = DeckFileIssue & Place

/** A theme that the themes of this repository leave out: an instance may publish it. */
export interface UnknownTheme extends Place {
  theme: string
}

/** An icon that the theme of the deck does not draw, placed on its value. */
export interface IconOutsideTheme extends Place {
  icon: string
  /** The collection the icon cites, by its Iconify prefix; none for a name without a prefix. */
  collection?: string
  /** The theme the deck is drawn with: its own, or the default theme. */
  theme: string
}

/** A problem of the text of a deck, by the check that finds it, placed on its line. */
export type DeckProblem
  = | (MalformedAttributes & { check: 'malformed', severity: DeckProblemSeverity })
    | (ComponentAttributeIssue & { check: 'component-attribute', severity: DeckProblemSeverity })
    | (OpenBlock & { check: 'unclosed', severity: DeckProblemSeverity })
    | (OpenBlock & { check: 'block-in-item', severity: DeckProblemSeverity })
    | (AttributeMention & { check: 'refused', severity: DeckProblemSeverity })
    | (LayoutMention & { check: 'layout', severity: DeckProblemSeverity })
    | (LegacyMention & { check: 'legacy', severity: DeckProblemSeverity })
    | (FrontmatterProblem & { check: 'frontmatter', severity: DeckProblemSeverity })
    | (ComponentMention & { check: 'unknown-component', severity: DeckProblemSeverity })
    | (UnknownTheme & { check: 'unknown-theme', severity: DeckProblemSeverity })
    | (IconOutsideTheme & { check: 'icon-outside-theme', severity: DeckProblemSeverity })
    | (Place & { check: 'too-many-brackets', severity: DeckProblemSeverity })
    | (Place & { check: 'too-many-table-cells', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-missing', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-outside-deck', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-unreadable', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-type', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-too-large', severity: DeckProblemSeverity, bytes: number })
    | (ImagePath & { check: 'image-source-other', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-unread', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-not-replaced', severity: DeckProblemSeverity })
    | (ImagePath & { check: 'image-unplaced', severity: DeckProblemSeverity })
    | (Place & { check: 'deck-empty', severity: DeckProblemSeverity })
    | (Place & { check: 'deck-too-long', severity: DeckProblemSeverity })
    | (Place & { check: 'deck-null-character', severity: DeckProblemSeverity })
    | (CheckFinding & { check: 'extension', severity: DeckProblemSeverity })

/**
 * The checks of `checkDeckFiles` and `checkDeckWrite`, on the files of a deck
 * and on the text the command line sends to an instance; the editor finds none.
 */
export const DECK_FILE_CHECKS = ['image-missing', 'image-outside-deck', 'image-unreadable', 'image-type', 'image-too-large', 'image-source-other', 'image-unread', 'image-not-replaced', 'image-unplaced', 'deck-empty', 'deck-too-long', 'deck-null-character'] as const satisfies readonly DeckProblem['check'][]

const LAYOUT_SEVERITIES: Record<LayoutMention['kind'], DeckProblemSeverity> = {
  'unknown-attribute': 'warning',
  'invalid-value': 'warning',
  'missing-source': 'error',
  'unused': 'info',
  'behind-needs-image': 'error',
  'unknown-scheme': 'warning',
}

/** The checks of `checkDeck` other than the layout, which has a severity per case. */
type TextCheck = Exclude<DeckProblem['check'], 'layout' | 'extension' | typeof DECK_FILE_CHECKS[number]>

/** The severity of each check of `checkDeck`, which decides whether it blocks a publication. */
const TEXT_SEVERITIES: Record<TextCheck, DeckProblemSeverity> = {
  'frontmatter': 'error',
  'unknown-theme': 'info',
  'icon-outside-theme': 'warning',
  'malformed': 'error',
  'component-attribute': 'warning',
  'unclosed': 'error',
  'block-in-item': 'warning',
  'refused': 'error',
  'legacy': 'info',
  'unknown-component': 'warning',
  'too-many-brackets': 'error',
  'too-many-table-cells': 'error',
}

/** The public name of each problem, by its check, and by its case for a layout; a check of an extension names its own codes. */
export const PROBLEM_CODES: Record<Exclude<DeckProblem['check'], 'layout' | 'extension'>, string> & { layout: Record<LayoutMention['kind'], string> } = {
  'malformed': 'malformed',
  'component-attribute': 'component-attribute',
  'unclosed': 'unclosed',
  'block-in-item': 'block-in-item',
  'refused': 'refused',
  'layout': {
    'unknown-attribute': 'layout-unknown-attribute',
    'invalid-value': 'layout-invalid-value',
    'missing-source': 'layout-missing-source',
    'unused': 'layout-unused',
    'behind-needs-image': 'layout-behind-needs-image',
    'unknown-scheme': 'layout-unknown-scheme',
  },
  'legacy': 'legacy',
  'frontmatter': 'frontmatter',
  'unknown-component': 'unknown-component',
  'unknown-theme': 'unknown-theme',
  'icon-outside-theme': 'icon-outside-theme',
  'too-many-brackets': 'too-many-brackets',
  'too-many-table-cells': 'too-many-table-cells',
  'image-missing': 'image-missing',
  'image-outside-deck': 'image-outside-deck',
  'image-unreadable': 'image-unreadable',
  'image-type': 'image-type',
  'image-too-large': 'image-too-large',
  'image-source-other': 'image-source-other',
  'image-unread': 'image-unread',
  'image-not-replaced': 'image-not-replaced',
  'image-unplaced': 'image-unplaced',
  'deck-empty': 'deck-empty',
  'deck-too-long': 'deck-too-long',
  'deck-null-character': 'deck-null-character',
}

export function problemCode(problem: DeckProblem): string {
  if (problem.check === 'extension')
    return problem.code
  return problem.check === 'layout' ? PROBLEM_CODES.layout[problem.kind] : PROBLEM_CODES[problem.check]
}

/** The code of a deck whose reading or drawing takes the server too much time or memory. The server alone finds it: `checkDeck` reads no slide. */
export const TOO_HEAVY_DECK = 'deck-too-heavy'

/** The codes of the core that block a publication: that of a deck too heavy, and those of the problems of `checkDeck` of severity `error`. A block check of an extension adds its own. */
export const BLOCKING_CODES: readonly string[] = [
  TOO_HEAVY_DECK,
  ...Object.entries(TEXT_SEVERITIES).filter(([, severity]) => severity === 'error').map(([check]) => PROBLEM_CODES[check as TextCheck]),
  ...Object.entries(LAYOUT_SEVERITIES).filter(([, severity]) => severity === 'error').map(([kind]) => PROBLEM_CODES.layout[kind as LayoutMention['kind']]),
]

/** The problems that block a publication or a push: those of severity `error`. */
export function blockingProblems<P extends { severity: DeckProblemSeverity }>(problems: readonly P[]): P[] {
  return problems.filter(problem => problem.severity === 'error')
}

/**
 * The place of a frontmatter key, by its dotted path: the line of the key, or
 * of its nearest parent written on a line of its own.
 */
function keyPlace(raw: string, key: string): Place | undefined {
  const lines = frontmatterKeyLines(raw)
  for (let path = key ? key.split('.') : []; path.length; path = path.slice(0, -1)) {
    const found = lines.find(line => line.path.join('.') === path.join('.'))
    if (found)
      return { line: found.line, column: found.column, length: found.length }
  }
  return undefined
}

function frontmatterProblems(raw: string): FrontmatterProblem[] {
  const reading = readDeckFile(raw)
  if (reading.valid)
    return []
  const line = unclosedFrontmatterLine(raw) ?? splitFrontmatter(raw).yamlErrorLine ?? 1
  const blockPlace = { line, column: 0, length: raw.split(/\r?\n/)[line - 1]!.length }
  return reading.issues.map(issue => ({ ...issue, ...(keyPlace(raw, issue.key) ?? blockPlace) }))
}

function linePlace(raw: string, line: number): Place {
  return { line, column: 0, length: raw.split('\n')[line - 1]!.replace(/\r$/, '').length }
}

function slowParagraphs(raw: string): Place[] {
  const slow = slowParagraph(raw)
  return slow ? [linePlace(raw, slow.line)] : []
}

function longTables(raw: string): Place[] {
  const long = longTable(raw)
  return long ? [linePlace(raw, long.line)] : []
}

function unknownThemes(raw: string): UnknownTheme[] {
  const { theme } = splitFrontmatter(raw).data
  const place = keyPlace(raw, 'theme')
  return typeof theme === 'string' && place && !isKnownTheme(theme) ? [{ theme, ...place }] : []
}

/** The values of the icon attributes of the components that the theme of the deck does not draw. */
function iconsOutsideTheme(raw: string): IconOutsideTheme[] {
  const theme = deckThemeName(splitFrontmatter(raw).data)
  const lines = raw.split('\n')
  return valueMentions(raw).flatMap((mention) => {
    const directive = attributedDirective(mention.tag)
    // An empty value is reported by `componentAttributeIssues`, and a bound one by `attributeMentions`.
    if ((directive && attributeNamed(directive, mention.name))?.symbol !== 'icon' || mention.name.startsWith(':') || !mention.value || themeIconName(mention.value, theme))
      return []
    const place = mention.head ? mention.head.written : valuePlace(lines, mention)
    const collection = iconCollection(mention.value)
    return [{ icon: mention.value, ...(collection && { collection }), theme, ...(place ?? { line: mention.line, column: mention.column, length: mention.length }) }]
  })
}

/** A problem of a check of an extension, with the severity the check gives its code. A code it does not declare throws. */
function extensionProblem(check: Pick<DeckCheck, 'codes'>, reads: string, finding: CheckFinding): DeckProblem {
  const severity = Object.hasOwn(check.codes, finding.code) ? check.codes[finding.code] : undefined
  if (!severity)
    throw new Error(`The check of ${reads} gives the undeclared code “${finding.code}”.`)
  return { ...finding, check: 'extension', severity }
}

function blockProblems(raw: string): DeckProblem[] {
  const checks = blockChecks()
  return checkedBlocks(raw, new Set(checks.map(check => check.component))).flatMap(block => checks
    .filter(check => check.component === block.component)
    .flatMap(check => check.problems(block).map(finding => extensionProblem(check, `the component “${check.component}”`, finding))))
}

function byPlace(a: Pick<TextPlace, 'line' | 'column'>, b: Pick<TextPlace, 'line' | 'column'>): number {
  return a.line - b.line || a.column - b.column
}

/**
 * The problems found in the text of a deck alone, those of the block checks of
 * the extensions included, in the order of the text. An HTML comment holds none,
 * except a text too slow to read, and hides none of the frontmatter.
 */
export function checkDeck(raw: string): DeckProblem[] {
  const unknown = writtenComponentNames(raw).filter(name => !deckComponentNamed(name))
  const written: DeckProblem[] = [
    ...iconsOutsideTheme(raw).map(icon => ({ ...icon, check: 'icon-outside-theme' as const, severity: TEXT_SEVERITIES['icon-outside-theme'] })),
    ...malformedAttributeMentions(raw).map(mention => ({ ...mention, check: 'malformed' as const, severity: TEXT_SEVERITIES.malformed })),
    ...componentAttributeIssues(raw).map(issue => ({ ...issue, check: 'component-attribute' as const, severity: TEXT_SEVERITIES['component-attribute'] })),
    ...unclosedBlocks(raw).map(block => ({ ...block, check: 'unclosed' as const, severity: TEXT_SEVERITIES.unclosed })),
    ...blocksInItems(raw).map(block => ({ ...block, check: 'block-in-item' as const, severity: TEXT_SEVERITIES['block-in-item'] })),
    // The slide drops a refused element or attribute, but a line read alone may show one that is code or a title: it blocks no publication.
    ...[...attributeMentions(raw), ...refusedMarkupMentions(raw)].map(mention => ({ ...mention, check: 'refused' as const, severity: mention.reason === 'element' || mention.reason === 'attribute' ? 'warning' as const : TEXT_SEVERITIES.refused })),
    ...layoutMentions(raw).map(mention => ({ ...mention, check: 'layout' as const, severity: LAYOUT_SEVERITIES[mention.kind] })),
    ...legacyMentions(raw).map(mention => ({ ...mention, check: 'legacy' as const, severity: TEXT_SEVERITIES.legacy })),
    ...componentMentions(raw, unknown).map(mention => ({ ...mention, check: 'unknown-component' as const, severity: TEXT_SEVERITIES['unknown-component'] })),
  ]
  const problems = [
    ...frontmatterProblems(raw).map(problem => ({ ...problem, check: 'frontmatter' as const, severity: TEXT_SEVERITIES.frontmatter })),
    ...unknownThemes(raw).map(theme => ({ ...theme, check: 'unknown-theme' as const, severity: TEXT_SEVERITIES['unknown-theme'] })),
    ...outsideComments(raw, written),
    ...slowParagraphs(raw).map(place => ({ ...place, check: 'too-many-brackets' as const, severity: TEXT_SEVERITIES['too-many-brackets'] })),
    ...longTables(raw).map(place => ({ ...place, check: 'too-many-table-cells' as const, severity: TEXT_SEVERITIES['too-many-table-cells'] })),
    ...blockProblems(raw),
  ]
  return problems.sort(byPlace)
}

/** What a check of an extension asks for a deck: the references of its scheme, the addresses to read, and the frontmatter. */
export interface DeckCheckRequest {
  check: DeckCheck
  references: PlacedMediaReference[]
  addresses: readonly string[]
  meta: DeckMetadata
}

/** The requests of the registered checks that find references of their scheme in the text of a deck. */
export function deckCheckRequests(raw: string): DeckCheckRequest[] {
  const references = mediaReferences(raw)
  const meta = splitFrontmatter(raw).data
  return deckChecks().flatMap((check) => {
    const own = references.filter(reference => reference.scheme === check.scheme)
    return own.length ? [{ check, references: own, addresses: check.addresses(own, meta), meta }] : []
  })
}

/**
 * The problems the checks find in what the command line read at their
 * addresses, each with the severity its check gives its code, in the order of
 * the text. A code its check does not declare throws.
 */
export function deckCheckProblems(requests: readonly DeckCheckRequest[], reads: ReadonlyMap<string, AddressRead>): DeckProblem[] {
  const problems = requests.flatMap(({ check, references, meta }) => check.problems(references, reads, meta)
    .map(finding => extensionProblem(check, `the media scheme “${check.scheme}”`, finding)))
  return problems.sort(byPlace)
}

/**
 * What the command line read of the file of a local image source: absent,
 * outside the folder of the deck, unreadable (not a file, or a file it has no
 * right to read), or its weight and the accepted type its bytes show.
 */
export type LocalImageFact
  = | { state: 'missing' }
    | { state: 'outside' }
    | { state: 'unreadable' }
    | { state: 'read', bytes: number, type?: ImageType }

/**
 * The problems of the image sources of a deck, from the facts the command line
 * read for each local source, by its path (`classifyImageSource`). An image in
 * an HTML comment has none: the deck does not show it.
 */
export function checkDeckFiles(raw: string, facts: ReadonlyMap<string, LocalImageFact>): DeckProblem[] {
  const problems: DeckProblem[] = []
  for (const { value, source, placed, line, column, length, commented } of deckImageSources(raw)) {
    if (commented)
      continue
    const place = { value, line, column, length }
    if (source.kind === 'other') {
      problems.push({ ...place, check: 'image-source-other', severity: 'warning' })
      continue
    }
    if (source.kind !== 'local')
      continue
    if (!placed)
      problems.push({ ...place, check: 'image-unplaced', severity: 'error' })
    const fact = facts.get(source.path)
    if (fact?.state === 'missing')
      problems.push({ ...place, check: 'image-missing', severity: 'error' })
    else if (fact?.state === 'outside')
      problems.push({ ...place, check: 'image-outside-deck', severity: 'error' })
    else if (fact?.state === 'unreadable')
      problems.push({ ...place, check: 'image-unreadable', severity: 'error' })
    else if (fact && fact.bytes > MAX_MEDIA_BYTES)
      problems.push({ ...place, check: 'image-too-large', severity: 'error', bytes: fact.bytes })
    else if (fact && !fact.type)
      problems.push({ ...place, check: 'image-type', severity: 'error' })
  }
  for (const path of outsideComments(raw, unreadImagePaths(raw), { html: true }))
    problems.push({ ...path, check: 'image-unread', severity: 'warning' })
  return problems.sort(byPlace)
}

/** The check that reports each refusal of `prepareDeckWrite` about a text. */
const WRITE_REFUSAL_CHECKS = {
  'empty': 'deck-empty',
  'too-long': 'deck-too-long',
  'null-character': 'deck-null-character',
} as const satisfies Record<Exclude<DeckWriteRefusal, 'slug'>, DeckProblem['check']>

function firstNullCharacter(text: string): Place {
  const before = text.slice(0, text.indexOf('\0')).split('\n')
  return { line: before.length, column: before.at(-1)!.length, length: 1 }
}

/**
 * The problems of the text the command line sends to an instance: the
 * relative paths of images it keeps, outside those `image-unread` reports on
 * the same line and the places `withImageSources` gives in `left`, whose
 * sources `checkDeckFiles` reports, and outside the HTML comments; and the refusals of `prepareDeckWrite`
 * but that of the slug, which `push` checks itself.
 */
export function checkDeckWrite(sent: string, { slug, left = [] }: { slug: string, left?: readonly TextPlace[] }): DeckProblem[] {
  const firstLine = { line: 1, column: 0, length: sent.split('\n')[0]!.replace(/\r$/, '').length }
  const problems: DeckProblem[] = []
  const reported = [...unreadImagePaths(sent), ...left]
  for (const path of outsideComments(sent, leftImagePaths(sent), { html: true })) {
    if (!reported.some(other => other.line === path.line && other.column <= path.column && path.column < other.column + other.length))
      problems.push({ ...path, check: 'image-not-replaced', severity: 'warning' })
  }
  try {
    prepareDeckWrite({ slug: isDeckSlug(slug) ? slug : 'deck', raw: sent })
  }
  catch (error) {
    if (!(error instanceof DeckWriteError))
      throw error
    if (error.reason !== 'slug')
      problems.push({ ...(error.reason === 'null-character' ? firstNullCharacter(sent) : firstLine), check: WRITE_REFUSAL_CHECKS[error.reason], severity: 'error' })
  }
  return problems.sort(byPlace)
}
