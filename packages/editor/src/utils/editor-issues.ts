import type { AttributeMention, ComponentAttributeIssue, ComponentMention, DeckProblem, FrontmatterProblem, LayoutMention, LegacyMention } from '@vignettes/core/deck'
import type { Translate } from '../config/editor-reference'
import type { LineProblem, ProblemFix, Severity } from './editor-problems'
import type { RenderFailureMention } from './render-failures'
import { DECK_FILE_CHECKS, deckComponentNamed, layoutValueProposal, LEGACY_FORMS, legacyMentions, PARAGRAPH_BRACKET_LIMIT, splitFrontmatter, TABLE_CELL_LIMIT } from '@vignettes/core/deck'
import { DOCS_SECTIONS } from '../config/editor-reference'
import { refusedValueMessage } from './editor-frontmatter'
import { interfaceText } from './interface-text'

/**
 * The problems the editor lists under the preview, from what the parse of the
 * preview and the frontmatter guide find: each with its message, its short
 * text and its severity, the most severe first.
 */

export interface PreviewFindings {
  /** The first slide whose content reaches below it, placed on its first line. */
  overflow: { line: number, slide: number } | null
  brokenImages: readonly { src: string, line: number, column: number, length: number }[]
  /** The frontmatter guide marks these in the source pane already. */
  frontmatter: readonly (LineProblem & { short: string })[]
  unknown: readonly ComponentMention[]
  /** What `checkDeck` finds in the text. */
  deck: readonly DeckProblem[]
  /** The components that threw while the preview rendered them. */
  rendering: readonly RenderFailureMention[]
}

export interface EditorIssue extends LineProblem {
  short: string
  /** The source pane marks it already. */
  marked: boolean
}

const ATTRIBUTE_MESSAGES: Record<AttributeMention['reason'], { short: string, message: string }> = {
  url: { short: 'editor.diagnostics.refusedUrlShort', message: 'editor.diagnostics.refusedUrl' },
  binding: { short: 'editor.diagnostics.refusedBindingShort', message: 'editor.diagnostics.refusedBinding' },
  http: { short: 'editor.diagnostics.refusedEmbedShort', message: 'editor.diagnostics.refusedEmbed' },
  attribute: { short: 'editor.diagnostics.refusedBindingShort', message: 'editor.diagnostics.refusedAttribute' },
  element: { short: 'editor.diagnostics.refusedElementShort', message: 'editor.diagnostics.refusedElement' },
}

const COMPONENT_ATTRIBUTE_MESSAGES: Record<ComponentAttributeIssue['kind'], string> = {
  'unknown': 'attributeUnknown',
  'false-text': 'attributeFalseText',
  'no-value': 'attributeNoValue',
  'unknown-scheme': 'attributeUnknownScheme',
  'missing': 'attributeMissing',
  'duplicate': 'attributeDuplicate',
}

const LAYOUT_MESSAGES: Record<Exclude<LayoutMention['kind'], 'invalid-value'>, string> = {
  'unknown-attribute': 'editor.diagnostics.layoutUnknownAttribute',
  'missing-source': 'editor.diagnostics.layoutMissingSource',
  'unused': 'editor.diagnostics.layoutUnused',
  'behind-needs-image': 'editor.diagnostics.layoutBehindNeedsImage',
  'unknown-scheme': 'editor.diagnostics.layoutUnknownScheme',
}

/** The messages of a value that `:layout` refuses, with the values the attribute takes or an example. */
function layoutValueMessages({ line, attribute: name }: LayoutMention, t: Translate): { short: string, message: string } {
  const proposal = layoutValueProposal(name)
  if ('example' in proposal) {
    return {
      short: t('editor.diagnostics.layoutInvalidTextShort', { line, name }),
      message: t('editor.diagnostics.layoutInvalidText', { name, example: proposal.example }),
    }
  }
  const values = proposal.values.join(', ')
  return {
    short: t('editor.diagnostics.layoutInvalidValueShort', { line, name, values }),
    message: t('editor.diagnostics.layoutInvalidValue', { name, values }),
  }
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 }

/**
 * An error of the frontmatter that blocks a publication and that the guide of
 * the frontmatter leaves out: a missing frontmatter or title, a key without a
 * value, a refused value of a nested key. `data` is the frontmatter as read.
 */
function frontmatterIssue(problem: FrontmatterProblem, data: Record<string, unknown>, t: Translate): Omit<EditorIssue, 'marked'> {
  const place = { line: problem.line, column: problem.column, length: problem.length, severity: 'error' as const }
  if (problem.reason === 'no-title')
    return { ...place, short: t('editor.frontmatter.missingTitleShort', { line: problem.line }), message: t('editor.frontmatter.missingTitle') }
  if (!problem.key)
    return { ...place, short: t('editor.frontmatter.invalidYamlShort', { line: problem.line }), message: t('editor.frontmatter.invalidYaml') }
  const value = problem.key.split('.').reduce<unknown>((parent, key) => (parent as Record<string, unknown> | null)?.[key], data)
  if (problem.reason === 'value' && value == null)
    return { ...place, short: t('editor.frontmatter.emptyValueShort', { line: problem.line, key: problem.key }), message: t('editor.frontmatter.emptyValue', { key: problem.key }) }
  return { ...place, short: t('editor.frontmatter.invalidValueShort', { line: problem.line, key: problem.key }), message: refusedValueMessage(problem, t) }
}

/**
 * The problems of `checkDeck` that the frontmatter guide and the preview find
 * themselves, and those of the files of a deck, which the command line finds.
 */
const EDITOR_CHECKS = ['frontmatter', 'unknown-component', 'unknown-theme', ...DECK_FILE_CHECKS] as const

type ListedDeckProblem = Exclude<DeckProblem, { check: typeof EDITOR_CHECKS[number] }>

function isListed(problem: DeckProblem): problem is ListedDeckProblem {
  return !(EDITOR_CHECKS as readonly string[]).includes(problem.check)
}

/** The conversion of the legacy form written on the line of `from`, read from the text as it stands. */
function legacyFix(mention: LegacyMention, t: Translate): ProblemFix | undefined {
  if (!mention.changes.length)
    return undefined
  return {
    label: t('editor.convert'),
    change: (state, from) => {
      const line = state.doc.lineAt(from).number
      const current = legacyMentions(state.doc.toString()).find(found => found.form === mention.form && found.line === line)
      return current?.changes.length ? { changes: current.changes } : undefined
    },
  }
}

/** The place, the texts and the conversion of a problem that `checkDeck` finds. */
function deckIssue(problem: ListedDeckProblem, t: Translate, lang: string, docsUrl: (docs?: string) => string | undefined): Omit<EditorIssue, 'severity' | 'marked'> {
  const place = { line: problem.line, column: problem.column, length: problem.length }
  switch (problem.check) {
    case 'malformed':
      return {
        ...place,
        short: t('editor.diagnostics.malformedAttributesShort', { line: problem.line, name: problem.name }),
        message: t(`editor.diagnostics.malformedAttributes.${problem.reason}`, { name: problem.name }),
      }
    case 'component-attribute':
      return {
        ...place,
        short: t(`editor.diagnostics.${COMPONENT_ATTRIBUTE_MESSAGES[problem.kind]}Short`, { line: problem.line, name: problem.name }),
        message: t(`editor.diagnostics.${COMPONENT_ATTRIBUTE_MESSAGES[problem.kind]}`, { name: problem.name, component: problem.component }),
      }
    case 'unclosed':
      return {
        ...place,
        short: t('editor.diagnostics.unclosedBlockShort', { line: problem.line, name: problem.name, colons: problem.colons }),
        message: t('editor.diagnostics.unclosedBlock', { name: problem.name, colons: problem.colons }),
      }
    case 'block-in-item':
      return {
        ...place,
        short: t('editor.diagnostics.blockInItemShort', { line: problem.line }),
        message: t('editor.diagnostics.blockInItem', { name: problem.name, colons: problem.colons }),
      }
    case 'icon-outside-theme':
      return {
        ...place,
        short: t('editor.diagnostics.iconOutsideThemeShort', { line: problem.line, icon: problem.icon }),
        message: problem.collection
          ? t('editor.diagnostics.iconOutsideTheme', { collection: problem.collection, theme: problem.theme })
          : t('editor.diagnostics.iconWithoutCollection', { icon: problem.icon, theme: problem.theme }),
      }
    case 'too-many-brackets':
      return {
        ...place,
        short: t('editor.diagnostics.tooManyBracketsShort', { line: problem.line }),
        message: t('editor.diagnostics.tooManyBrackets', { limit: PARAGRAPH_BRACKET_LIMIT.toLocaleString(lang) }),
      }
    case 'too-many-table-cells':
      return {
        ...place,
        short: t('editor.diagnostics.tooManyTableCellsShort', { line: problem.line }),
        message: t('editor.diagnostics.tooManyTableCells', { limit: TABLE_CELL_LIMIT.toLocaleString(lang) }),
      }
    case 'refused':
      return {
        ...place,
        short: t(ATTRIBUTE_MESSAGES[problem.reason].short, { line: problem.line, name: problem.name }),
        message: t(ATTRIBUTE_MESSAGES[problem.reason].message, { name: problem.name }),
        docs: docsUrl(DOCS_SECTIONS.refusedAttribute),
      }
    case 'layout':
      if (problem.kind === 'invalid-value')
        return { ...place, ...layoutValueMessages(problem, t), docs: docsUrl(DOCS_SECTIONS.layout) }
      return {
        ...place,
        short: t(`${LAYOUT_MESSAGES[problem.kind]}Short`, { line: problem.line, name: problem.attribute }),
        message: t(LAYOUT_MESSAGES[problem.kind], { name: problem.attribute }),
        docs: docsUrl(DOCS_SECTIONS.layout),
      }
    case 'legacy': {
      const form = LEGACY_FORMS[problem.form]
      return {
        ...place,
        short: t('editor.diagnostics.legacyShort', { line: problem.line, name: form.written }),
        message: t('editor.diagnostics.legacyUntil', {
          description: interfaceText(form.description, lang),
          // Read as a local day, so that the date stays the same day west of UTC.
          date: new Date(`${form.readUntil}T00:00`).toLocaleDateString(lang, { dateStyle: 'long' }),
        }),
        fix: legacyFix(problem, t),
      }
    }
    case 'extension': {
      const message = interfaceText(problem.message, lang)
      return { ...place, short: message, message }
    }
  }
}

export function editorIssues(raw: string, findings: PreviewFindings, t: Translate, lang: string, docsUrl: (docs?: string) => string | undefined): EditorIssue[] {
  const { overflow } = findings
  const frontmatterData = splitFrontmatter(raw).data as Record<string, unknown>
  const issues: EditorIssue[] = [
    ...(overflow
      ? [{
          line: overflow.line,
          column: 0,
          length: raw.split('\n')[overflow.line - 1]?.length ?? 0,
          short: t('editor.diagnostics.overflowShort', { slide: overflow.slide }),
          message: t('editor.diagnostics.overflow', { slide: overflow.slide }),
          severity: 'warning' as const,
          marked: false,
        }]
      : []),
    ...findings.brokenImages.map(image => ({
      line: image.line,
      column: image.column,
      length: image.length,
      short: t('editor.diagnostics.imageMissingShort', { line: image.line }),
      message: t('editor.diagnostics.imageMissing', { src: image.src }),
      severity: 'error' as const,
      marked: false,
    })),
    ...findings.frontmatter.map(problem => ({ ...problem, marked: true })),
    // Each error that blocks a publication shows, those the guide leaves out included.
    ...findings.deck
      .filter((problem): problem is Extract<DeckProblem, { check: 'frontmatter' }> => problem.check === 'frontmatter' && problem.severity === 'error')
      .filter(problem => !findings.frontmatter.some(shown => shown.severity === 'error' && shown.line === problem.line))
      .map(problem => ({ ...frontmatterIssue(problem, frontmatterData, t), marked: false })),
    // A directive whose attributes cannot be read shows as unknown too: one message is enough.
    ...findings.unknown.filter(mention => !findings.deck.some(bad => bad.check === 'malformed' && bad.line === mention.line && bad.name === mention.name)).map(mention => ({
      ...mention,
      short: t('editor.diagnostics.unknownComponentShort', { line: mention.line, name: mention.name }),
      message: t('editor.diagnostics.unknownComponent', { name: mention.name }),
      docs: docsUrl(DOCS_SECTIONS.unknownComponent),
      severity: 'warning' as const,
      marked: false,
    })),
    ...findings.deck.filter(isListed).map(problem => ({ ...deckIssue(problem, t, lang, docsUrl), severity: problem.severity, marked: false })),
    ...findings.rendering.map(failure => ({
      line: failure.line,
      column: failure.column,
      length: failure.length,
      short: t('editor.diagnostics.renderFailedShort', { line: failure.line, name: failure.name }),
      message: t('editor.diagnostics.renderFailed', { name: failure.name }),
      docs: docsUrl(deckComponentNamed(failure.name)?.docs ?? DOCS_SECTIONS.components),
      severity: 'error' as const,
      marked: false,
    })),
  ]
  return issues.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.line - b.line || a.column - b.column)
}
