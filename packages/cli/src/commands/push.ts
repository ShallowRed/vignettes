import type { Base } from '@vignettes/core/digest'
import type { MediaRefusal } from '@vignettes/core/media'
import type { DeckState } from '../files.ts'
import type { LocalDeck } from '../local-deck.ts'
import type { AheadContext, DeckContext } from '../messages.ts'
import type { ExitCode } from '../output.ts'
import type { DeckOutcome, PlannedAction, PushAction, PushProblemCode, RemoteCase, RemoteDraft } from '../push-plan.ts'
import type { DeckAnswer, RemoteCall } from '../remote.ts'
import type { OpenSpace } from '../space.ts'
import type { Storage } from '../storage.ts'
import type { CommandRun } from '../usage.ts'
import type { CheckedProblem } from './check.ts'
import { join } from 'node:path'
import { blockingProblems, folderSegments, isArchiveFileName, splitFrontmatter } from '@vignettes/core/deck'
import { textDigest } from '@vignettes/core/digest'
import { MEDIA_REFUSALS } from '@vignettes/core/media'
import manifest from '../../package.json' with { type: 'json' }
import { CREATE_DECK, DECK_DRAFT, PROJECTS, PUBLISH_DECK, SAVE_DRAFT, UPLOAD_MEDIA } from '../api.ts'
import { registerKnownComponents } from '../components.ts'
import { baseOf, deckFolder, otherKeysOf, readState, STATE_FILE, writeBase, writeReplacedCopy } from '../files.ts'
import { localDeckSlug, readLocalDeck, withCheckProblems } from '../local-deck.ts'
import { CliError, passwordMessage, pushActionMessage, pushProblemMessage } from '../messages.ts'
import { asCliError, EXIT_CODES, exitCodeOf } from '../output.ts'
import { ACTION_EXIT_CODES, archiveBase, canCreateDeckIn, classifyRemote, deckOutcome, digestOutcome, isDraftSeen, isPublishedAhead, outcomeExit, planDeck, plannedWrites, planWarnings, refusalReason, requestBudget, stopError, TOKEN_REQUEST_LIMIT } from '../push-plan.ts'
import { callDeckRoute, IMAGE_TIMEOUT_MS } from '../remote.ts'
import { checkSlugs } from '../slugs.ts'
import { spaceKey } from '../space-key.ts'
import { openSpace } from '../space.ts'
import { checked, problemLine } from './check.ts'

/** A problem of a result of `push`: one of the deck, or one the instance or the options give. */
type PushProblem = CheckedProblem | { severity: 'error' | 'warning', code: PushProblemCode, message: string }

/** A deck in the `--json` document of `push`. */
export interface PushResult {
  file: string
  slug: string
  action: PushAction
  /** The address of the deck in the editor of the studio. */
  url: string
  message: string
  problems: PushProblem[]
  warnings: { code: PushProblemCode, message: string }[]
  /** With `--dry-run`: the writes the command would send, in their order. */
  writes?: string[]
  /** The local images the command sent, or with `--dry-run` would send, with the name the instance gives them. */
  files?: { path: string, name: string }[]
  /** The copy of the draft that `--force` replaced. */
  replaced?: string
  /** For `create` and `created`: the folder of the deck, or null for a deck without a folder. */
  folder?: string | null
  /** The error that stopped the deck or the command. */
  error?: { code: string, message: string }
}

interface Deck {
  file: string
  slug: string
  folder: string | undefined
  local: LocalDeck
  /** The folder of the file, its links resolved, which holds its state file. */
  home: string
  /** The state file of that folder, read before the first request; none for an archive, which gives its base in its description. */
  state: DeckState | undefined
}

/** A folder of `GET /api/projects`, with the grant of the account on it and whether it may create a deck there. */
interface Folder {
  slug: string
  myGrant?: string
  canCreateDeck?: boolean
}

/** A result, the exit code it gives the command, and whether it stops the command. */
interface Pushed {
  result: PushResult
  exit: ExitCode
  stops: boolean
}

function projectOf(raw: string) {
  const { project } = splitFrontmatter(raw).data
  return typeof project === 'string' && project ? project : undefined
}

/** The slug of each file: `--slug` for a single file, else its name without `.md` or the slug of its archive, read before. */
function deckSlugs(files: string[], option: string | undefined, archiveSlugs: ReadonlyMap<string, string>): string[] {
  if (option !== undefined && files.length > 1)
    throw new CliError('slug-with-files')
  const slugs = files.map(file => option ?? archiveSlugs.get(file) ?? localDeckSlug(file))
  checkSlugs(slugs, files)
  return slugs
}

/** The folder a deck to create names: `--folder`, else the project key of the file; both, and different, stop the command. */
function folderOf(file: string, raw: string, option: string | undefined): string | undefined {
  const project = projectOf(raw)
  if (option && project && option !== project)
    throw new CliError('folder-differs', file, option, project)
  return option || project
}

const writeText = ({ method, path }: { method: string, path: string }) => `${method} ${path}`

function report(results: PushResult[], dryRun: boolean): string {
  return results.flatMap(result => [
    `${result.file}  ${result.action}  ${result.message}`,
    ...result.problems.filter(problem => problem.severity !== 'info').map(problem => 'line' in problem
      ? `  ${problemLine(result.file, problem)}`
      : `  ${problem.severity}  ${problem.code}  ${problem.message}`),
    ...(result.files ?? []).map(({ path, name }) => `  ${dryRun ? 'Would send' : 'Sent'} ${path} as /media/${name}.`),
    ...result.warnings.map(warning => `  warning  ${warning.code}  ${warning.message}`),
    ...(result.error ? [`  ${result.error.message}`] : []),
    ...(result.replaced ? [`  The replaced draft is kept in ${result.replaced}.`] : []),
    ...(result.writes ? result.writes.map(write => `  ${write}`) : []),
  ]).join('\n')
}

/**
 * Pushes each deck file to the instance and publishes it, one deck after the
 * other: it checks every file first, the checks of the extensions included,
 * and sends nothing when one has an error.
 * A refusal of a deck lets the next decks go; a refusal of the token or a
 * failure of the instance stops the command, and the next decks are skipped.
 */
export const push: CommandRun = async (input) => {
  const { operands, options, output, fetch } = input
  registerKnownComponents()
  const dryRun = Boolean(options['dry-run'])
  const force = Boolean(options.force)
  const folderOption = options.folder as string | undefined
  if (folderOption !== undefined && !folderSegments(folderOption))
    throw new CliError('invalid-folder-slug', folderOption)
  // An archive gives its slug: it is read before the slugs are checked.
  const archives = new Map<string, LocalDeck>()
  for (const file of operands.filter(isArchiveFileName))
    archives.set(file, await readLocalDeck(file))
  const slugs = deckSlugs(operands, options.slug as string | undefined, new Map([...archives].map(([file, local]) => [file, local.slug])))
  const decks: Deck[] = []
  const states = new Map<string, DeckState>()
  for (const [index, file] of operands.entries()) {
    const local = archives.get(file) ?? await readLocalDeck(file)
    const home = await deckFolder(file)
    if (!local.archive && !states.has(home))
      states.set(home, await readState(home))
    decks.push({ file, slug: slugs[index]!, folder: folderOf(file, local.raw, folderOption), local, home, state: states.get(home) })
  }
  // The addresses of the checks are read before the first request to the instance.
  const checkedDecks = await withCheckProblems(decks.map(deck => deck.local), fetch)
  decks.forEach((deck, index) => deck.local = checkedDecks[index]!)

  const failed = decks.filter(deck => blockingProblems(deck.local.problems).length > 0)
  if (failed.length) {
    const results = decks.map(deck => ({
      file: deck.file,
      slug: deck.slug,
      action: failed.includes(deck) ? 'refused' as const : 'skipped' as const,
      url: '',
      message: '',
      problems: deck.local.problems.map(checked),
      warnings: [],
    }))
    for (const result of results)
      result.message = pushActionMessage(result.action, { slug: result.slug, url: '', origin: '', address: '', cli: manifest.version })
    output.print(report(results, dryRun))
    return output.finish(results, EXIT_CODES.deckError)
  }
  const budget = requestBudget(decks.map(deck => deck.local.images.length))
  if (budget > TOKEN_REQUEST_LIMIT)
    throw new CliError('too-many-requests-planned', String(budget), String(TOKEN_REQUEST_LIMIT))

  const { call, key, spaceOptions, placeOf, role, scope, storage } = await openSpace(input)
  if (scope === 'read' && !dryRun)
    throw new CliError('read-scope', call.origin)
  const privileged = role === 'editor'
  let projects: Promise<DeckAnswer<Folder[]>> | undefined
  let fallback: ReturnType<Storage['defaultFolder']> | undefined

  const results: PushResult[] = []
  let exit: ExitCode = EXIT_CODES.success
  let stopped = false
  for (const deck of decks) {
    const context: DeckContext = { slug: deck.slug, url: `${call.address}/edit/${deck.slug}`, origin: call.origin, address: call.address, cli: manifest.version }
    if (stopped) {
      results.push({ file: deck.file, slug: deck.slug, action: 'skipped', url: context.url, message: pushActionMessage('skipped', context), problems: [], warnings: [] })
      continue
    }
    const pushed = await pushDeck(deck, {
      call,
      key,
      spaceOptions,
      placeOf,
      context,
      dryRun,
      force,
      privileged,
      folderOption: Boolean(folderOption),
      projects: () => projects ??= callDeckRoute(PROJECTS, call, {}),
      defaultFolder: () => fallback ??= storage.defaultFolder(key),
    })
    results.push(pushed.result)
    if (exit === EXIT_CODES.success)
      exit = pushed.exit
    stopped = pushed.stops
  }
  output.print(report(results, dryRun))
  output.finish(results, exit)
}

interface DeckRun {
  call: RemoteCall
  /** The key of the space in the files of this machine, from `openSpace`. */
  key: string
  spaceOptions: OpenSpace['spaceOptions']
  placeOf: OpenSpace['placeOf']
  context: DeckContext
  dryRun: boolean
  force: boolean
  privileged: boolean
  folderOption: boolean
  /** The answer of `GET /api/projects`, read once for the first deck to create. */
  projects: () => Promise<DeckAnswer<Folder[]>>
  /** The default folder of the space in `folders.json`, read once for the first deck to create that names no folder. */
  defaultFolder: () => Promise<string | undefined>
}

/** The steps of one deck: read, plan, then create, upload, save and publish. */
async function pushDeck(deck: Deck, run: DeckRun): Promise<Pushed> {
  const { call, context, key } = run
  const { local, slug } = deck
  const result: PushResult = { file: deck.file, slug, action: 'skipped', url: context.url, message: '', problems: local.problems.map(checked), warnings: [] }

  // The file and its record, which the message of `published-ahead` names.
  let fileRecord: AheadContext | undefined
  // The folder of a deck to create, null for none.
  let folder: string | null = null
  const done = (action: PushAction, over: Partial<PushResult> = {}, exit: ExitCode = ACTION_EXIT_CODES[action], stops = false): Pushed => {
    const creation = action === 'create' || action === 'created' ? { folder } : {}
    Object.assign(result, { action, message: pushActionMessage(action, context, fileRecord, folder) }, creation, over)
    return { result, exit, stops }
  }
  /** A refusal of the command line for this deck, such as a copy it cannot write: code 2, and the next decks go. */
  const refusedHere = (error: unknown): Pushed => {
    const { code, message } = asCliError(error)
    return done('refused', { error: { code, message } }, exitCodeOf(error))
  }
  // A 404 is an absent deck on the first read alone: elsewhere it is a refusal.
  const failure = (answered: DeckOutcome, detail: string, path?: string, reason?: MediaRefusal): Pushed => {
    const outcome = answered.action === 'absent' ? { action: 'forbidden', reason: 'refused' } as const : answered
    const { exit, stops } = outcomeExit(outcome)
    if (outcome.action === 'stopped') {
      const error = stopError(outcome, context.origin, outcome.code === 'digest-unchecked' ? slug : detail)
      return done(outcome.code === 'digest-unchecked' ? 'digest-unchecked' : 'stopped', { error: { code: error.code, message: error.message } }, exit, stops)
    }
    if (outcome.action === 'refused') {
      const message = pushProblemMessage(outcome.problem, outcome.problem === 'image-refused' ? `${path}: ${detail}${reason ? ` (reason ${reason})` : ''}` : detail, context)
      result.problems.push({ severity: 'error', code: outcome.problem, message })
      return done('refused', {}, exit)
    }
    return done(outcome.action, outcome.action === 'forbidden' && outcome.reason === 'password' ? { message: passwordMessage(context) } : {}, exit)
  }

  const read = await callDeckRoute(DECK_DRAFT, call, { slug, query: 'draft' })
  let state: RemoteDraft | null = null
  if (read.ok) {
    state = read.answer
  }
  else {
    const outcome = deckOutcome('read', read.failure)
    if (outcome.action !== 'absent')
      return failure(outcome, read.detail)
  }

  const sent = local.sent
  const sentDigest = await textDigest(sent)
  // The published version and the draft the instance holds, against the ones the file was pulled or pushed from.
  const base: Base | undefined = deck.state ? baseOf(deck.state, key, slug) : archiveBase(local.origin, key, slug)
  const publishedDigest = state?.publishedRaw == null ? null : await textDigest(state.publishedRaw)
  const draftSeen = state?.from === 'draft' && isDraftSeen(base, await textDigest(state.content))
  const ahead = state !== null && isPublishedAhead(base, publishedDigest, sentDigest)
  const remote: RemoteCase = classifyRemote(sent, state, draftSeen)
  const action: PlannedAction = planDeck(remote, { force: run.force, privileged: run.privileged, sent, ahead })
  result.warnings = planWarnings({ raw: local.raw, sent, state, remote, action, folder: run.folderOption })
    .map(({ code, value }) => ({ code, message: pushProblemMessage(code, value ?? '', context) }))

  if (action === 'create') {
    let fromDefault = false
    if (deck.folder) {
      folder = deck.folder
    }
    else {
      try {
        folder = await run.defaultFolder() ?? null
      }
      catch (error) {
        return refusedHere(error)
      }
      fromDefault = folder !== null
    }
    if (!run.privileged && !folder)
      return refusedHere(new CliError('folder-required', context.address, slug))
    if (folder) {
      // A failure of the list stops this deck as a failure of its own route, and keeps the results of the decks before it.
      const listed = await run.projects()
      if (!listed.ok)
        return failure(deckOutcome('projects', listed.failure), listed.detail)
      const found = listed.answer.find(project => project.slug === folder)
      if (!found || !canCreateDeckIn(found, run.privileged)) {
        const error = new CliError('folder-refused', context.address, folder, ...(fromDefault ? ['default'] : []))
        return done('forbidden', { error: { code: error.code, message: error.message } })
      }
    }
  }

  const others = deck.state ? otherKeysOf(deck.state, key, slug) : local.origin?.slug === slug ? [spaceKey(local.origin.instance, local.origin.space)] : []
  fileRecord = { file: deck.file, folder: deck.home, recorded: base !== undefined, archive: local.archive, ...(!base && others[0] && { elsewhere: { ...run.placeOf(others[0]), options: run.spaceOptions } }) }
  if (run.dryRun) {
    const writes = plannedWrites(slug, remote, action, local.images.map(image => image.name)).map(writeText)
    return done(action, { writes, files: local.images.map(({ path, name }) => ({ path, name })) })
  }
  if (action === 'unpublished-draft' || action === 'creation-unfinished' || action === 'published-ahead')
    return done(action)

  /** The base of the text sent, recorded once the instance holds it as its published version, beside a deck file; a failure is a warning. */
  const recorded = async (outcome: 'created' | 'published' | 'identical'): Promise<Pushed> => {
    if (local.archive)
      return done(outcome)
    try {
      await writeBase(deck.home, key, slug, { published: sentDigest, draft: sentDigest })
    }
    catch {
      result.warnings.push({ code: 'state-unwritten', message: pushProblemMessage('state-unwritten', join(deck.home, STATE_FILE), context) })
    }
    return done(outcome)
  }

  if (action === 'create') {
    const created = await callDeckRoute(CREATE_DECK, call, { json: { slug, raw: sent, ...(folder && { project: folder }) } })
    if (!created.ok)
      return failure(deckOutcome('create', created.failure), created.detail)
  }

  if (local.images.length)
    result.files = []
  for (const image of local.images) {
    // A file leaves the machine with its request, whatever the answer.
    result.files!.push({ path: image.path, name: image.name })
    const form = new FormData()
    form.append('file', new Blob([image.data as Uint8Array<ArrayBuffer>], { type: image.type }), image.name)
    const uploaded = await callDeckRoute(UPLOAD_MEDIA, call, { query: `deck=${encodeURIComponent(slug)}`, form, timeout: IMAGE_TIMEOUT_MS })
    if (!uploaded.ok)
      return failure(deckOutcome('image', uploaded.failure), uploaded.detail, image.path, refusalReason(uploaded.failure, MEDIA_REFUSALS))
    if (uploaded.answer.src !== `/media/${image.name}`) {
      const error = new CliError('media-name-differs')
      return done('stopped', { error: { code: error.code, message: error.message } }, EXIT_CODES.instance, true)
    }
  }
  if (action === 'identical')
    return recorded('identical')

  if (action === 'create') {
    const reread = await callDeckRoute(DECK_DRAFT, call, { slug, query: 'draft' })
    if (!reread.ok)
      return failure(deckOutcome('reread', reread.failure), reread.detail)
    // Someone may write in the deck while its images go: the draft read again must be the text sent or its creation draft.
    const created = classifyRemote(sent, reread.answer)
    if (created !== 'draft-is-creation' && created !== 'draft-is-sent')
      return done('conflict')
    state = reread.answer
  }

  if (remote !== 'draft-is-sent') {
    const draftDigest = state?.from === 'draft' ? await textDigest(state.content) : null
    if (remote === 'foreign-draft' && run.force && state) {
      try {
        result.replaced = await writeReplacedCopy(deck.home, slug, state.stamp, state.content)
      }
      catch (error) {
        return refusedHere(error)
      }
    }
    const saved = await callDeckRoute(SAVE_DRAFT, call, { slug, json: { raw: sent, stamp: state?.stamp ?? null, publishedVersion: state?.publishedVersion ?? null, draftDigest } })
    if (!saved.ok)
      return failure(deckOutcome('save', saved.failure), saved.detail)
    const unchecked = digestOutcome(draftDigest, saved.answer.draftDigest)
    if (unchecked)
      return failure(unchecked, '')
  }

  // The publication replaces the published version this command read and no other: the instance refuses it with a 409 otherwise.
  const published = await callDeckRoute(PUBLISH_DECK, call, { slug, json: { digest: sentDigest, expectedPublished: publishedDigest } })
  if (!published.ok)
    return failure(deckOutcome('publish', published.failure), published.detail)
  const unchecked = digestOutcome(sentDigest, published.answer.digest) ?? digestOutcome(publishedDigest, published.answer.expectedPublished)
  if (unchecked)
    return failure(unchecked, '')
  if (published.answer.keptPrivate)
    result.warnings.push({ code: 'kept-private', message: pushProblemMessage('kept-private', '', context) })
  return recorded(action === 'create' ? 'created' : 'published')
}
