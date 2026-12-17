import type { DeckSettings, SET_DECK_META_FIELDS } from '../api.ts'
import type { SetAction } from '../messages.ts'
import type { ExitCode } from '../output.ts'
import type { CommandRun } from '../usage.ts'
import { folderSegments, isDeckSlug } from '@vignettes/core/deck'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'
import { CURRENT_TOKEN, ROUTE_REFUSED, SET_DECK_META, settingsOf, TOKEN_FIELD_REFUSED_PREFIX } from '../api.ts'
import { CliError, setActionMessage } from '../messages.ts'
import { EXIT_CODES } from '../output.ts'
import { asStop, deckOutcome, outcomeExit, refusalReason, stopError, TOKEN_REQUEST_LIMIT } from '../push-plan.ts'
import { callDeckRoute, callInstance } from '../remote.ts'
import { resolveTarget } from '../target.ts'

/** A deck in the `--json` document of `set`: its settings after the command for `set` and `would-set`. */
export interface SetResult extends Partial<DeckSettings> {
  slug: string
  action: SetAction
  message: string
  error?: { code: string, message: string }
}

/** Each option of `set`, the field of the instance it sends and the option that clears it. */
const SETTINGS: { option: string, negation: string, field: typeof SET_DECK_META_FIELDS[number] }[] = [
  { option: 'folder', negation: 'no-folder', field: 'project' },
  { option: 'alias', negation: 'no-alias', field: 'alias' },
  { option: 'family', negation: 'no-family', field: 'family' },
  { option: 'variant', negation: 'no-variant', field: 'variantLabel' },
  { option: 'replaced-by', negation: 'no-replaced-by', field: 'supersededBy' },
]

const ACTION_EXIT: Record<SetAction, ExitCode> = {
  'set': EXIT_CODES.success,
  'would-set': EXIT_CODES.success,
  'refused': EXIT_CODES.deckError,
  'forbidden': EXIT_CODES.permission,
  'stopped': EXIT_CODES.instance,
  'skipped': EXIT_CODES.success,
}

/**
 * Sets the folder, the alias, the family, the variant label or the replacement
 * of each deck of the operands, in their order, with one request per deck; a
 * `--no-` option clears its setting, and a setting left out keeps its value. A
 * deck the instance refuses lets the next ones go.
 */
export const set: CommandRun = async ({ operands, options, environment, output, keyring, fetch }) => {
  if (options.alias !== undefined && operands.length > 1)
    throw new CliError('alias-with-decks')
  for (const slug of [...operands, options['replaced-by'], options.alias]) {
    if (typeof slug === 'string' && !isDeckSlug(slug))
      throw new CliError('invalid-deck-name', slug)
  }
  const folder = options.folder as string | undefined
  if (folder !== undefined && !folderSegments(folder))
    throw new CliError('invalid-folder-slug', folder)
  const body: Record<string, string | null> = {}
  for (const { option, negation, field } of SETTINGS) {
    const value = options[option] as string | undefined
    if (value !== undefined && options[negation])
      throw new CliError('conflicting-options', `--${option}`, `--${negation}`)
    if (value !== undefined)
      body[field] = value
    else if (options[negation])
      body[field] = null
  }
  if (!Object.keys(body).length)
    throw new CliError('nothing-to-set')
  const requests = operands.length + 1
  if (requests > TOKEN_REQUEST_LIMIT)
    throw new CliError('too-many-requests-planned', String(requests), String(TOKEN_REQUEST_LIMIT))
  const dryRun = Boolean(options['dry-run'])

  const { origin, token } = await resolveTarget({ instance: options.instance as string | undefined, environment, keyring })
  output.setInstance(origin)
  if (!token)
    throw new CliError('not-signed-in', origin)
  const call = { origin, token, fetch }
  const current = await callInstance(CURRENT_TOKEN, call)
  if (current.scope === 'read')
    throw new CliError('set-read-scope', origin)
  if (current.role !== 'editor')
    throw new CliError('token-forbidden', origin)

  const results: SetResult[] = []
  let exit: ExitCode = EXIT_CODES.success
  let stopped = false
  for (const slug of operands) {
    const end = (action: SetAction, over: { settings?: DeckSettings, refusal?: string, error?: CliError } = {}, code: ExitCode = ACTION_EXIT[action]) => {
      const { settings, refusal, error } = over
      results.push({ slug, action, ...settings, message: setActionMessage(action, { slug, settings, refusal }), ...(error && { error: { code: error.code, message: error.message } }) })
      if (exit === EXIT_CODES.success)
        exit = code
    }
    if (stopped) {
      end('skipped')
      continue
    }
    const answered = await callDeckRoute(SET_DECK_META, call, { slug, json: body, ...(dryRun && { query: 'dry-run' }) })
    if (answered.ok) {
      end(dryRun ? 'would-set' : 'set', { settings: settingsOf(answered.answer) })
      continue
    }
    const { failure } = answered
    if (failure.kind === 'status' && failure.status === 403 && failure.statusMessage === ROUTE_REFUSED)
      throw new CliError('route-refused', origin, SET_DECK_META.path)
    if (failure.kind === 'status' && failure.status === 403 && failure.statusMessage?.startsWith(TOKEN_FIELD_REFUSED_PREFIX))
      throw new CliError('setting-refused', origin, failure.statusMessage)
    const outcome = deckOutcome('meta', failure)
    if (outcome.action === 'refused' || (failure.kind === 'status' && failure.status === 409 && refusalReason(failure, LIFECYCLE_REFUSALS))) {
      end('refused', { refusal: answered.detail })
      continue
    }
    if (outcome.action === 'forbidden') {
      end('forbidden')
      continue
    }
    const stop = asStop(outcome)
    end('stopped', { error: stopError(stop, origin, answered.detail) }, outcomeExit(stop).exit)
    stopped = true
  }
  output.print(results.flatMap(result => [
    `${result.slug}  ${result.action}  ${result.message}`,
    ...(result.error ? [`  ${result.error.message}`] : []),
  ]).join('\n'))
  output.finish(results, exit)
}
