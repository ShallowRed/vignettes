import type { Locale } from '../../locales'
import { locales } from '../../locales'

// The deck the landing page follows, « Le point du lundi » in French and
// "Monday update" in English: the header of its live slides, the text of each
// slide, and the captures of `/accueil` for the slides a gesture shows as
// images. A live slide starts at its top: its heading stays in place while its
// text is typed. The deck draws no arrows, since a gesture brings its own. It
// shows the steps of a schema all at once.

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

/** The header that names the Storybook at `storybook`, as the author of the screen writes it. */
export function landingStorybookHeader(storybook: string): string {
  return `---\nstorybook: ${storybook}\n---\n\n`
}

/** The Storybook the deck of the screen reads its stories in, before the page knows the address it is read at. */
export const LANDING_STORYBOOK = 'https://vignettes.io/storybook'

/** The words of the deck in each language. */
const WORDS = {
  fr: {
    file: 'point-du-lundi',
    space: 'equipe',
    title: 'Le point du lundi',
    date: '8 décembre',
    week: 'Cette semaine',
    points: ['560 demandes reçues', 'Un nouveau formulaire', 'L\'accueil de Camille'],
    late: ' en décembre',
    welcome: '### L\'accueil de Camille\n\n:layout{media="right" src="/accueil/bureau.svg" alt="Un bureau prêt pour une arrivée"}\n\nElle rejoint l\'équipe le 4 janvier.\n\nSon bureau est prêt.',
    form: '### Un nouveau formulaire\n\n- Deux pages à remplir\n- En ligne le 4 janvier',
    circuit: 'Le circuit d\'une demande',
    steps: ['Dépôt', 'Instruction', 'Réponse'],
    passes: 'transmet',
    chart: {
      heading: 'Les demandes reçues',
      alt: 'Les demandes reçues par canal.',
      channel: 'canal',
      requests: 'demandes',
      channels: ['Courrier', 'Guichet', 'En ligne'],
    },
    screen: { heading: 'Le suivi des demandes', title: 'Les demandes' },
    request: '« Ajoute une diapositive sur le formulaire, puis publie. »',
    publish: 'Publier',
    // Written as the studio writes a date in this language.
    versions: ['8 déc. 2026, 09:12', '1 déc. 2026, 09:05', '24 nov. 2026, 09:20'],
    captures: '/accueil',
    slide: 'Diapositive',
    titleSlide: 'Diapositive de titre',
    shown: {
      title: 'Le point du lundi, 8 décembre',
      list: 'Le point du lundi, trois points',
      welcome: 'L\'accueil de Camille, un texte à côté d\'une image',
      form: 'Un nouveau formulaire, deux points',
    },
  },
  en: {
    file: 'monday-update',
    space: 'team',
    title: 'Monday update',
    date: 'December 8',
    week: 'This week',
    points: ['560 requests received', 'A new form', 'Welcoming Camille'],
    late: ' in December',
    welcome: '### Welcoming Camille\n\n:layout{media="right" src="/accueil/bureau.svg" alt="A desk ready for a new arrival"}\n\nShe joins the team on January 4.\n\nHer desk is ready.',
    form: '### A new form\n\n- Two pages to fill in\n- Online on January 4',
    circuit: 'The path of a request',
    steps: ['Submission', 'Review', 'Reply'],
    passes: 'forwards',
    chart: {
      heading: 'Requests received',
      alt: 'Requests received by channel.',
      channel: 'channel',
      requests: 'requests',
      channels: ['Mail', 'Counter', 'Online'],
    },
    screen: { heading: 'Tracking requests', title: 'Requests' },
    request: '"Add a slide about the form, then publish."',
    publish: 'Publish',
    versions: ['Dec 8, 2026, 9:12 AM', 'Dec 1, 2026, 9:05 AM', 'Nov 24, 2026, 9:20 AM'],
    captures: '/accueil/en',
    slide: 'Slide',
    titleSlide: 'Title slide',
    shown: {
      title: 'Monday update, December 8',
      list: 'Monday update, three points',
      welcome: 'Welcoming Camille, a text beside an image',
      form: 'A new form, two points',
    },
  },
} as const

/** A capture of `/accueil`: `name` says what the slide shows, and its text alternative starts with `kind`. */
function capture(src: string, name: string, kind: string) {
  return { src, name, alt: `${kind}: ${name}` }
}

/** The deck of the landing page in `locale`, and what each gesture shows of it. */
export function landingCopy(locale: Locale) {
  const words = WORDS[locale]
  const header = `---\ntitle: ${words.title}\ntheme: dsfr\nlang: ${locale}\nreveal:\n  width: 800\n  height: 450\n  center: false\n  controls: false\n  slideNumber: false\n  progress: false\n  fragments: false\n---\n\n`
  const points = words.points.map(point => `- ${point}`).join('\n')
  const [first, second, third] = words.steps

  /** The slides of the deck, as their author writes them. */
  const texts = {
    /** The first slide while it is written: the title of the deck over its three points. */
    draft: `## ${words.title}\n\n${points}`,
    title: `## ${words.title}\n\n${words.date}`,
    week: `### ${words.week}\n\n${points}`,
    welcome: words.welcome,
    form: words.form,
  }

  /** A deck of the page made of `slides`. */
  const deck = (...slides: string[]) => header + slides.join('\n\n---\n\n')

  // The edits move a step, name an arrow, then draw a pictogram.
  const diagram: LandingExample = {
    start: `### ${words.circuit}\n\n:::Diagram\n::Node{id="a" at="1,1" title="${first}"}\n::\n::Node{id="b" at="2,1" title="${second}"}\n::\n::Node{id="c" at="3,1" title="${third}"}\n::\n::Edge{from="a" to="b"}\n::\n::Edge{from="b" to="c"}\n::\n:::`,
    edits: [
      { before: 'id="c" at="', erase: '3,1', write: '2,2' },
      { before: 'from="a" to="b"', erase: '', write: ` label="${words.passes}"` },
      { before: `title="${third}"`, erase: '', write: ' picto="digital/mail-send"' },
    ],
  }

  // The edits change a number of the data, then give each bar its color.
  const { heading, alt, channel, requests, channels } = words.chart
  const chart: LandingExample = {
    start: `### ${heading}\n\n::Chart\n---\nalt: "${alt}"\ny: { label: null }\nmarks:\n  - { mark: barX, x: ${requests}, y: ${channel} }\n---\n\`\`\`csv\n${channel},${requests}\n${channels[0]},120\n${channels[1]},310\n${channels[2]},560\n\`\`\`\n::`,
    edits: [
      { before: `${channels[1]},`, erase: '310', write: '480' },
      { before: `y: ${channel}`, erase: '', write: `, fill: ${channel}` },
    ],
  }

  // The edit widens the screen the story is shown at.
  const screen: LandingExample = {
    start: `### ${words.screen.heading}\n\n:layout{screen}\n\n::StoryFrame{story="suivi--liste" viewport="760" title="${words.screen.title}"}\n::`,
    edits: [{ before: 'viewport="', erase: '760', write: '1100' }],
  }

  /** A deck of the screen, which reads its stories in the Storybook at `storybook`. */
  const screenDeck = (storybook: string, body = screen.start) => header.replace('theme: dsfr', `theme: dsfr\nstorybook: ${storybook}`) + body

  /** The deck a gesture presents: a slide moves to the next, the points of the list come one at a time, and the schema builds step by step. */
  const show = header.replace('  fragments: false\n', '  transition: slide\n') + [
    texts.title,
    `### ${words.week}\n\n::Fragments\n${points}\n::`,
    `### ${words.circuit}\n\n:::Diagram\n::Node{id="a" at="1,1" title="${first}" picto="document/contract"}\n::\n::Node{id="b" at="2,1" title="${second}" picto="digital/search"}\n::\n::Node{id="c" at="3,1" title="${third}" picto="digital/mail-send"}\n::\n::Edge{from="a" to="b" label="${words.passes}"}\n::\n::Edge{from="b" to="c"}\n::\n:::`,
  ].join('\n\n---\n\n')

  const draftLines = texts.draft.split('\n')

  /** The first slide as two people write it at once: one ends its first point with `first`, the other writes its last point, `second`. */
  const shared = {
    start: draftLines.slice(0, 3).join('\n'),
    first: words.late,
    second: draftLines.at(-1)!,
  }

  /** The text of the first slide once the two people have typed `first` and `second`. */
  const sharedText = (typedFirst: string, typedSecond: string) => [shared.start + typedFirst, ...draftLines.slice(3, -1), typedSecond].join('\n')

  const slides = {
    title: capture(`${words.captures}/titre-dsfr.webp`, words.shown.title, words.titleSlide),
    list: capture(`${words.captures}/point.webp`, words.shown.list, words.slide),
    welcome: capture(`${words.captures}/accueil.webp`, words.shown.welcome, words.slide),
    form: capture(`${words.captures}/formulaire.webp`, words.shown.form, words.slide),
  }

  return {
    /** The name of the deck file, without its extension. */
    file: words.file,
    /** Where the visitors read the deck, on the domain of its space. */
    address: `${words.space}.vignettes.page/slides/${words.file}`,
    title: words.title,
    /** The folder of the captures of the slides in this language. */
    captures: words.captures,
    texts,
    deck,
    diagram,
    chart,
    screen,
    screenDeck,
    show,
    shared,
    sharedText,
    slides,
    /** What the author asks a coding agent. */
    request: words.request,
    /** The two commands the agent runs, with what the command line prints. */
    commands: [
      { command: `npx vignettes check ${words.file}.md`, output: '1 file checked: 0 errors, 0 warnings, 0 info.' },
      { command: `npx vignettes push ${words.file}.md`, output: `Published ${words.file}: https://app.vignettes.io/${words.space}/edit/${words.file}` },
    ],
    /** The label of the button that publishes, as the studio writes it. */
    publish: words.publish,
    /** When the three versions of the history were published. */
    versions: words.versions,
    /** Each deck the page renders live, with each state of a slide that a gesture edits, and the deck whose slides the captures show. */
    decks: [
      deck(texts.title, texts.week, texts.welcome, texts.form),
      deck(texts.draft),
      deck(sharedText(shared.first, shared.second)),
      show,
      ...[diagram, chart].flatMap(example => editedBy(example).map(body => deck(body))),
      ...editedBy(screen).map(body => screenDeck(LANDING_STORYBOOK, body)),
    ],
  }
}

/** Each deck the page renders live, in each language. */
export const LANDING_DECKS = locales.flatMap(({ code }) => landingCopy(code).decks)
