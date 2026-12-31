import type { ArchiveProblem, ComponentAttributeIssue, DeckFileIssueReason, DeckProblem, FrontmatterProblem, LayoutMention } from '@vignettes/core/deck'
import type { LifecycleRefusal } from '@vignettes/core/lifecycle-refusals'
import type { DeckSettings, LifecycleChange } from './api.ts'
import type { PushAction, PushProblemCode } from './push-plan.ts'
import { basename, join } from 'node:path'
import { deckFileSlug, inLanguage, layoutValueProposal, LEGACY_FORMS, MAX_ARCHIVE_IMAGES, MAX_ARCHIVE_MEGABYTES, MAX_DECK_LENGTH, PARAGRAPH_BRACKET_LIMIT, TABLE_CELL_LIMIT } from '@vignettes/core/deck'
import { IMAGE_FORMAT_NAMES, MAX_MEDIA_MEGABYTES } from '@vignettes/core/media'

type Problem<Check extends DeckProblem['check']> = Extract<DeckProblem, { check: Check }>

// A copy of the English sentences of the editor and the studio
// (packages/editor/i18n/locales/en/editor.json, layers/studio/i18n/locales/en/catalog.json),
// without the help that points at the screen of the studio;
// test/unit/cli-commands.test.ts compares them.
const MALFORMED: Record<Problem<'malformed'>['reason'], (name: string) => string> = {
  'brace': name => `Add the } brace that closes the attributes of “${name}”.`,
  'quote': name => `Add the quote that closes a value of “${name}”.`,
  'inner-quote': name => `A quote cuts a value of “${name}”. Put the value between single quotes ' if it holds a ", or between double quotes " if it holds an apostrophe. If it holds both, write &quot; in place of ".`,
  'space': name => `Add a space between two attributes of “${name}”.`,
  'typographic': name => `Replace the « » or “ ” quotes in the attributes of “${name}” with straight quotes ".`,
  'yaml': name => `Fix the YAML head of “${name}”: it holds an error, or its closing --- line is missing.`,
}

const COMPONENT_ATTRIBUTE: Record<ComponentAttributeIssue['kind'], (problem: ComponentAttributeIssue) => string> = {
  'unknown': ({ component, name }) => `Unknown attribute of ${component}: “${name}”.`,
  'false-text': ({ name }) => `${name}="false" is read as a text, so as true: write :${name}="false".`,
  'no-value': ({ component, name }) => `“${name}” has no value: ${component} ignores it. Write ${name}="…".`,
  'unknown-scheme': ({ component, name }) => `The address in “${name}” starts with a scheme that no extension declares: ${component} ignores it. Check what comes before “:”, or write an address that starts with https:// or http://.`,
  'missing': ({ component, name }) => `${component} is missing the attribute “${name}”.`,
  'duplicate': ({ component, name }) => `“${name}” is written between braces and in the YAML head of ${component}: keep one of the two.`,
}

const REFUSED: Record<Exclude<Problem<'refused'>['reason'], 'attribute' | 'element'>, string> = {
  url: 'Address refused: write an address that starts with https://, or a path of this site that starts with /.',
  binding: 'Attribute refused: after “:”, write true, false, a number or a text between quotes, and remove v-bind, v-on, @ and v-model.',
  http: 'http:// address: the browser blocks this frame, image or video in the studio. Write the address with https://, or with http://localhost for a server on your computer.',
}

const EXPECTED: Record<NonNullable<FrontmatterProblem['expected']>, string> = {
  number: 'Value refused: this key takes a number, such as 1280.',
  boolean: 'Value refused: this key takes true or false.',
  string: 'Value refused: this key takes a text.',
}

const FRONTMATTER: Record<DeckFileIssueReason, (problem: FrontmatterProblem) => string> = {
  'unclosed': () => 'Open front matter: add a --- line above this heading to close it.',
  'unreadable': () => 'Unreadable front matter line: write one key per line, as key: value.',
  'no-title': () => 'The file\'s front matter gives no title: add the title key.',
  'address': () => REFUSED.url,
  'value': ({ key, expected, values }) => expected
    ? EXPECTED[expected]
    : values ? `Expected value: ${values.join(', ')}.` : `Value of “${key}” refused.`,
}

const LAYOUT: Record<LayoutMention['kind'], (attribute: string) => string> = {
  'unknown-attribute': attribute => `Unknown :layout attribute: “${attribute}”.`,
  'invalid-value': (attribute) => {
    const proposal = layoutValueProposal(attribute)
    return 'values' in proposal
      ? `Unknown value for “${attribute}”: pick one of ${proposal.values.join(', ')}.`
      : `Refused value for “${attribute}”: write ${attribute}="${proposal.example}".`
  },
  'missing-source': () => 'Media without an address: add the src attribute.',
  'unused': attribute => `Remove “${attribute}”: this attribute has no effect with this placement of the media.`,
  'behind-needs-image': () => 'Behind the text, the media is an image: enter its address in src.',
  'unknown-scheme': attribute => `Unknown address scheme in “${attribute}”: no extension declares it, so the slide has no media.`,
}

/** One sentence per code of `PROBLEM_CODES`, in English. */
export function problemMessage(problem: DeckProblem): string {
  switch (problem.check) {
    case 'malformed':
      return MALFORMED[problem.reason](problem.name)
    case 'component-attribute':
      return COMPONENT_ATTRIBUTE[problem.kind](problem)
    case 'unclosed':
      return `Component ${problem.colons}${problem.name} open to the end of the text: add a ${problem.colons} line after its content. Without it, the slides that follow go into this component.`
    case 'block-in-item':
      return `Component ${problem.colons}${problem.name} right under a list item or a quote: add a blank line above it. Without it, the component goes into the last item.`
    case 'refused':
      if (problem.reason === 'attribute')
        return `Attribute refused in a presentation: remove “${problem.name}”.`
      if (problem.reason === 'element')
        return `HTML element refused in a presentation: remove <${problem.name}>, or write it between backticks to show it as code.`
      return REFUSED[problem.reason]
    case 'layout':
      return LAYOUT[problem.kind](problem.attribute)
    case 'legacy':
      return `${LEGACY_FORMS[problem.form].written}: ${inLanguage(LEGACY_FORMS[problem.form].description, 'en')} Readable until ${LEGACY_FORMS[problem.form].readUntil}.`
    case 'frontmatter':
      return FRONTMATTER[problem.reason](problem)
    case 'unknown-component':
      return `Unknown component “${problem.name}”: the studio shows its content without formatting.`
    case 'unknown-theme':
      return `The theme “${problem.theme}” is not among the themes built into the command line: an instance may publish it.`
    case 'icon-outside-theme':
      return problem.collection
        ? `Icon outside the theme: the theme “${problem.theme}” does not draw the icons of “${problem.collection}”, so the slide does not show this one. Choose an icon of its collections, or remove it.`
        : `Icon without a collection: the slide does not show “${problem.icon}”. Write the prefix of a collection of the theme “${problem.theme}” before its name, or remove it.`
    case 'too-many-brackets':
      return `The lines from this one to the next empty line hold more than ${PARAGRAPH_BRACKET_LIMIT.toLocaleString('en')} closing brackets ]: the preview and the presentation cannot read them. Cut them with an empty line or remove brackets.`
    case 'too-many-table-cells':
      return `With this table, the presentation holds more than ${TABLE_CELL_LIMIT.toLocaleString('en')} cells, headers included: it would take too long to display. Remove rows or columns, or put the data in a file, with a link in the presentation.`
    case 'image-missing':
      return `No image file at “${problem.value}”, read from the folder of the deck.`
    case 'image-outside-deck':
      return `“${problem.value}” leads out of the folder of the deck, symbolic links included: the command line reads the images of the folder of the deck and of its subfolders only. Move the image into it.`
    case 'image-unreadable':
      return `The command line cannot read “${problem.value}”: give the path of a file you have the right to read.`
    case 'image-type':
      return `The bytes of “${problem.value}” show none of the accepted formats: ${IMAGE_FORMAT_NAMES.join(', ')}.`
    case 'image-too-large':
      return `“${problem.value}” weighs more than ${MAX_MEDIA_MEGABYTES} MB, the largest image an instance accepts.`
    case 'image-source-other':
      return `“${problem.value}” is not an image address the command line reads: write a path relative to the deck, a path of the site such as /images/…, or an http://, https:// or data:image address.`
    case 'image-unread':
      return `${problem.value} stays as written in the text sent to the instance, which will not serve it: the command line uploads the images that a markdown image, an image attribute or the src of an HTML <img> cites, and those of the reference definitions that images use.`
    case 'image-not-replaced':
      return `${problem.value} stays as written in the text sent to the instance, which will not serve it. If the slide shows it as an image, report the form of this line in an issue of https://github.com/ShallowRed/vignettes/issues; if it is a link to a file, publish the file elsewhere and link to its address.`
    case 'image-unplaced':
      return `The command line cannot replace “${problem.value}” in the text: in the front matter, write the value in block style, on the line of its key, without quotes or between plain quotes; in an HTML <img> or a reference definition, write the path without a character reference such as &amp;.`
    case 'deck-empty':
      return 'The file is empty: an instance refuses an empty deck.'
    case 'deck-too-long':
      return `The deck holds more than ${MAX_DECK_LENGTH} characters, the longest deck an instance accepts.`
    case 'deck-null-character':
      return 'The deck holds a null character, which an instance refuses: delete it from this line.'
    case 'extension':
      return inLanguage(problem.message, 'en')
  }
}

/** What the messages of `push` and `pull` name: the deck, its address in the studio, the instance, the address of the space and the version of the command line. */
export interface DeckContext {
  slug: string
  url: string
  origin: string
  /** The address of the space on the studio, the origin on an instance whose addresses name none. */
  address: string
  cli: string
}

/** One sentence per code of `PUSH_PROBLEM_CODES`; `value` is the path, the message of the instance or the version the problem names. */
export function pushProblemMessage(code: PushProblemCode, value: string, deck: DeckContext): string {
  switch (code) {
    case 'image-refused':
      return `The instance refused the image ${value}. Command line ${deck.cli}.`
    case 'instance-refused':
      return `The instance refused ${deck.slug}: ${value}. Command line ${deck.cli}: update it before you report this refusal in an issue of https://github.com/ShallowRed/vignettes/issues.`
    case 'deck-limit':
      return `The instance did not write ${deck.slug}. ${value}.`
    // The draft may be written: the publication comes after it.
    case 'text-limit':
      return `The instance did not publish ${deck.slug}. ${value}.`
    case 'deck-body-too-large':
      return `The request that sends ${deck.slug} weighs more than the instance reads: ${value}.`
    case 'uploaded-image-unknown':
      return `${value} is an image uploaded to an instance, and no text of ${deck.slug} on ${deck.address} cites it: it may come from another instance, which this one does not serve.`
    case 'folder-ignored':
      return `--folder leaves the folder of ${deck.slug} as it is, since the deck exists: move it with vignettes set ${deck.slug} --folder <path>, or in the studio.`
    case 'draft-online':
      return `The draft of ${deck.slug} on ${deck.address} differs from its published version, which is this text: open ${deck.url} to publish or discard it.`
    case 'published-replaced':
      return `The publication replaces the version ${value} of ${deck.slug}, which held another text; the history of the studio keeps it.`
    case 'kept-private':
      return `${deck.slug} is private, although its text asks for another status: this space keeps every deck private. Share it with named people in the studio: ${deck.url}`
    case 'image-unpulled':
      return `The image ${value} of ${deck.slug} was not downloaded, and the file keeps its address on the instance.`
    case 'state-unwritten':
      return `The command line cannot write ${value}, which records the version of ${deck.slug} this file comes from: the next push of the file stops on its published version until a pull or a push records it.`
  }
}

/** The refusal of a deck that asks for its password. */
export function passwordMessage(deck: DeckContext): string {
  return `${deck.slug} asks for its password, which a token does not carry; open it in the studio.`
}

/** What `pull` does with a deck. */
export type PullAction = 'written' | 'identical' | 'local-differs' | 'forbidden' | 'refused' | 'stopped' | 'skipped'

/** A local image of `media/` with other bytes than the image of that name on the instance, which `pull` leaves. */
export function pulledImageDiffersMessage(deck: DeckContext, path: string): string {
  return `${path} holds other bytes than the image of that name of ${deck.slug}: commit or copy it, then run the command again with --force, which first copies it beside itself.`
}

/** The refusal 403 of the draft of a deck: frozen, archived, or shared for reading alone. */
export function readOnlyDraftMessage(deck: DeckContext): string {
  return `This account may not edit ${deck.slug}: the deck is frozen or archived, or shared with this account for reading alone.`
}

/** One sentence per action of the results of `pull`; `draft` names a read of the draft. */
export function pullActionMessage(action: PullAction, deck: DeckContext & { file: string, draft: boolean }): string {
  switch (action) {
    case 'written':
      return `Wrote ${deck.file} from the ${deck.draft ? 'draft' : 'published version'} of ${deck.slug}.`
    case 'identical':
      return `${deck.file} holds the ${deck.draft ? 'draft' : 'published version'} of ${deck.slug} already.`
    case 'local-differs':
      return `${deck.file} holds another text than the ${deck.draft ? 'draft' : 'published version'} of ${deck.slug}: commit or copy it, then run the command again with --force, which first copies it beside itself.`
    case 'forbidden':
      return deck.draft
        ? `No draft of ${deck.slug} that this account may edit on ${deck.address}: the deck does not exist, is in the trash, or is not shared with this account as an editor.`
        : `No published version of ${deck.slug} that this account may read on ${deck.address}: the deck does not exist, has no published version, is in the trash, or is not shared with this account.`
    case 'refused':
      return `${deck.file} was not written.`
    case 'stopped':
      return `The command stopped at ${deck.slug}.`
    case 'skipped':
      return `${deck.slug} was not read: the command stopped at an earlier deck.`
  }
}

/**
 * The deck file that `published-ahead` stops: the file as given, the folder
 * that holds its state file, and whether that file records the deck.
 */
export interface AheadContext {
  file: string
  folder: string
  recorded: boolean
  /**
   * Without a record of the space, another place whose deck of this slug the
   * archive names or the folder records: its instance, its space when it is one
   * of the account on this instance, and the options of the space of the command.
   */
  elsewhere?: { instance: string, space?: string, options: string }
  /** The file is an archive, whose description gives its base. */
  archive?: boolean
}

/**
 * The stop of a deck whose published version the file has not seen, with the
 * two commands that get out of it; a deck whose slug is not the name of its
 * file takes `--slug` on `push`, and `pull` writes `<slug>.md`. No command names
 * the instance of `elsewhere`, which an archive received from anyone can choose.
 */
function publishedAheadMessage(deck: DeckContext, ahead: AheadContext): string {
  const { elsewhere } = ahead
  const place = elsewhere && (elsewhere.instance === deck.origin ? `another space of this instance${elsewhere.space ? `, ${elsewhere.space}` : ''}` : `another instance, ${elsewhere.instance}`)
  const check = elsewhere ? ` Check that ${deck.address} is where you want to push it${elsewhere.space ? `, or give --space ${elsewhere.space}` : ''}.` : ''
  const target = elsewhere ? ` ${elsewhere.options}` : ''
  if (ahead.archive) {
    const cause = ahead.recorded
      ? `The published version of ${deck.slug} on ${deck.address} differs from the one this archive was downloaded from: someone published or unpublished it since, or this archive was pushed already.`
      : place
        ? `The archive "${ahead.file}" comes from ${deck.slug} in ${place}, and the published version of ${deck.slug} on ${deck.address} differs from it.`
        : `The archive "${ahead.file}" does not name the version of ${deck.slug} that it comes from, and the published version on ${deck.address} differs from it.`
    return `${cause}${check} Download the archive of ${deck.slug} again from the studio and make your change again in it; or run vignettes push "${ahead.file}"${target} --force to replace the published version, which the history of the studio keeps.`
  }
  const cause = ahead.recorded
    ? `Someone published or unpublished ${deck.slug} on ${deck.address} since this file was pulled or pushed.`
    : place
      ? `The folder "${ahead.folder}" records ${deck.slug} from ${place}, but not from ${deck.address}, whose published version differs from this file.`
      : `The folder "${ahead.folder}" keeps no record of the version ${deck.slug} comes from, and the published version on ${deck.address} differs from this file: the file may come from git, another clone or another machine.`
  const slug = deckFileSlug(basename(ahead.file)) === deck.slug ? '' : ` --slug ${deck.slug}`
  const pulled = join(ahead.folder, `${deck.slug}.md`)
  return `${cause}${check} Run vignettes pull ${deck.slug}${target} --draft --force --out "${ahead.folder}", which writes "${pulled}" after a copy of a file of that name beside itself, then make your change again in "${pulled}" and push it; or run vignettes push "${ahead.file}"${slug}${target} --force to replace the published version, which the history of the studio keeps.`
}

/** Where a deck goes: `in the folder <slug>`, or `without a folder` for null. */
const folderPlace = (folder: string | null) => folder === null ? 'without a folder' : `in the folder ${folder}`

/**
 * One sentence per action of the results of `push`; `published-ahead` names the
 * file it stops through `ahead`, and `create` and `created` the folder of the deck.
 */
export function pushActionMessage(action: PushAction, deck: DeckContext, ahead?: AheadContext, folder: string | null = null): string {
  switch (action) {
    case 'create':
      return `${deck.slug} would be created ${folderPlace(folder)}, then published.`
    case 'publish':
      return `${deck.slug} would be published.`
    case 'created':
      return `Created and published ${deck.slug} ${folderPlace(folder)}: ${deck.url}`
    case 'published':
      return `Published ${deck.slug}: ${deck.url}`
    case 'identical':
      return `The published version of ${deck.slug} is this text already: ${deck.url}`
    case 'unpublished-draft':
      return `The draft of ${deck.slug} on ${deck.address} holds changes this command did not send: open ${deck.url} in the studio, or run the command again with --force, which first writes a copy of that draft beside the file.`
    case 'creation-unfinished':
      return `The creation of ${deck.slug} stopped on ${deck.address} before its access was set; open ${deck.url} in the studio and set its access there, or remove the access keys from the file and run the command again.`
    case 'published-ahead':
      if (!ahead)
        throw new Error('The message of published-ahead names the file it stops.')
      return publishedAheadMessage(deck, ahead)
    case 'live-session':
      return `${deck.slug} is open in the editor of the studio, where the changes go through the session: wait until its editors leave it, then run the command again.`
    case 'conflict':
      return `Someone changed the draft of ${deck.slug} since this command read it: run the command again.`
    case 'exists':
      return `The slug ${deck.slug} is taken on ${deck.address}: another deck has it as its stable address, or the deck is in the trash, is not shared with this account, or has an empty draft. Open ${deck.url} in the studio, or ask an owner.`
    case 'digest-unchecked':
      return new CliError('digest-unchecked', deck.origin, deck.slug).message
    case 'forbidden':
      return `This account may not edit ${deck.slug} on ${deck.address}, or the deck is in the trash.`
    case 'refused':
      return `${deck.slug} was not sent: fix its errors, then run the command again. Command line ${deck.cli}.`
    case 'stopped':
      return `The command stopped at ${deck.slug}.`
    case 'skipped':
      return `${deck.slug} was not sent: the command stopped at an earlier deck.`
  }
}

/** What the messages of `freeze` and `unfreeze` name: the deck, and the state `freeze` asks for. */
export interface LifecycleContext {
  slug: string
  target: 'frozen' | 'archived' | 'live'
}

const LIFECYCLE_REFUSAL_MESSAGES: Record<LifecycleRefusal, (deck: LifecycleContext) => string> = {
  'no-alias': ({ slug }) => `${slug} has no alias, and /p/<alias> is the address that serves its bundle: give it an alias with vignettes set ${slug} --alias <alias> or in the studio, then run the command again.`,
  'no-bundle': ({ slug }) => `No bundle of the instance holds the page of ${slug}: ask the people who run the instance to build and publish it with mise run freeze -- --pull ${slug}, or name the bundle with --bundle <name>.`,
  'unpublished': ({ slug }) => `The bundle of ${slug} is not published in the static bucket of the instance: ask the people who run the instance to publish it with mise run freeze -- --pull ${slug}, then run the command again.`,
  'stale': ({ slug }) => `The bundle of ${slug} holds another text than its published version, or the deck has no published version: ask the people who run the instance to build and publish the bundle again with mise run freeze -- --pull ${slug}, then run the command again.`,
  'name-taken': ({ slug }) => `Another deck than ${slug} answers to the name of this bundle, by its bundle, its slug or its alias, a deck in the trash included: name another bundle with --bundle <name>.`,
  'already': ({ slug, target }) => `${slug} is ${target} already.`,
  'not-frozen': ({ slug }) => `${slug} is neither frozen nor archived: there is nothing to unfreeze.`,
  'changed': ({ slug }) => `Someone published ${slug} or changed its state while the instance read it: run the command again.`,
  'frozen': ({ slug }) => `${slug} is frozen or archived: run vignettes unfreeze ${slug} first.`,
}

/** One sentence per code of `LIFECYCLE_REFUSALS`, the refusals of `freeze` and `unfreeze`. */
export function lifecycleRefusalMessage(code: LifecycleRefusal, deck: LifecycleContext): string {
  return LIFECYCLE_REFUSAL_MESSAGES[code](deck)
}

/** The text of a freeze or an unfreeze the instance accepted. */
export function lifecycleChangeMessage(change: LifecycleChange): string {
  if (change.lifecycle === 'live')
    return `Unfroze ${change.slug}: its editors may edit it again${change.frozenBundle ? `, and the next freeze finds the bundle ${change.frozenBundle}` : ''}.`
  return `${change.lifecycle === 'archived' ? 'Archived' : 'Froze'} ${change.slug}: its alias serves the bundle ${change.frozenBundle}.`
}

/** What `set` does with a deck. */
export type SetAction = 'set' | 'would-set' | 'refused' | 'forbidden' | 'stopped' | 'skipped'

const SETTING_NAMES: { [setting in keyof DeckSettings]: string } = { folder: 'folder', alias: 'alias', family: 'family', variant: 'variant', replacedBy: 'replaced by' }

/**
 * The settings a deck has and the ones the command cleared. The answer leaves
 * out an empty setting, as an instance of an earlier version leaves out one it
 * does not report: the text says "none" of a cleared setting alone.
 */
function settingsText(settings: DeckSettings, cleared: readonly (keyof DeckSettings)[]) {
  return (Object.keys(SETTING_NAMES) as (keyof DeckSettings)[])
    .filter(setting => settings[setting] !== null || cleared.includes(setting))
    .map(setting => `${SETTING_NAMES[setting]} ${settings[setting] ?? 'none'}`)
    .join(', ')
}

/** The refusal a deck meets once `head`, set before it, has given the family its folder: the instance checks a dry run against the folders of now. */
export function familyFolderMessage(slug: string, family: string, head: string): string {
  return `The instance would refuse the settings of ${slug}: the family "${family}" would belong to the folder of ${head}.`
}

/** One sentence per action of the results of `set`; `cleared` names the settings the command clears, and `refusal` is the message of the instance. */
export function setActionMessage(action: SetAction, deck: { slug: string, address: string, settings?: DeckSettings, cleared: readonly (keyof DeckSettings)[], refusal?: string }): string {
  switch (action) {
    case 'set':
      return `Set ${deck.slug}: ${settingsText(deck.settings!, deck.cleared)}.`
    case 'would-set':
      return `Would set ${deck.slug}: ${settingsText(deck.settings!, deck.cleared)}.`
    case 'refused':
      return `The instance refused the settings of ${deck.slug}: ${deck.refusal}.`
    case 'forbidden':
      return `${deck.address} refuses to change ${deck.slug}: the deck does not exist, is in the trash or is not in the catalog of the studio, or the account of the token has no global role.`
    case 'stopped':
      return `The command stopped at ${deck.slug}.`
    case 'skipped':
      return `${deck.slug} was not changed: the command stopped at an earlier deck.`
  }
}

/** The text of `folders` for an account that sees no folder. */
export function noFolderMessage(address: string): string {
  return `The account of this token sees no folder on ${address}.`
}

/** The text of `default-folder` for a space without a default folder on this machine. */
export function noDefaultFolderMessage(address: string): string {
  return `This machine has no default folder for ${address}: set one with vignettes default-folder <path>.`
}

export type CliErrorCode
  = | 'missing-command'
    | 'unknown-command'
    | 'unknown-option'
    | 'missing-option-value'
    | 'unexpected-option-value'
    | 'unexpected-operand'
    | 'missing-operand'
    | 'missing-file'
    | 'unreadable-file'
    | 'not-utf8'
    | 'archive-refused'
    | 'unwritable-file'
    | 'pulled-link'
    | 'state-unreadable'
    | 'missing-instance'
    | 'missing-space'
    | 'unknown-space'
    | 'no-space'
    | 'unknown-instance'
    | 'invalid-instance'
    | 'insecure-instance'
    | 'unreadable-config'
    | 'keyring-unreadable'
    | 'secret-not-erased'
    | 'secret-missing'
    | 'registration-lost'
    | 'missing-token'
    | 'empty-token'
    | 'invalid-name'
    | 'name-taken'
    | 'already-signed-in'
    | 'not-signed-in'
    | 'not-registered'
    | 'token-in-environment'
    | 'token-refused'
    | 'token-forbidden'
    | 'route-refused'
    | 'route-unknown'
    | 'instance-redirect'
    | 'instance-unreachable'
    | 'instance-error'
    | 'instance-answer'
    | 'invalid-slug'
    | 'invalid-deck-name'
    | 'duplicate-slug'
    | 'slug-with-files'
    | 'folder-differs'
    | 'too-many-requests-planned'
    | 'read-scope'
    | 'folder-required'
    | 'folder-refused'
    | 'invalid-folder-slug'
    | 'folder-read-scope'
    | 'folder-taken'
    | 'folder-limit'
    | 'folder-parent-refused'
    | 'replaced-copy-differs'
    | 'too-many-token-requests'
    | 'too-many-invalid-tokens'
    | 'too-much-text'
    | 'digest-unchecked'
    | 'media-name-differs'
    | 'lifecycle-forbidden'
    | 'nothing-to-set'
    | 'alias-with-decks'
    | 'conflicting-options'
    | 'set-read-scope'
    | 'setting-refused'
    | 'invalid-comment-status'
    | 'invalid-comment-id'
    | 'empty-comment-body'
    | 'comment-too-long'
    | 'comment-read-scope'
    | 'deck-not-found'
    | 'comment-not-found'
    | 'comment-forbidden'
    | 'comment-limit-reached'
    | 'comment-refused'
    | 'too-many-comment-writes'
    | 'comment-reply-unconfirmed'
    | 'internal'
    | 'interrupted'

const CLI_ERRORS: Record<CliErrorCode, (...details: string[]) => string> = {
  'missing-command': () => 'Name a command: run vignettes --help for the list.',
  'unknown-command': name => `Unknown command “${name}”: run vignettes --help for the list.`,
  'unknown-option': (name, text) => `Unknown option “${name}”: run the command with --help for its options${text ? `, or write -- before a ${text} that starts with a dash` : ''}.`,
  'missing-option-value': name => `The option “${name}” takes a value: write ${name} <value>, or ${name}=<value> for one that starts with a dash.`,
  'unexpected-option-value': name => `The option “${name}” takes no value.`,
  'unexpected-operand': operand => `Unexpected argument “${operand}”: this command takes no other argument.`,
  'missing-operand': operand => `Give at least one <${operand}> after the command.`,
  'missing-file': file => `The file “${file}” does not exist.`,
  'unreadable-file': file => `The file “${file}” cannot be read.`,
  'not-utf8': file => `The file “${file}” is not written in UTF-8: save it in UTF-8, the encoding the studio reads.`,
  'archive-refused': (file, reason) => `The archive “${file}” cannot be read: ${reason}`,
  'unwritable-file': file => `The command line cannot write the file “${file}”.`,
  'state-unreadable': file => `The command line cannot read “${file}”, where it records the version each deck file comes from: remove it, then pull each deck of the folder again, or push it with --force.`,
  'pulled-link': file => `“${file}” is a symbolic link, is not a regular file or folder, or leads out of the folder: the command line writes a pulled deck and its images to files of the folder alone. Remove it, or give another folder with --out.`,
  'missing-instance': () => 'Name the instance with --instance <origin or name> or VIGNETTES_INSTANCE, or sign in with vignettes login --instance <origin>.',
  'missing-space': (origin, names) => `The account of this token is a member of several spaces on “${origin}”: name one of them with --space <name> (${names}).`,
  'unknown-space': (origin, name) => `The account of this token has no space “${name}” on “${origin}”: run vignettes whoami --instance ${origin} to read its spaces.`,
  'no-space': origin => `The account of this token is a member of no space on “${origin}”: open in the studio the space you are invited to, or ask the owner of a space for an invitation.`,
  'unknown-instance': name => `No registered instance is named “${name}”: give its origin, such as https://app.vignettes.io, or sign in to it with vignettes login.`,
  'invalid-instance': address => `“${address}” is not an address: write the origin of the instance, such as https://app.vignettes.io.`,
  'insecure-instance': address => `The address “${address}” does not start with https://: the command line sends a token over https only, or over http to localhost, 127.0.0.1 and [::1].`,
  'unreadable-config': file => `The file “${file}” cannot be read: fix or remove it.`,
  'keyring-unreadable': (origin, prefix) => `The keyring of the system holds the token ${prefix} of “${origin}” and cannot be read: unlock it, then run the command again. If it stays unreadable, revoke the token on the Access tokens page of the studio, then run vignettes logout --instance ${origin} --local.`,
  'secret-not-erased': origin => `The keyring of the system cannot erase the token of “${origin}”, which stays on this machine: unlock the keyring, then run vignettes logout again, or vignettes logout --instance ${origin} --local if it stays unreadable.`,
  'secret-missing': (origin, prefix) => `The instance “${origin}” is registered on this machine and its token ${prefix} is missing: run vignettes logout --instance ${origin}, then vignettes login --instance ${origin}.`,
  'registration-lost': (file, name, prefix) => `Another command rewrote ${file} at the same time, so “${name}” is not registered: revoke the token ${prefix} on the Access tokens page of the studio, then run vignettes login again.`,
  'missing-token': () => 'Give the token on the standard input with --token-stdin: the command asks no question with --json, with CI set or without a terminal.',
  'empty-token': () => 'The token is empty: paste the token the studio showed when you created it.',
  'invalid-name': name => `“${name}” cannot name an instance: write a name without “://” after --name.`,
  'name-taken': (name, origin) => `The name “${name}” stands for “${origin}” already: choose another one with --name.`,
  'already-signed-in': origin => `The instance “${origin}” is registered on this machine already: run vignettes logout --instance ${origin} first.`,
  'not-signed-in': origin => `No token of “${origin}” is kept on this machine: run vignettes login --instance ${origin}, or set VIGNETTES_TOKEN.`,
  'not-registered': origin => `No instance “${origin}” is registered on this machine.`,
  'token-in-environment': () => 'VIGNETTES_TOKEN is set: unset it before vignettes logout, which revokes the token kept on this machine.',
  'token-refused': origin => `The instance “${origin}” refuses the token: the token is unknown, revoked or expired.`,
  'token-forbidden': address => `“${address}” refuses this request to the token: its account or its scope lacks the right.`,
  'route-refused': (origin, path) => `The instance “${origin}” does not open ${path} to a token: it runs an earlier version of Vignettes. Update the instance, or ask the people who run it.`,
  'route-unknown': (origin, path) => `The instance “${origin}” does not know the route ${path}: check that the address is the origin of the instance.`,
  'instance-redirect': (origin, location) => `The instance “${origin}” redirects to “${location}”: the command line sends the token to the origin it was given only, so give the origin of the instance itself.`,
  'instance-unreachable': (origin, code) => `The instance “${origin}” cannot be reached (${code}).`,
  'instance-error': (origin, status) => `The instance “${origin}” answered with the status ${status}.`,
  'instance-answer': (origin, path) => `The answer of “${origin}” to ${path} has a form the command line does not read: the instance may run another version of Vignettes.`,
  'invalid-slug': (file, slug) => `“${slug}” cannot be the slug of ${file}: a slug holds letters, digits, dashes and underscores, and starts with a letter or a digit. Rename the file, or give --slug <slug> for a single file.`,
  'invalid-deck-name': name => `“${name}” cannot be the slug of a deck, an alias or the name of a bundle: a slug holds letters, digits, dashes and underscores, and starts with a letter or a digit.`,
  'duplicate-slug': slug => `Two files have the slug “${slug}”, letter case aside: push them under different names.`,
  'slug-with-files': () => '--slug names the deck of a single file: give one file with it.',
  'folder-differs': (file, folder, project) => `--folder names “${folder}” and the front matter of ${file} names “${project}”: give one folder.`,
  'too-many-requests-planned': (count, limit) => `This command would send up to ${count} requests, and an instance accepts ${limit} requests of a token in 5 minutes: run it on fewer decks at a time.`,
  'read-scope': origin => `The token sent to “${origin}” has the scope read, which publishes nothing: create a token of the scope write in the studio, or run the command with --dry-run.`,
  'folder-required': (address, slug) => `${slug} does not exist on “${address}”, and an account without a global role creates a deck in a folder: give --folder <folder> or the project key of the front matter, or set a default folder with vignettes default-folder <path>.`,
  'folder-refused': (address, folder, from) => `“${address}” has no folder “${folder}” in which this account may create a deck.${from === 'default'
    ? ' It is the default folder of the space on this machine: set another one with vignettes default-folder <path>, or give --folder <folder>.'
    : ''}`,
  'invalid-folder-slug': path => `“${path}” cannot name a folder: write folder or folder/subfolder, where each part holds letters, digits, dashes and underscores, and starts with a letter or a digit.`,
  'folder-read-scope': origin => `The token sent to “${origin}” has the scope read, which creates no folder: create a token of the scope write in the studio.`,
  'folder-limit': address => `“${address}” has reached its limit of folders, trash included: an owner of the space can make room by deleting a folder permanently in the studio.`,
  'folder-parent-refused': address => `“${address}” refuses the parent of this folder: it has no top-level folder of that slug outside the trash, or the instance runs a version of Vignettes without subfolders. Run vignettes folders to read its folders, or update the instance.`,
  'folder-taken': address => `“${address}” refuses this path: a folder holds it, one in the trash included, or the instance reserves it. Choose another path.`,
  'replaced-copy-differs': file => `${file} exists and holds another text than the draft this command would replace: move it, then run the command again.`,
  'too-many-token-requests': () => 'This token sent more than 300 requests in 5 minutes: wait 5 minutes before you run a command again.',
  'too-many-invalid-tokens': () => 'This address sent 20 refused tokens in 10 minutes, and the instance refuses every token from it for 10 minutes: check VIGNETTES_TOKEN or run vignettes login, then wait 10 minutes.',
  'too-much-text': origin => `The instance “${origin}” refuses more text from this account for a few minutes: wait 10 minutes, then run the command again.`,
  'digest-unchecked': (origin, slug) => `The instance ${origin} did not confirm the digest of the text this command sent, so it may run a version without this check: update the instance before pushing. The draft of ${slug} may hold the sent text, and its published version may differ from it; run vignettes pull ${slug} to read the published version, and vignettes pull ${slug} --draft to read the draft.`,
  'media-name-differs': () => 'The instance names images differently from this version of the command line; update it.',
  'lifecycle-forbidden': (address, slug) => `“${address}” refuses to change the state of ${slug}: the deck does not exist or is in the trash, or the token has the scope read, or its account has no global role.`,
  'nothing-to-set': () => 'Name a setting to change: --folder, --alias, --family, --variant or --replaced-by, or their --no- form to clear it.',
  'alias-with-decks': () => '--alias sets the stable address of a single deck: give one slug with it.',
  'conflicting-options': (option, negation) => `${option} and ${negation} contradict each other: give one of the two.`,
  'set-read-scope': origin => `The token sent to “${origin}” has the scope read, which changes no setting: create a token of the scope write in the studio.`,
  'setting-refused': (origin, detail) => `The instance “${origin}” refuses this setting to a token (${detail}): it runs an earlier version of Vignettes. Update the instance, or ask the people who run it.`,
  'invalid-comment-status': value => `Unknown comment status “${value}”: write open, resolved or all.`,
  'invalid-comment-id': value => `“${value}” is not a comment thread id: write a positive integer.`,
  'empty-comment-body': () => 'The comment message is empty: write a non-empty text.',
  'comment-too-long': (length, limit) => `The comment message holds ${length} characters, and a comment holds ${limit} at most: shorten it, or send it in several replies.`,
  'comment-read-scope': origin => `The token sent to “${origin}” has the scope read, which cannot reply to or resolve comments: create a token of the scope write in the studio.`,
  'deck-not-found': (address, slug) => `“${address}” has no published deck “${slug}” whose comments this account may read.`,
  'comment-not-found': (address, slug, id) => `The deck “${slug}” on “${address}” has no comment thread #${id}.`,
  'comment-forbidden': (address, slug, detail) => `“${address}” refuses this comment action on ${slug}: ${detail}.`,
  'comment-limit-reached': (address, slug, id) => `Thread #${id} of ${slug} on “${address}” has reached its reply limit.`,
  'comment-refused': (address, detail) => `“${address}” refused the comment request: ${detail}.`,
  'too-many-comment-writes': () => 'This account reached the limit of 60 comment actions in 10 minutes, replies and status changes included: wait 10 minutes before the next one.',
  'comment-reply-unconfirmed': (slug, id, reason) => `The reply may be on thread #${id} of ${slug}: ${reason} Run vignettes comments ${slug} before you send it again.`,
  'internal': detail => `Internal error of the command line: ${detail}`,
  'interrupted': () => 'Stopped by Ctrl+C.',
}

/** An issue of a command, by its code; `details` name what the message is about. */
export class CliError extends Error {
  readonly code: CliErrorCode

  constructor(code: CliErrorCode, ...details: string[]) {
    super(CLI_ERRORS[code](...details))
    this.code = code
  }
}

/** Why an archive is refused, as a sentence that says what to do. */
export function archiveProblemMessage(archive: ArchiveProblem): string {
  switch (archive.problem) {
    case 'archive-too-large':
      return `it holds more than ${MAX_ARCHIVE_MEGABYTES} MB, or its entries decompress to more. Remove images from the deck.`
    case 'archive-unreadable':
      return 'it is no zip file, or a truncated or damaged one. Download or write the archive again.'
    case 'too-many-images':
      return `it holds more than ${MAX_ARCHIVE_IMAGES} images. Remove images from the deck.`
    case 'entry-too-large':
      return `“${archive.name}” decompresses past the size of its kind of file: ${MAX_MEDIA_MEGABYTES} MB for an image. Reduce it.`
    case 'unsafe-name':
      return `the name “${archive.name}” is absolute, holds a backslash, a . or .. segment, or is not UTF-8. Write the archive again with the studio or a zip tool.`
    case 'duplicate-entry':
      return `it holds “${archive.name}” twice. Write the archive again.`
    case 'unknown-entry':
      return `it holds “${archive.name}”, while an archive holds <slug>.md, vignettes.json and the images of media/ named by their digest. Remove that file.`
    case 'two-decks':
      return `it holds a second deck file, “${archive.name}”. Keep one .md file at the root.`
    case 'invalid-slug':
      return `“${archive.name}” cannot name a deck: a slug holds letters, digits, dashes and underscores, and starts with a letter or a digit. Rename the file.`
    case 'no-deck':
      return 'it holds no .md file at its root.'
    case 'deck-not-utf8':
      return 'its deck file is not written in UTF-8: save it in UTF-8, the encoding the studio reads.'
    case 'image-misnamed':
      return `the bytes of “${archive.name}” are not the image its name gives: the name of an image of media/ is the digest of its bytes. Download the archive again, or push the folder of the deck.`
    case 'description-missing':
      return 'it holds no vignettes.json at its root. Download the archive again from the studio.'
    case 'description-invalid':
      return 'its vignettes.json cannot be read. Download the archive again from the studio.'
    case 'origin-invalid':
      return 'the version its vignettes.json names has a form this command line does not read. Download the archive again from the studio.'
    case 'format-unknown':
      return 'its vignettes.json names a version of the format this command line does not know: update the command line.'
  }
}
