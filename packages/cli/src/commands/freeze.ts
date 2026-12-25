import type { LifecycleRefusal } from '@vignettes/core/lifecycle-refusals'
import type { LifecycleChange, Route } from '../api.ts'
import type { LifecycleContext } from '../messages.ts'
import type { FailedAnswer } from '../push-plan.ts'
import type { OpenSpace } from '../space.ts'
import type { CommandInput, CommandRun } from '../usage.ts'
import { isDeckSlug } from '@vignettes/core/deck'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'
import { FREEZE_DECK, ROUTE_REFUSED, UNFREEZE_DECK } from '../api.ts'
import { CliError, lifecycleChangeMessage, lifecycleRefusalMessage } from '../messages.ts'
import { EXIT_CODES } from '../output.ts'
import { deckOutcome, refusalReason, stopError } from '../push-plan.ts'
import { callDeckRoute } from '../remote.ts'
import { openSpace } from '../space.ts'

/** The result of `freeze` and `unfreeze` in the `--json` document: the state of the deck after the command, or the refusal of the instance. */
export type LifecycleResult
  = | (LifecycleChange & { message: string })
    | { slug: string, reason: LifecycleRefusal, message: string }

/** The error of an answer that is neither a success nor a refusal of `LIFECYCLE_REFUSALS`. */
function answerError(failure: FailedAnswer, detail: string, { origin, address }: OpenSpace['call'], slug: string, path: string): CliError {
  if (failure.kind === 'status' && failure.status === 403 && failure.statusMessage === ROUTE_REFUSED)
    return new CliError('route-refused', origin, path)
  const outcome = deckOutcome('lifecycle', failure)
  if (outcome.action === 'stopped')
    return stopError(outcome, origin, detail)
  if (outcome.action === 'forbidden')
    return new CliError('lifecycle-forbidden', address, slug)
  if (failure.kind !== 'status')
    return new CliError('instance-error', origin, detail)
  // A freeze outside the first space is a 409 whose message alone gives its reason.
  return new CliError('instance-error', origin, failure.statusMessage ? `${failure.status} (${failure.statusMessage})` : String(failure.status))
}

async function changeLifecycle(input: CommandInput, route: Route<LifecycleChange>, body: { bundle?: string, archive?: true }, target: LifecycleContext['target']): Promise<void> {
  const { operands, output } = input
  const slug = operands[0]!
  for (const name of [slug, body.bundle]) {
    if (name !== undefined && !isDeckSlug(name))
      throw new CliError('invalid-deck-name', name)
  }
  const { call } = await openSpace(input)
  const answered = await callDeckRoute(route, call, { slug, json: body })
  if (answered.ok) {
    const result = { ...answered.answer, message: lifecycleChangeMessage(answered.answer) }
    output.print(result.message)
    return output.finish([result])
  }
  const { failure } = answered
  const reason = failure.kind === 'status' && failure.status === 409 ? refusalReason(failure, LIFECYCLE_REFUSALS) : undefined
  if (!reason)
    throw answerError(failure, answered.detail, call, slug, route.path)
  const result: LifecycleResult = { slug, reason, message: lifecycleRefusalMessage(reason, { slug, target }) }
  output.print(`${reason}  ${result.message}`)
  output.finish([result], EXIT_CODES.conflict)
}

/**
 * Freezes a deck on a bundle already published: `/p/<alias>` then serves the
 * bundle, and its editors cannot edit it. `--archive` archives it, which also
 * takes it out of the public catalog. Without `--bundle`, the instance takes
 * the first of the bundle of the deck, its alias and its slug whose bundle
 * holds its page.
 */
export const freeze: CommandRun = async (input) => {
  const archive = Boolean(input.options.archive)
  const bundle = input.options.bundle as string | undefined
  await changeLifecycle(input, FREEZE_DECK, { ...(bundle !== undefined && { bundle }), ...(archive && { archive }) }, archive ? 'archived' : 'frozen')
}

/** Unfreezes a frozen or archived deck: it becomes editable again, and keeps the name of its bundle for the next freeze. */
export const unfreeze: CommandRun = input => changeLifecycle(input, UNFREEZE_DECK, {}, 'live')
