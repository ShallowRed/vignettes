import type { ImageType } from '@vignettes/core/media'
import type { PulledFileMode, StagedMedia } from '../files.ts'
import type { DeckContext, PullAction } from '../messages.ts'
import type { ExitCode } from '../output.ts'
import type { DeckOutcome, FailedAnswer } from '../push-plan.ts'
import type { CommandRun } from '../usage.ts'
import { Buffer } from 'node:buffer'
import { join, resolve } from 'node:path'
import { deckImageSources, PULLED_MEDIA_FOLDER, withImageSources, withPulledImages } from '@vignettes/core/deck'
import { sha256Hex, textDigest } from '@vignettes/core/digest'
import { IMAGE_MIME_TYPES, imageExtFor, isMediaName, MAX_MEDIA_BYTES, mediaName } from '@vignettes/core/media'
import manifest from '../../package.json' with { type: 'json' }
import { CURRENT_TOKEN, DECK_DRAFT, DECK_MARKDOWN, MEDIA_FILE } from '../api.ts'
import { commitMedia, dropMedia, localMedia, readPulled, readState, stageMedia, STATE_FILE, writeBase, writePulled } from '../files.ts'
import { CliError, passwordMessage, pullActionMessage, pulledImageDiffersMessage, pushProblemMessage, readOnlyDraftMessage } from '../messages.ts'
import { asCliError, EXIT_CODES, exitCodeOf } from '../output.ts'
import { deckOutcome, mediaOutcome, outcomeExit, TOKEN_REQUEST_LIMIT } from '../push-plan.ts'
import { callDeckRoute, callInstance, callMarkdown, callMedia } from '../remote.ts'
import { checkSlugs } from '../slugs.ts'
import { resolveTarget } from '../target.ts'

/** A deck in the `--json` document of `pull`. */
export interface PullResult {
  slug: string
  /** The file the command writes. */
  file: string
  action: PullAction
  url: string
  message: string
  /** The copy of the local file that `--force` replaced. */
  replaced?: string
  /** The copies of the local images of `media/` that `--force` replaced. */
  replacedImages?: string[]
  warnings: { code: 'state-unwritten' | 'image-unpulled', message: string }[]
  error?: { code: string, message: string }
}

const ACTION_EXIT: Record<PullAction, ExitCode> = {
  'written': EXIT_CODES.success,
  'identical': EXIT_CODES.success,
  'local-differs': EXIT_CODES.conflict,
  'forbidden': EXIT_CODES.permission,
  'refused': EXIT_CODES.usage,
  'stopped': EXIT_CODES.instance,
  'skipped': EXIT_CODES.success,
}

/**
 * Writes the published version of each deck, or with `--draft` its draft, to
 * `<slug>.md` in the folder `--out` names or the current one, with the bytes
 * the instance sends. A local file with another text stays, unless `--force`,
 * which copies it first. Each uploaded image the text cites by `/media/<name>`
 * is downloaded to `media/<name>` beside the file, which cites it there.
 */
export const pull: CommandRun = async ({ operands, options, environment, output, keyring, fetch }) => {
  checkSlugs(operands)
  const draft = Boolean(options.draft)
  const force = Boolean(options.force)
  const folder = resolve((options.out as string | undefined) ?? '.')
  // A state file that cannot be read stops the command before its first request.
  await readState(folder)
  const { origin, token } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const call = { origin, token, fetch }
  await callInstance(CURRENT_TOKEN, call)

  const results: PullResult[] = []
  let exit: ExitCode = EXIT_CODES.success
  let stopped = false
  // The requests of the command, `GET /api/tokens/current` included, against the limit of a token.
  let requests = 1
  for (const slug of operands) {
    const deck: DeckContext & { file: string, draft: boolean } = { slug, url: `${origin}/edit/${slug}`, origin, cli: manifest.version, file: resolve(folder, `${slug}.md`), draft }
    const result: PullResult = { slug, file: deck.file, action: 'skipped', url: deck.url, message: '', warnings: [] }
    const end = (action: PullAction, over: Partial<PullResult> = {}, code: ExitCode = ACTION_EXIT[action]) => {
      Object.assign(result, { action, message: pullActionMessage(action, deck) }, over)
      if (exit === EXIT_CODES.success)
        exit = code
    }
    results.push(result)
    if (stopped) {
      end('skipped')
      continue
    }
    requests += draft ? 2 : 1
    /** A failure of the instance on a read, which stops the command. */
    const stop = (outcome: Extract<DeckOutcome, { action: 'stopped' }>, detail: string) => {
      const error = outcome.code === 'too-many-token-requests' || outcome.code === 'too-many-invalid-tokens' ? new CliError(outcome.code) : new CliError(outcome.code, origin, detail)
      end('stopped', { error: { code: error.code, message: error.message } }, outcomeExit(outcome).exit)
      stopped = true
    }
    /** A failed read of the deck: refused, or a failure of the instance, which stops the command. */
    const unread = (route: 'read' | 'markdown', failure: FailedAnswer, detail: string) => {
      const outcome = deckOutcome(route, failure)
      if (outcome.action === 'absent' || outcome.action === 'forbidden') {
        const status = failure.kind === 'status' ? failure.status : 0
        const message = outcome.action === 'forbidden' && outcome.reason === 'password' ? passwordMessage(deck) : draft && status === 403 ? readOnlyDraftMessage(deck) : undefined
        end('forbidden', message ? { message } : {})
        return
      }
      // A read of a deck neither conflicts nor refuses a body: any other answer is a failure of the instance.
      stop(outcome.action === 'stopped' ? outcome : { action: 'stopped', code: 'instance-error' }, detail)
    }
    // The draft read first gives the published version the file comes from: a
    // publication between the two reads leaves an older one, which stops the
    // next push at worst.
    let published: string | null | undefined
    if (draft) {
      const state = await callDeckRoute(DECK_DRAFT, call, { slug, query: 'draft' })
      if (!state.ok) {
        unread('read', state.failure, state.detail)
        continue
      }
      published = state.answer.publishedRaw === null ? null : await textDigest(state.answer.publishedRaw)
    }
    const read = await callMarkdown(DECK_MARKDOWN, call, { slug, ...(draft && { query: 'draft' }) })
    if (!read.ok) {
      unread('markdown', read.failure, read.detail)
      continue
    }
    const staged: StagedMedia[] = []
    try {
      const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(read.answer)
      const names = [...new Set(deckImageSources(text).flatMap(({ source, placed, value }) => {
        const name = value.slice('/media/'.length)
        return source.kind === 'uploaded' && placed && value.startsWith('/media/') && isMediaName(name) ? [name] : []
      }))]
      // An image of `media/` whose bytes give its name is the image of the instance: it needs no request.
      const present = new Set<string>()
      const differing = new Set<string>()
      for (const name of names) {
        const local = await localMedia(folder, name)
        if (local && await isImageNamed(local, name))
          present.add(name)
        else if (local)
          differing.add(name)
      }
      const missing = names.filter(name => !present.has(name))
      requests += missing.length
      if (requests > TOKEN_REQUEST_LIMIT) {
        const error = new CliError('too-many-requests-planned', String(requests), String(TOKEN_REQUEST_LIMIT))
        end('stopped', { error: { code: error.code, message: error.message } }, EXIT_CODES.usage)
        stopped = true
        continue
      }
      const unpulled: string[] = []
      let failed: { outcome: Exclude<ReturnType<typeof mediaOutcome>, 'unpulled'>, detail: string } | undefined
      for (const name of missing) {
        const got = await callMedia(MEDIA_FILE, call, name, MAX_MEDIA_BYTES)
        if (!got.ok) {
          const outcome = mediaOutcome(got.failure)
          if (outcome === 'unpulled') {
            unpulled.push(name)
            continue
          }
          failed = { outcome, detail: got.detail }
          break
        }
        if ('tooLarge' in got.answer || !await isImageNamed(got.answer.bytes, name)) {
          unpulled.push(name)
          continue
        }
        staged.push(await stageMedia(folder, name, got.answer.bytes))
      }
      if (failed) {
        stop(failed.outcome, failed.detail)
        continue
      }
      const pulled = new Set([...present, ...staged.map(image => image.name)])
      const local = new TextEncoder().encode(withPulledImages(text, pulled))
      // A local file that reads as the text received once its images of `media/` are cited by their
      // address again is the same text: the file of an earlier pull, or one whose images came since.
      const existing = await readPulled(folder, slug)
      let mode: PulledFileMode = force ? 'force' : 'keep'
      if (existing && !Buffer.from(existing).equals(Buffer.from(local))) {
        const cited = new Map([...pulled].map(name => [`${PULLED_MEDIA_FOLDER}/${name}`, name]))
        if (withImageSources(new TextDecoder('utf-8', { ignoreBOM: true }).decode(existing), cited).text === text)
          mode = 'overwrite'
      }
      const replacedImage = staged.find(image => differing.has(image.name))
      if (!force && (replacedImage || (existing && mode === 'keep' && !Buffer.from(existing).equals(Buffer.from(local))))) {
        end('local-differs', replacedImage ? { message: pulledImageDiffersMessage(deck, join(folder, PULLED_MEDIA_FOLDER, replacedImage.name)) } : {})
        continue
      }
      const replacedImages: string[] = []
      while (staged.length) {
        const copy = await commitMedia(folder, staged[0]!, force)
        staged.shift()
        if (copy)
          replacedImages.push(copy)
      }
      const written = await writePulled(folder, slug, local, mode)
      end(written.state, { ...(written.replaced && { replaced: written.replaced }), ...(replacedImages.length && { replacedImages }) })
      result.warnings.push(...unpulled.map(name => ({ code: 'image-unpulled' as const, message: pushProblemMessage('image-unpulled', `/media/${name}`, deck) })))
      if (written.state === 'local-differs')
        continue
      const received = await sha256Hex(read.answer)
      await writeBase(folder, origin, slug, draft ? { published: published ?? null, draft: received } : { published: received }).catch(() => {
        result.warnings.push({ code: 'state-unwritten', message: pushProblemMessage('state-unwritten', join(folder, STATE_FILE), deck) })
      })
    }
    catch (error) {
      const { code, message } = asCliError(error)
      end('refused', { error: { code, message } }, exitCodeOf(error))
    }
    finally {
      await Promise.all(staged.map(dropMedia))
    }
  }
  output.print(results.flatMap(result => [
    `${result.slug}  ${result.action}  ${result.message}`,
    ...(result.error ? [`  ${result.error.message}`] : []),
    ...(result.replaced ? [`  The replaced file is kept in ${result.replaced}.`] : []),
    ...(result.replacedImages ?? []).map(copy => `  The replaced image is kept in ${copy}.`),
    ...result.warnings.map(warning => `  warning  ${warning.code}  ${warning.message}`),
  ]).join('\n'))
  output.finish(results, exit)
}

/** Whether `bytes` are the image an instance stores under `name`: the name `mediaName` gives them with the type of its extension. */
async function isImageNamed(bytes: Uint8Array, name: string): Promise<boolean> {
  const type = IMAGE_MIME_TYPES.find(mime => imageExtFor(mime) === name.slice(name.lastIndexOf('.') + 1))
  return type !== undefined && await mediaName(bytes, type as ImageType) === name
}
