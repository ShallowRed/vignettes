// The deck the landing page follows, « Le point du lundi »: the header of its
// live slides, the text of each slide, and the captures of `/accueil` for the
// slides a gesture shows as images. A live slide starts at its top: its heading
// stays in place while its text is typed. The deck draws no arrows, since a
// gesture brings its own. It shows the steps of a schema all at once.
export const LANDING_DECK_HEADER = '---\ntitle: Le point du lundi\ntheme: dsfr\nreveal:\n  width: 800\n  height: 450\n  center: false\n  controls: false\n  slideNumber: false\n  progress: false\n  fragments: false\n---\n\n'

const POINTS = '- 560 demandes reçues\n- Un nouveau formulaire\n- L\'accueil de Camille'

/** The slides of the deck, as their author writes them. */
export const LANDING_TEXTS = {
  /** The first slide while it is written: the title of the deck over its three points. */
  draft: `## Le point du lundi\n\n${POINTS}`,
  title: '## Le point du lundi\n\n8 décembre',
  week: `### Cette semaine\n\n${POINTS}`,
  welcome: '### L\'accueil de Camille\n\n:layout{media="right" src="/accueil/bureau.svg" alt="Un bureau prêt pour une arrivée"}\n\nElle rejoint l\'équipe le 4 janvier.\n\nSon bureau est prêt.',
  form: '### Un nouveau formulaire\n\n- Deux pages à remplir\n- En ligne le 4 janvier',
} as const

/** A deck of the page made of `slides`. */
export function landingDeck(...slides: string[]): string {
  return LANDING_DECK_HEADER + slides.join('\n\n---\n\n')
}

/** A change in a source already written: after `before`, the gesture erases `erase` and types `write`. */
export interface LandingEdit { before: string, erase: string, write: string }

/** A slide that is already written, and the few changes a gesture makes to it. */
export interface LandingExample { start: string, edits: LandingEdit[] }

/** Where `edit` starts to erase in `text`. */
export function editPlace(text: string, edit: LandingEdit): number {
  return text.indexOf(edit.before + edit.erase) + edit.before.length
}

/** The slide of `example` before its first edit, then after each one. */
export function editedBy({ start, edits }: LandingExample): string[] {
  return edits.reduce((states, edit) => {
    const text = states.at(-1)!
    const place = editPlace(text, edit)
    return [...states, text.slice(0, place) + edit.write + text.slice(place + edit.erase.length)]
  }, [start])
}

// The edits move a step, name an arrow, then draw a pictogram.
export const LANDING_DIAGRAM: LandingExample = {
  start: '### Le circuit d\'une demande\n\n:::Diagram\n::Node{id="a" at="1,1" title="Dépôt"}\n::\n::Node{id="b" at="2,1" title="Instruction"}\n::\n::Node{id="c" at="3,1" title="Réponse"}\n::\n::Edge{from="a" to="b"}\n::\n::Edge{from="b" to="c"}\n::\n:::',
  edits: [
    { before: 'id="c" at="', erase: '3,1', write: '2,2' },
    { before: 'from="a" to="b"', erase: '', write: ' label="transmet"' },
    { before: 'title="Réponse"', erase: '', write: ' picto="digital/mail-send"' },
  ],
}

// The edits change a number of the data, then give each bar its color.
export const LANDING_CHART: LandingExample = {
  start: '### Les demandes reçues\n\n::Chart\n---\nalt: "Les demandes reçues par canal."\ny: { label: null }\nmarks:\n  - { mark: barX, x: demandes, y: canal }\n---\n```csv\ncanal,demandes\nCourrier,120\nGuichet,310\nEn ligne,560\n```\n::',
  edits: [
    { before: 'Guichet,', erase: '310', write: '480' },
    { before: 'y: canal', erase: '', write: ', fill: canal' },
  ],
}

// The edit widens the screen the story is shown at.
export const LANDING_SCREEN: LandingExample = {
  start: '### Le suivi des demandes\n\n:layout{screen}\n\n::StoryFrame{story="suivi--liste" viewport="760" title="Les demandes"}\n::',
  edits: [{ before: 'viewport="', erase: '760', write: '1100' }],
}

/** The header that names the Storybook at `storybook`, as the author of the screen writes it. */
export function landingStorybookHeader(storybook: string): string {
  return `---\nstorybook: ${storybook}\n---\n\n`
}

/** A deck of the screen, which reads its stories in the Storybook at `storybook`. */
export function landingScreenDeck(storybook: string, body = LANDING_SCREEN.start): string {
  return LANDING_DECK_HEADER.replace('theme: dsfr', `theme: dsfr\nstorybook: ${storybook}`) + body
}

/** The deck a gesture presents: a slide moves to the next, the points of the list come one at a time, and the schema builds step by step. */
export const LANDING_SHOW = LANDING_DECK_HEADER.replace('  fragments: false\n', '  transition: slide\n') + [
  LANDING_TEXTS.title,
  `### Cette semaine\n\n::Fragments\n${POINTS}\n::`,
  '### Le circuit d\'une demande\n\n:::Diagram\n::Node{id="a" at="1,1" title="Dépôt" picto="document/contract"}\n::\n::Node{id="b" at="2,1" title="Instruction" picto="digital/search"}\n::\n::Node{id="c" at="3,1" title="Réponse" picto="digital/mail-send"}\n::\n::Edge{from="a" to="b" label="transmet"}\n::\n::Edge{from="b" to="c"}\n::\n:::',
].join('\n\n---\n\n')

const DRAFT_LINES = LANDING_TEXTS.draft.split('\n')

/** The first slide as two people write it at once: one ends its first point with `first`, the other writes its last point, `second`. */
export const LANDING_SHARED = {
  start: DRAFT_LINES.slice(0, 3).join('\n'),
  first: ' en décembre',
  second: DRAFT_LINES.at(-1)!,
}

/** The text of the first slide once the two people have typed `first` and `second`. */
export function landingShared(first: string, second: string): string {
  return [LANDING_SHARED.start + first, ...DRAFT_LINES.slice(3, -1), second].join('\n')
}

/** The Storybook the deck of the screen reads its stories in, before the page knows the address it is read at. */
export const LANDING_STORYBOOK = 'https://vignettes.io/storybook'

/** Each deck the page renders live, with each state of a slide that a gesture edits, and the deck whose slides the captures show. */
export const LANDING_DECKS = [
  landingDeck(LANDING_TEXTS.title, LANDING_TEXTS.week, LANDING_TEXTS.welcome, LANDING_TEXTS.form),
  landingDeck(LANDING_TEXTS.draft),
  landingDeck(landingShared(LANDING_SHARED.first, LANDING_SHARED.second)),
  LANDING_SHOW,
  ...[LANDING_DIAGRAM, LANDING_CHART].flatMap(example => editedBy(example).map(body => landingDeck(body))),
  ...editedBy(LANDING_SCREEN).map(body => landingScreenDeck(LANDING_STORYBOOK, body)),
]

/** A capture of `/accueil`: `name` says what the slide shows, and its text alternative starts with `kind`. */
function capture(src: string, name: string, kind = 'Diapositive') {
  return { src, name, alt: `${kind} : ${name}` }
}

export const LANDING_SLIDES = {
  title: capture('/accueil/titre-dsfr.webp', 'Le point du lundi, 8 décembre', 'Diapositive de titre'),
  list: capture('/accueil/point.webp', 'Le point du lundi, trois points'),
  welcome: capture('/accueil/accueil.webp', 'L\'accueil de Camille, un texte à côté d\'une image'),
  form: capture('/accueil/formulaire.webp', 'Un nouveau formulaire, deux points'),
}
