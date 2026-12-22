/* eslint-disable no-template-curly-in-string -- `${…}` is the CodeMirror snippet placeholder syntax, not an unbuilt template literal */
import type { ComponentExample, DeckComponent, DeckComponentGroup, LocalizedText, SymbolKind } from '@vignettes/core/deck'
import type { SlideTemplateKey } from '../events'
import { annotationSource, attributedDirective, componentGroups, DECK_ANNOTATIONS, DECK_COMPONENT_GROUPS, DeckBrandSchema, deckComponentNamed, deckComponents, exampleOpening, exampleSource, headerKeys, inLanguage, ParserIdSchema, PLACEHOLDER_IMAGE } from '@vignettes/core/deck'
import { CODE_THEMES, DEFAULT_BRAND_ON_DARK, DEFAULT_BRAND_SLIDES, DEFAULT_SLIDE_HEIGHT, DEFAULT_SLIDE_WIDTH } from '@vignettes/core/render'
import { PUBLICATION_STATUSES } from '@vignettes/core/status'
import { knownThemes } from '@vignettes/core/theme'

/**
 * Declarative authoring reference for the writer: one dataset feeding the
 * autocompletion, the toolbar "Insérer" menu and the help panel. The components
 * and the annotations come from `@vignettes/core/deck`, with the example and the
 * description each declaration carries. The other labels and descriptions are
 * message keys of the `reference` locale file, and follow the engine contracts
 * (packages/core/src/deck/schema.ts): extend those first, then here.
 *
 * Snippet placeholders use the CodeMirror snippet syntax: `${label}`.
 */

export interface Translate {
  (key: string): string
  (key: string, plural: number): string
  (key: string, named: Record<string, unknown>): string
}

/** Whether the interface has a message under a key, as `te` of vue-i18n tells. */
export type HasMessage = (key: string) => boolean

/** A component or an annotation, with its texts in the interface language. */
export interface DirectiveEntry {
  /** The name of the component or the tag of the annotation: `Quote`, `pretitle`. */
  name: string
  /** The deck syntax that opens it: `::Quote`, `:::Columns`, `:pretitle`. */
  syntax: string
  /** Its name in the interface. */
  label: string
  description: string
  group?: string
  /** Its icon, or the icon of its group. */
  icon: string
  /** Its section on the documentation site, read by `docsAddress`. */
  docs?: string
  /** The names of its attributes. */
  attributes?: readonly string[]
}

/** The icon of an entry that declares none, in a group of the core. */
const GROUP_ICONS: Record<DeckComponentGroup | 'other', string> = {
  text: 'i-lucide-type',
  media: 'i-lucide-image',
  diagram: 'i-lucide-network',
  slide: 'i-lucide-presentation',
  other: 'i-lucide-shapes',
}

/** An insertable component or annotation. */
export interface ReferenceEntry extends DirectiveEntry {
  snippet: string
}

/** The frame of the sketch of a slide, in the 16:9 ratio of the slides. */
export const SKETCH_FRAME = { width: 96, height: 54 } as const

/** A rectangle of the sketch of a slide, in `SKETCH_FRAME`. */
export interface SketchShape {
  x: number
  y: number
  width: number
  height: number
  /** A title or a text line, a media, a background over the whole slide, or a card of the slide's color. */
  kind: 'title' | 'text' | 'media' | 'band' | 'card'
}

export interface SlideTemplate {
  /** Its name in the events of the editor. */
  key: SlideTemplateKey
  labelKey: string
  descriptionKey: string
  /** The shapes of its sketch in the slide menu. */
  sketch: readonly SketchShape[]
  snippet: LocalizedText
  /** A section slide, whose `##` heading stays in both parsers. */
  section?: boolean
}

export interface FrontmatterKey {
  key: string
  /** Message key of the description, for a key of the core. */
  descriptionKey?: string
  /** The description in each language, for a key that an extension declares. */
  description?: LocalizedText
  /** Closed set of completable values, when the key has one. */
  values?: readonly string[]
  /** The value that applies when the key is absent. */
  default?: string
  /** Message key of the words that describe the default, when it has no value to show. */
  defaultKey?: string
  /** A text per interface language when the snippet has words to translate. */
  snippet: string | LocalizedText
  /** Keys nested under this one. */
  children?: readonly FrontmatterKey[]
  /** Left out of the help panel. */
  advanced?: boolean
}

const BOOLEAN = ['true', 'false'] as const

/** Reveal.js options a deck commonly sets, nested under `reveal:`. */
const REVEAL_KEYS: readonly FrontmatterKey[] = [
  { key: 'width', descriptionKey: 'reference.frontmatter.reveal.width', default: String(DEFAULT_SLIDE_WIDTH), snippet: 'width: 1280' },
  { key: 'height', descriptionKey: 'reference.frontmatter.reveal.height', default: String(DEFAULT_SLIDE_HEIGHT), snippet: 'height: 720' },
  { key: 'margin', descriptionKey: 'reference.frontmatter.reveal.margin', default: '0.1', snippet: 'margin: ${0.04}' },
  { key: 'slideNumber', descriptionKey: 'reference.frontmatter.reveal.slideNumber', values: ['"c/t"', '"h.v"', '"c"', 'true', 'false'], default: '"c/t"', snippet: 'slideNumber: ${false}' },
  { key: 'transition', descriptionKey: 'reference.frontmatter.reveal.transition', values: ['slide', 'fade', 'none', 'convex', 'concave', 'zoom'], default: 'slide', snippet: 'transition: ${fade}' },
  { key: 'controls', descriptionKey: 'reference.frontmatter.reveal.controls', values: BOOLEAN, default: 'true', snippet: 'controls: ${false}' },
  { key: 'progress', descriptionKey: 'reference.frontmatter.reveal.progress', values: BOOLEAN, default: 'true', snippet: 'progress: ${false}' },
  { key: 'fragments', descriptionKey: 'reference.frontmatter.reveal.fragments', values: BOOLEAN, default: 'true', snippet: 'fragments: ${false}' },
  { key: 'fragmentInURL', descriptionKey: 'reference.frontmatter.reveal.fragmentInURL', values: BOOLEAN, default: 'false', snippet: 'fragmentInURL: ${true}' },
  { key: 'loop', descriptionKey: 'reference.frontmatter.reveal.loop', values: BOOLEAN, default: 'false', snippet: 'loop: ${true}' },
  { key: 'navigationMode', descriptionKey: 'reference.frontmatter.reveal.navigationMode', values: ['default', 'linear', 'grid'], default: 'default', snippet: 'navigationMode: ${linear}' },
  { key: 'autoSlide', descriptionKey: 'reference.frontmatter.reveal.autoSlide', default: '0', snippet: 'autoSlide: 5000' },
  { key: 'showNotes', descriptionKey: 'reference.frontmatter.reveal.showNotes', values: BOOLEAN, default: 'false', snippet: 'showNotes: ${true}' },
  { key: 'pdfMaxPagesPerSlide', descriptionKey: 'reference.frontmatter.reveal.pdfMaxPagesPerSlide', snippet: 'pdfMaxPagesPerSlide: 1' },
  { key: 'pdfSeparateFragments', descriptionKey: 'reference.frontmatter.reveal.pdfSeparateFragments', values: BOOLEAN, default: 'true', snippet: 'pdfSeparateFragments: ${false}' },
]

/** Background images per slide role, nested under `backgrounds:`. */
const BACKGROUND_KEYS: readonly FrontmatterKey[] = [
  { key: 'h1', descriptionKey: 'reference.frontmatter.backgrounds.h1', snippet: 'h1: ${/backgrounds/title.svg}' },
  { key: 'h2', descriptionKey: 'reference.frontmatter.backgrounds.h2', snippet: 'h2: ${/backgrounds/section.svg}' },
  { key: 'h3', descriptionKey: 'reference.frontmatter.backgrounds.h3', snippet: 'h3: ${/backgrounds/subsection.svg}' },
  { key: 'default', descriptionKey: 'reference.frontmatter.backgrounds.default', snippet: 'default: ${/backgrounds/default.svg}' },
]

/** The bloc marque of the French state, nested under `brand:`. */
const BRAND_KEYS: readonly FrontmatterKey[] = [
  { key: 'ministry', descriptionKey: 'reference.frontmatter.brand.ministry', snippet: 'ministry: [${Ministère}, ${de l\'Intérieur}]' },
  { key: 'operator', descriptionKey: 'reference.frontmatter.brand.operator', snippet: 'operator: ${/images/operateur.svg}' },
  { key: 'operatorAlt', descriptionKey: 'reference.frontmatter.brand.operatorAlt', snippet: { fr: 'operatorAlt: ${Nom de l\'opérateur}', en: 'operatorAlt: ${Operator name}' } },
  { key: 'slides', descriptionKey: 'reference.frontmatter.brand.slides', values: DeckBrandSchema.shape.slides.unwrap().options, default: DEFAULT_BRAND_SLIDES, snippet: 'slides: ${all}' },
  { key: 'onDark', descriptionKey: 'reference.frontmatter.brand.onDark', values: DeckBrandSchema.shape.onDark.unwrap().options, default: DEFAULT_BRAND_ON_DARK, snippet: 'onDark: ${color}' },
]

/** How the text is read, nested under `syntax:`. */
const SYNTAX_KEYS: readonly FrontmatterKey[] = [
  { key: 'split', descriptionKey: 'reference.frontmatter.syntax.split', values: ParserIdSchema.options, default: 'separator', snippet: 'split: ${heading}' },
]

/** Code theme properties, nested under `code:`; a name alone also works (`code: sombre`). */
const CODE_KEYS: readonly FrontmatterKey[] = [
  { key: 'theme', descriptionKey: 'reference.frontmatter.code.theme', values: Object.keys(CODE_THEMES), snippet: 'theme: ${sombre}' },
  { key: 'background', descriptionKey: 'reference.frontmatter.code.background', snippet: 'background: "${#161616}"' },
  { key: 'border', descriptionKey: 'reference.frontmatter.code.border', snippet: 'border: "${1px solid #DDDDDD}"' },
  { key: 'text', descriptionKey: 'reference.frontmatter.code.text', snippet: 'text: "${#F5F5FE}"' },
  { key: 'key', descriptionKey: 'reference.frontmatter.code.key', snippet: 'key: "${#F5F5FE}"' },
  { key: 'string', descriptionKey: 'reference.frontmatter.code.string', snippet: 'string: "${#FFCA00}"' },
  { key: 'literal', descriptionKey: 'reference.frontmatter.code.literal', snippet: 'literal: "${#6FE49D}"' },
  { key: 'keyword', descriptionKey: 'reference.frontmatter.code.keyword', snippet: 'keyword: "${#FF8D7E}"' },
  { key: 'function', descriptionKey: 'reference.frontmatter.code.function', snippet: 'function: "${#A1A1F8}"' },
  { key: 'comment', descriptionKey: 'reference.frontmatter.code.comment', snippet: 'comment: "${#A6A6A6}"' },
  { key: 'punctuation', descriptionKey: 'reference.frontmatter.code.punctuation', snippet: 'punctuation: "${#C1C1C1}"' },
  { key: 'keyWeight', descriptionKey: 'reference.frontmatter.code.keyWeight', values: ['400', '500', '600', '700'], snippet: 'keyWeight: 700' },
  { key: 'size', descriptionKey: 'reference.frontmatter.code.size', snippet: 'size: 13' },
  { key: 'dim', descriptionKey: 'reference.frontmatter.code.dim', default: '0.4', snippet: 'dim: ${0.72}' },
  { key: 'activeBackground', descriptionKey: 'reference.frontmatter.code.activeBackground', snippet: 'activeBackground: "${#E3E3FD}"' },
  { key: 'activeBar', descriptionKey: 'reference.frontmatter.code.activeBar', snippet: 'activeBar: "${#000091}"' },
]

const CORE_FRONTMATTER_KEYS: readonly FrontmatterKey[] = [
  { key: 'title', descriptionKey: 'reference.frontmatter.root.title', defaultKey: 'reference.frontmatter.root.titleDefault', snippet: { fr: 'title: "${Titre}"', en: 'title: "${Title}"' } },
  { key: 'theme', descriptionKey: 'reference.frontmatter.root.theme', values: knownThemes(), snippet: 'theme: ${dsfr}' },
  { key: 'lang', descriptionKey: 'reference.frontmatter.root.lang', values: ['fr', 'en'], default: 'fr', snippet: 'lang: ${fr}' },
  { key: 'project', descriptionKey: 'reference.frontmatter.root.project', snippet: { fr: 'project: ${slug-du-dossier}', en: 'project: ${folder-slug}' } },
  { key: 'status', descriptionKey: 'reference.frontmatter.root.status', values: PUBLICATION_STATUSES, default: 'private', snippet: 'status: ${private}' },
  { key: 'backgrounds', descriptionKey: 'reference.frontmatter.root.backgrounds', snippet: 'backgrounds:\n  default: ${/backgrounds/default.svg}', children: BACKGROUND_KEYS },
  { key: 'brand', descriptionKey: 'reference.frontmatter.root.brand', snippet: 'brand:\n  ministry: [${Ministère}, ${de l\'Intérieur}]', children: BRAND_KEYS },
  { key: 'code', descriptionKey: 'reference.frontmatter.root.code', values: Object.keys(CODE_THEMES), snippet: 'code: ${sombre}', children: CODE_KEYS },
  { key: 'reveal', descriptionKey: 'reference.frontmatter.root.reveal', snippet: 'reveal:\n  width: 1280\n  height: 720', children: REVEAL_KEYS },
  { key: 'syntax', descriptionKey: 'reference.frontmatter.root.syntax', snippet: 'syntax:\n  split: ${heading}', children: SYNTAX_KEYS, advanced: true },
  { key: 'accessPassword', descriptionKey: 'reference.frontmatter.root.accessPassword', snippet: { fr: 'accessPassword: ${motdepasse}', en: 'accessPassword: ${password}' } },
]

/**
 * The keys of the frontmatter: those of the core, with the keys that the
 * registered extensions declare before `backgrounds`.
 */
export function frontmatterKeys(): readonly FrontmatterKey[] {
  const declared = [...headerKeys()].map(([key, header]) => ({ key, description: header.description, snippet: `${key}: \${}` }))
  const at = CORE_FRONTMATTER_KEYS.findIndex(field => field.key === 'backgrounds')
  return [...CORE_FRONTMATTER_KEYS.slice(0, at), ...declared, ...CORE_FRONTMATTER_KEYS.slice(at)]
}

/** The description of a key of the frontmatter in the language of the editor. */
export function frontmatterKeyDescription(field: FrontmatterKey, t: Translate, lang: string): string {
  return field.description ? inLanguage(field.description, lang) : t(field.descriptionKey ?? '')
}

/** The icon of a component that declares none. */
function groupIcon(group?: string): string {
  return componentGroups().find(declared => declared.name === group)?.icon ?? GROUP_ICONS[DECK_COMPONENT_GROUPS.find(name => name === group) ?? 'other']
}

/** A component with its texts in the interface language, written with `syntax`; its name stands for a missing label. */
function componentEntry(component: DeckComponent, syntax: string, lang: string): DirectiveEntry {
  return {
    name: component.name,
    syntax,
    label: inLanguage(component.label, lang) || component.name,
    description: inLanguage(component.description, lang),
    group: component.group,
    icon: component.icon ?? groupIcon(component.group),
    docs: component.docs,
    attributes: component.attributes?.map(attribute => attribute.name),
  }
}

/** An attribute of a component, with its description in the interface language. */
export interface ComponentAttributeEntry {
  name: string
  values?: readonly string[]
  boolean?: boolean
  default?: string
  symbol?: SymbolKind
  description: string
}

/** The attributes of the component or the annotation a deck names `tag`, none when it declares none. */
export function componentAttributeEntries(tag: string, lang: string): ComponentAttributeEntry[] | undefined {
  return attributedDirective(tag)?.attributes?.map(attribute => ({ ...attribute, description: inLanguage(attribute.description, lang) }))
}

/**
 * The components a deck can use, read from the registry the renderer reads, so
 * a component an extension package or the application registers is offered
 * with its own example and description.
 */
export function componentEntries(lang: string): ReferenceEntry[] {
  return insertable(deckComponents().filter(component => !component.parent), lang)
}

/** The components written inside the component a deck names `parent`, none when it has none. */
export function childEntries(parent: string, lang: string): ReferenceEntry[] {
  const name = deckComponentNamed(parent)?.name
  return name ? insertable(deckComponents().filter(component => component.parent === name), lang) : []
}

function insertable(components: readonly DeckComponent[], lang: string): ReferenceEntry[] {
  return components
    .filter((component): component is DeckComponent & { example: ComponentExample } => Boolean(component.example))
    .map(component => ({
      ...componentEntry(component, exampleOpening(component.name, component.example), lang),
      snippet: exampleSource(component.name, component.example, lang),
    }))
}

/** The `:tag{…}` annotations the parser lifts out of the slide body. */
export function annotationEntries(lang: string): ReferenceEntry[] {
  return DECK_ANNOTATIONS.map(annotation => ({
    name: annotation.tag,
    syntax: `:${annotation.tag}`,
    label: inLanguage(annotation.label, lang),
    description: inLanguage(annotation.description, lang),
    group: 'slide',
    icon: annotation.icon ?? GROUP_ICONS.slide,
    docs: annotation.docs,
    snippet: annotationSource(annotation.tag, annotation.example, lang),
  }))
}

/** The groups of an editor's menus: those of the core, each followed by those the extensions place after it, then the components outside every group. */
export function groupedEntries(t: Translate, lang: string): { group: string, label: string, entries: ReferenceEntry[] }[] {
  const groups = DECK_COMPONENT_GROUPS.flatMap(group => [
    { group: group as string, label: t(`reference.groups.${group}`) },
    ...componentGroups().filter(({ after }) => after === group).map(({ name, label }) => ({ group: name, label: inLanguage(label, lang) })),
  ])
  const names = new Set(groups.map(({ group }) => group))
  const entries = [...componentEntries(lang), ...annotationEntries(lang)]
  return [
    ...groups.map(group => ({ ...group, entries: entries.filter(entry => entry.group === group.group) })),
    { group: 'other', label: t('reference.groups.other'), entries: entries.filter(entry => !entry.group || !names.has(entry.group)) },
  ].filter(({ entries }) => entries.length)
}

/**
 * The component or the annotation a directive opens, aliases included: a
 * component written inside another (`::Column`) comes with its name and its
 * documentation.
 */
export function directiveEntry(colons: string, name: string, lang: string): DirectiveEntry | undefined {
  if (colons === ':' && DECK_ANNOTATIONS.some(annotation => annotation.tag === name))
    return annotationEntries(lang).find(entry => entry.syntax === `:${name}`)
  const component = deckComponentNamed(name)
  return component && componentEntry(component, `${colons}${name}`, lang)
}

/** Sections of the documentation site the editor points to, read by `docsAddress`. */
export const DOCS_SECTIONS = {
  home: '/',
  frontmatter: '/writing/syntax#frontmatter',
  layout: '/writing/syntax#layouts',
  components: '/writing/components',
  unknownComponent: '/studio/troubleshooting#unknown-component',
  refusedAttribute: '/studio/troubleshooting#refused-address',
} as const

/**
 * The help address of the instance for an interface in `lang`: `{lang}` in
 * `helpUrl` stands for the language of the interface.
 */
export function helpAddress(helpUrl: string, lang: string): string {
  return helpUrl.replaceAll('{lang}', lang)
}

/**
 * The home page of the site that holds the documentation at `/docs`, which
 * presents Vignettes; undefined for a help address of another form.
 */
export function presentationAddress(helpUrl: string, lang: string): string | undefined {
  return /^(.+)\/docs\/?$/.exec(helpAddress(helpUrl, lang))?.[1]
}

/**
 * The address of a documentation section: a path of the documentation site
 * under `helpUrl`, the help address of the instance, or a full address. An
 * instance without a help address shows no link to a path.
 */
export function docsAddress(docs: string | undefined, helpUrl: string, lang: string): string | undefined {
  if (!docs)
    return undefined
  if (/^https?:\/\//.test(docs))
    return docs
  if (!helpUrl)
    return undefined
  const base = helpAddress(helpUrl, lang)
  return new URL(docs.replace(/^\//, ''), base.endsWith('/') ? base : `${base}/`).href
}

export const title = (x: number, y: number, width: number, height = 5): SketchShape => ({ x, y, width, height, kind: 'title' })
export const text = (x: number, y: number, width: number): SketchShape => ({ x, y, width, height: 2.5, kind: 'text' })
const media = (x: number, y: number, width: number, height: number): SketchShape => ({ x, y, width, height, kind: 'media' })
const band: SketchShape = { x: 1, y: 1, width: 94, height: 52, kind: 'band' }
const column = (x: number, width: number, y = 20): SketchShape[] => [text(x, y, width), text(x, y + 6, width * 0.8), text(x, y + 12, width * 0.9)]

/**
 * Whole-slide starters with example texts, inserted from the slide menu of the
 * toolbar, drawn as their sketch. Each leads with `---` and a `##` heading, which
 * `slideTemplateFor` fits to the parser of the deck.
 */
export const SLIDE_TEMPLATES: readonly SlideTemplate[] = [
  {
    key: 'twoColumns',
    labelKey: 'reference.templates.twoColumns.label',
    descriptionKey: 'reference.templates.twoColumns.description',
    sketch: [title(10, 8, 40), ...column(10, 32), ...column(54, 32)],
    snippet: {
      fr: '---\n\n## ${Titre de la diapo}\n\n:::Columns\n::Column\n#### ${Ce qui change}\n${Les démarches se font en ligne, sans pièce justificative.}\n::\n::Column\n#### ${Ce qui reste}\n${Le guichet reçoit toujours sur rendez-vous.}\n::\n:::',
      en: '---\n\n## ${Slide title}\n\n:::Columns\n::Column\n#### ${What changes}\n${The procedures move online, with no supporting document.}\n::\n::Column\n#### ${What stays}\n${The front desk still sees people by appointment.}\n::\n:::',
    },
  },
  {
    key: 'threeColumns',
    labelKey: 'reference.templates.threeColumns.label',
    descriptionKey: 'reference.templates.threeColumns.description',
    sketch: [title(10, 8, 40), ...column(10, 22), ...column(37, 22), ...column(64, 22)],
    snippet: {
      fr: '---\n\n## ${Titre de la diapo}\n\n:::Columns\n::Column\n#### ${Découvrir}\n${Un premier rendez-vous pour comprendre le besoin.}\n::\n::Column\n#### ${Concevoir}\n${Des maquettes testées avec les usagers.}\n::\n::Column\n#### ${Livrer}\n${Une mise en ligne par étapes.}\n::\n:::',
      en: '---\n\n## ${Slide title}\n\n:::Columns\n::Column\n#### ${Discover}\n${A first meeting to understand the need.}\n::\n::Column\n#### ${Design}\n${Mockups tested with users.}\n::\n::Column\n#### ${Deliver}\n${A release in stages.}\n::\n:::',
    },
  },
  {
    key: 'cover',
    labelKey: 'reference.templates.cover.label',
    descriptionKey: 'reference.templates.cover.description',
    sketch: [title(18, 20, 60, 7), text(30, 32, 36)],
    snippet: {
      fr: '---\n\n# ${Titre de la présentation}\n\n:subtitle{text="${Sous-titre ou accroche}"}',
      en: '---\n\n# ${Presentation title}\n\n:subtitle{text="${Subtitle or tagline}"}',
    },
  },
  {
    key: 'section',
    labelKey: 'reference.templates.section.label',
    section: true,
    descriptionKey: 'reference.templates.section.description',
    sketch: [band, text(12, 18, 22), title(12, 25, 50, 7)],
    snippet: {
      fr: '---\n\n## ${Titre de la section}\n\n:pretitle{text="${Partie 1}"}',
      en: '---\n\n## ${Section title}\n\n:pretitle{text="${Part 1}"}',
    },
  },
  {
    key: 'keyPoints',
    labelKey: 'reference.templates.keyPoints.label',
    descriptionKey: 'reference.templates.keyPoints.description',
    sketch: [title(10, 8, 40), text(12, 20, 50), text(12, 26, 44), text(12, 32, 48)],
    snippet: {
      fr: '---\n\n## ${Titre de la diapo}\n\n- ${Premier point clé}\n- ${Deuxième point clé}\n- ${Troisième point clé}',
      en: '---\n\n## ${Slide title}\n\n- ${First key point}\n- ${Second key point}\n- ${Third key point}',
    },
  },
  {
    key: 'comparison',
    labelKey: 'reference.templates.comparison.label',
    descriptionKey: 'reference.templates.comparison.description',
    sketch: [title(10, 8, 44), title(10, 19, 16, 3), ...column(10, 32, 26), title(54, 19, 16, 3), ...column(54, 32, 26)],
    snippet: {
      fr: '---\n\n## ${Titre de la comparaison}\n\n:::Columns\n::Column\n#### ${Avant}\n- ${Point un}\n- ${Point deux}\n::\n::Column\n#### ${Après}\n- ${Point un}\n- ${Point deux}\n::\n:::',
      en: '---\n\n## ${Comparison title}\n\n:::Columns\n::Column\n#### ${Before}\n- ${Point one}\n- ${Point two}\n::\n::Column\n#### ${After}\n- ${Point one}\n- ${Point two}\n::\n:::',
    },
  },
  {
    key: 'mediaText',
    labelKey: 'reference.templates.mediaText.label',
    descriptionKey: 'reference.templates.mediaText.description',
    sketch: [title(8, 10, 34), text(8, 22, 34), text(8, 28, 28), media(48, 1, 47, 52)],
    snippet: {
      fr: `---\n\n## \${Titre de la diapo}\n\n:layout{media="\${right}" size="\${1/2}" src="\${${PLACEHOLDER_IMAGE}}" alt="\${Description de l'image}"}\n\n\${Le parcours d'inscription passe de six à trois écrans.}`,
      en: `---\n\n## \${Slide title}\n\n:layout{media="\${right}" size="\${1/2}" src="\${${PLACEHOLDER_IMAGE}}" alt="\${Image description}"}\n\n\${The sign-up journey goes from six screens to three.}`,
    },
  },
  {
    key: 'quote',
    labelKey: 'reference.templates.quote.label',
    descriptionKey: 'reference.templates.quote.description',
    sketch: [title(14, 18, 2.5, 12), text(20, 19, 56), text(20, 25, 50), text(20, 34, 20)],
    snippet: {
      fr: '---\n\n::Quote{author="${Auteur}" role="${Rôle}"}\n${La citation qui marque les esprits.}\n::',
      en: '---\n\n::Quote{author="${Author}" role="${Role}"}\n${The quote people remember.}\n::',
    },
  },
  {
    key: 'fullScreenImage',
    labelKey: 'reference.templates.fullScreenImage.label',
    descriptionKey: 'reference.templates.fullScreenImage.description',
    sketch: [media(1, 1, 94, 52), title(10, 38, 44)],
    snippet: {
      fr: `---\n\n## \${Titre de la diapo}\n\n:layout{media="behind" src="\${${PLACEHOLDER_IMAGE}}" alt="\${Description}" veil="\${50%}"}`,
      en: `---\n\n## \${Slide title}\n\n:layout{media="behind" src="\${${PLACEHOLDER_IMAGE}}" alt="\${Description}" veil="\${50%}"}`,
    },
  },
  {
    key: 'storybookGallery',
    labelKey: 'reference.templates.storybookGallery.label',
    descriptionKey: 'reference.templates.storybookGallery.description',
    sketch: [title(10, 8, 40), media(10, 19, 36, 26), media(50, 19, 36, 26)],
    snippet: {
      fr: '---\n\n## ${Titre de la démo}\n\n:::Screens{cols="2"}\n::StoryFrame{story="${id-de-la-story}" label="${Écran 1}" lightbox}\n::\n::StoryFrame{story="${id-de-la-story}" label="${Écran 2}" lightbox}\n::\n:::',
      en: '---\n\n## ${Demo title}\n\n:::Screens{cols="2"}\n::StoryFrame{story="${story-id}" label="${Screen 1}" lightbox}\n::\n::StoryFrame{story="${story-id}" label="${Screen 2}" lightbox}\n::\n:::',
    },
  },
] as const

export interface ShortcutEntry {
  keys: string[]
  descriptionKey: string
  /** What the shortcut does in the shared editor, when it differs from solo mode. */
  sharedDescriptionKey?: string
}

export const EDITOR_SHORTCUTS: readonly ShortcutEntry[] = [
  { keys: ['meta', 'S'], descriptionKey: 'reference.shortcuts.saveDraft', sharedDescriptionKey: 'reference.shortcuts.captureSnapshot' },
  { keys: ['meta', 'B'], descriptionKey: 'reference.shortcuts.bold' },
  { keys: ['meta', 'I'], descriptionKey: 'reference.shortcuts.italic' },
  { keys: ['meta', 'Z'], descriptionKey: 'reference.shortcuts.undo' },
  { keys: ['meta', 'shift', 'space'], descriptionKey: 'reference.shortcuts.openCompletion' },
  { keys: ['tab'], descriptionKey: 'reference.shortcuts.indent' },
  { keys: ['alt', 'arrowup'], descriptionKey: 'reference.shortcuts.moveLine' },
  { keys: ['meta', 'shift', 'K'], descriptionKey: 'reference.shortcuts.deleteLine' },
  { keys: ['meta', '/'], descriptionKey: 'reference.shortcuts.comment' },
  { keys: ['meta', 'D'], descriptionKey: 'reference.shortcuts.selectNextOccurrence' },
  { keys: ['meta', 'shift', 'L'], descriptionKey: 'reference.shortcuts.selectAllOccurrences' },
  { keys: ['meta', 'alt', 'arrowdown'], descriptionKey: 'reference.shortcuts.addCursor' },
  { keys: ['meta', 'F'], descriptionKey: 'reference.shortcuts.findReplace' },
  { keys: ['meta', 'enter'], descriptionKey: 'reference.shortcuts.blankLineBelow' },
  { keys: ['alt', 'Z'], descriptionKey: 'reference.shortcuts.lineWrap' },
  { keys: ['meta', 'alt', 'L'], descriptionKey: 'reference.shortcuts.formatJson' },
] as const

/** Slide structure rules, per parser: the mark that opens a slide and what it opens. */
export const STRUCTURE_HELP = {
  heading: [
    { syntax: '#', descriptionKey: 'reference.structure.headingTitle' },
    { syntax: '##', descriptionKey: 'reference.structure.headingHorizontal' },
    { syntax: '###', descriptionKey: 'reference.structure.headingVertical' },
    { syntax: '---', descriptionKey: 'reference.structure.headingBreak' },
  ],
  separator: [
    { syntax: '---', descriptionKey: 'reference.structure.separatorHorizontal' },
    { syntax: '----', descriptionKey: 'reference.structure.separatorVertical' },
  ],
} as const
