// French orthotypography rules (framework-agnostic).
// U+202F thin no-break space before ; : ! ? and inside « ».

const ESPACE_FINE_INSECABLE = '\u202F'

const APOSTROPHE_TYPOGRAPHIQUE = '\u2019'

const TIRET_CADRATIN = '\u2014'

const TIRET_DEMI_CADRATIN = '\u2013'

const POINTS_DE_SUSPENSION = '…'

const GUILLEMET_OUVRANT = '«'
const GUILLEMET_FERMANT = '»'

// A web address, up to the next space or quote. The group keeps it in the result of `split`.
const ADRESSE_WEB = /((?:https?:\/\/|www\.)[^\s<>«»]+)/i

// The marks that end a word, "?!" together: inside a word, as in 18:30 or
// exemple.fr/page?date=12, a mark takes no space.
const PONCTUATION_FINALE = /([^\s/:&=;!?])([;:!?]+)(?![;:!?/\p{L}\p{N}])/gu

function transformerPhrase(texte: string): string {
  return texte
    .replace(/\.\.\./g, POINTS_DE_SUSPENSION)
    .replace(/---/g, TIRET_CADRATIN) // must run before the -- rule below
    .replace(/--/g, TIRET_DEMI_CADRATIN)
    .replace(/'/g, APOSTROPHE_TYPOGRAPHIQUE)
    .replace(/<<\s*/g, `${GUILLEMET_OUVRANT}${ESPACE_FINE_INSECABLE}`)
    .replace(/\s*>>/g, `${ESPACE_FINE_INSECABLE}${GUILLEMET_FERMANT}`)
    .replace(/«\s*/g, `${GUILLEMET_OUVRANT}${ESPACE_FINE_INSECABLE}`)
    .replace(/\s*»/g, `${ESPACE_FINE_INSECABLE}${GUILLEMET_FERMANT}`)
    .replace(/\s+([;:!?»])/g, `${ESPACE_FINE_INSECABLE}$1`)
    .replace(PONCTUATION_FINALE, `$1${ESPACE_FINE_INSECABLE}$2`)
}

export function transformerTexte(texte: string): string {
  // The odd parts are the addresses, which a reader copies: they stay as typed.
  return texte.split(ADRESSE_WEB)
    .map((partie, index) => index % 2 ? partie : transformerPhrase(partie))
    .join('')
}
