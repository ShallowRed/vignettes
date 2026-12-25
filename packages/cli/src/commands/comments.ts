import type { CommentMessageAnswer, CommentThreadAnswer } from '../api.ts'
import type { FailedAnswer } from '../push-plan.ts'
import type { OpenSpace } from '../space.ts'
import type { CommandRun } from '../usage.ts'
import { isDeckSlug } from '@vignettes/core/deck'
import { LIST_COMMENTS, REPLY_COMMENT, ROUTE_REFUSED, UPDATE_COMMENT_STATUS } from '../api.ts'
import { CliError } from '../messages.ts'
import { exitCodeOf, oneLine } from '../output.ts'
import { deckOutcome, stopError } from '../push-plan.ts'
import { callDeckRoute } from '../remote.ts'
import { openSpace } from '../space.ts'

const MAX_PG_INT = 2_147_483_647
const COMMENT_STATUSES = ['open', 'resolved', 'all'] as const
type CommentStatusFilter = typeof COMMENT_STATUSES[number]

function parseStatusFilter(raw: string | undefined): CommentStatusFilter {
  if (raw === undefined)
    return 'open'
  if ((COMMENT_STATUSES as readonly string[]).includes(raw))
    return raw as CommentStatusFilter
  throw new CliError('invalid-comment-status', raw)
}

function parseThreadId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw))
    throw new CliError('invalid-comment-id', raw)
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value > MAX_PG_INT)
    throw new CliError('invalid-comment-id', raw)
  return value
}

function requireBody(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed)
    throw new CliError('empty-comment-body')
  return raw
}

function commentRouteError(failure: FailedAnswer, detail: string, { origin, address }: OpenSpace['call'], slug: string, path: string, threadId?: number): CliError {
  if (failure.kind === 'status') {
    if (failure.status === 403 && failure.statusMessage === ROUTE_REFUSED)
      return new CliError('route-refused', origin, path)
    if (failure.status === 404) {
      if (failure.statusMessage === 'Comment thread not found' && threadId !== undefined)
        return new CliError('comment-not-found', address, slug, String(threadId))
      if (failure.statusMessage === 'Not found')
        return new CliError('deck-not-found', address, slug)
      return new CliError('route-unknown', origin, path)
    }
    if (failure.status === 403)
      return new CliError('comment-forbidden', address, slug, detail)
    if (failure.status === 409 && threadId !== undefined)
      return new CliError('comment-limit-reached', address, slug, String(threadId))
    if (failure.status === 400)
      return new CliError('comment-refused', address, detail)
  }
  const outcome = deckOutcome('read', failure)
  if (outcome.action === 'stopped')
    return stopError(outcome, origin, detail)
  return new CliError('instance-error', origin, failure.kind === 'status' ? String(failure.status) : detail)
}

/** Whether the instance may have done what a request asked without its answer reaching the command. */
function isUnconfirmed(failure: FailedAnswer): boolean {
  return failure.kind !== 'status' || failure.status >= 500
}

/** Posts a reply; one the instance does not confirm may be on the thread. */
async function postReply(call: OpenSpace['call'], slug: string, threadId: number, body: string): Promise<CommentMessageAnswer> {
  const replied = await callDeckRoute(REPLY_COMMENT, call, { slug, id: threadId, json: { body } })
  if (replied.ok)
    return replied.answer
  const error = commentRouteError(replied.failure, replied.detail, call, slug, REPLY_COMMENT.path, threadId)
  throw isUnconfirmed(replied.failure) ? new CliError('comment-reply-unconfirmed', slug, String(threadId), error.message) : error
}

function slideRef(thread: CommentThreadAnswer): string {
  const base = thread.slideIndexV > 0 ? `${thread.slideIndexH + 1}.${thread.slideIndexV + 1}` : `${thread.slideIndexH + 1}`
  const title = thread.slideTitle ? `: ${thread.slideTitle}` : ''
  const slug = thread.slideSlug ? ` [${thread.slideSlug}]` : ''
  return oneLine(`Slide ${base}${title}${slug}`)
}

function frameHeading(thread: CommentThreadAnswer): string | null {
  if (thread.frameIndex === null)
    return null
  const name = thread.frameLabel || thread.frameSrc || `Frame ${thread.frameIndex + 1}`
  const src = thread.frameLabel && thread.frameSrc ? ` (${thread.frameSrc})` : ''
  const kind = thread.frameKind === 'iframe' ? ' [iframe]' : ''
  return oneLine(`${name}${src}${kind}`)
}

function formatMessage(message: CommentMessageAnswer): string[] {
  if (message.deletedAt)
    return ['    Message deleted']
  const author = oneLine(message.authorName || message.authorLogin || 'Deleted account')
  const date = message.createdAt.slice(0, 10)
  const edited = message.editedAt ? ' (edited)' : ''
  const lines = message.body.split(/\r?\n/)
  const head = `    ${author} (${date})${edited}: ${lines[0] ?? ''}`
  const rest = lines.slice(1).map(line => `      ${line}`)
  return [head, ...rest]
}

function formatThread(thread: CommentThreadAnswer, currentVersionNumber: number | null): string[] {
  const version = currentVersionNumber !== null && thread.versionNumber !== currentVersionNumber
    ? `v${thread.versionNumber} (current v${currentVersionNumber})`
    : `v${thread.versionNumber}`
  const coords = thread.xRatio !== null && thread.yRatio !== null
    ? ` (${Math.round(thread.xRatio * 100)}%, ${Math.round(thread.yRatio * 100)}%)`
    : ''
  return [
    `  #${thread.id} [${thread.status}] ${version}${coords}`,
    ...thread.messages.flatMap(formatMessage),
  ]
}

function formatCommentsReport(slug: string, status: CommentStatusFilter, currentVersionNumber: number | null, threads: readonly CommentThreadAnswer[]): string {
  if (!threads.length)
    return status === 'all' ? `No comments on ${slug}.` : `No ${status} comments on ${slug}.`

  const keyed = threads.map((thread) => {
    const slideKey = `${thread.slideIndexH}/${thread.slideIndexV}/${thread.slideSlug ?? ''}`
    const frame = frameHeading(thread)
    const frameKey = frame === null ? '' : `${thread.frameIndex}:${frame}`
    return { thread, slideKey, frame, frameKey }
  })

  keyed.sort((a, b) =>
    a.thread.slideIndexH - b.thread.slideIndexH
    || a.thread.slideIndexV - b.thread.slideIndexV
    || a.slideKey.localeCompare(b.slideKey)
    || (a.thread.frameIndex ?? -1) - (b.thread.frameIndex ?? -1)
    || a.frameKey.localeCompare(b.frameKey)
    || a.thread.id - b.thread.id,
  )

  const lines: string[] = []
  let activeSlideKey: string | null = null
  let activeFrameKey: string | null = null

  for (const { thread, slideKey, frame, frameKey } of keyed) {
    if (slideKey !== activeSlideKey) {
      if (lines.length)
        lines.push('')
      lines.push(slideRef(thread))
      activeSlideKey = slideKey
      activeFrameKey = null
    }

    if (frame !== null && frameKey !== activeFrameKey) {
      lines.push(`  Frame: ${frame}`)
      activeFrameKey = frameKey
    }
    else if (frame === null) {
      activeFrameKey = ''
    }

    lines.push(...formatThread(thread, currentVersionNumber))
  }
  return lines.join('\n')
}

/** Lists the comments of a published deck, grouped by slide and frame. */
export const comments: CommandRun = async (input) => {
  const { operands, options, output } = input
  const slug = operands[0]!
  if (!isDeckSlug(slug))
    throw new CliError('invalid-deck-name', slug)
  const status = parseStatusFilter(options.status as string | undefined)

  const { call } = await openSpace(input)

  const answered = await callDeckRoute(LIST_COMMENTS, call, {
    slug,
    query: `status=${encodeURIComponent(status)}`,
  })
  if (!answered.ok)
    throw commentRouteError(answered.failure, answered.detail, call, slug, LIST_COMMENTS.path)

  const { currentVersionId, currentVersionNumber, threads } = answered.answer
  output.print(formatCommentsReport(slug, status, currentVersionNumber, threads))
  output.finish([{ slug, currentVersionId, currentVersionNumber, threads }])
}

/** Posts a reply on a comment thread of a published deck. */
export const replyComment: CommandRun = async (input) => {
  const { operands, output } = input
  const slug = operands[0]!
  if (!isDeckSlug(slug))
    throw new CliError('invalid-deck-name', slug)
  const threadId = parseThreadId(operands[1]!)
  const body = requireBody(operands[2]!)

  const { call, scope } = await openSpace(input)
  if (scope === 'read')
    throw new CliError('comment-read-scope', call.origin)

  const message = await postReply(call, slug, threadId, body)
  output.print(`Replied to thread #${threadId} of ${slug} (message #${message.id}).`)
  output.finish([{ slug, threadId, message }])
}

/** Resolves or reopens a comment thread on a published deck, optionally posting a reply first. */
export const resolveComment: CommandRun = async (input) => {
  const { operands, options, output } = input
  const slug = operands[0]!
  if (!isDeckSlug(slug))
    throw new CliError('invalid-deck-name', slug)
  const threadId = parseThreadId(operands[1]!)
  const replyText = options.reply !== undefined ? requireBody(options.reply as string) : undefined
  const status = options.reopen ? 'open' : 'resolved'

  const { call, scope } = await openSpace(input)
  if (scope === 'read')
    throw new CliError('comment-read-scope', call.origin)

  const reply = replyText === undefined ? undefined : await postReply(call, slug, threadId, replyText)

  const updated = await callDeckRoute(UPDATE_COMMENT_STATUS, call, { slug, id: threadId, json: { status } })
  if (!updated.ok) {
    const err = commentRouteError(updated.failure, updated.detail, call, slug, UPDATE_COMMENT_STATUS.path, threadId)
    if (reply) {
      const unconfirmed = isUnconfirmed(updated.failure)
      const partialMessage = `Reply #${reply.id} was posted on thread #${threadId} of ${slug}, and ${unconfirmed ? 'the instance did not confirm the thread status' : 'the thread status did not change'}: ${err.message}${unconfirmed ? ' Run the command again without --reply.' : ''}`
      output.print(partialMessage)
      output.finish([{
        slug,
        threadId,
        reply,
        statusChanged: unconfirmed ? null : false,
        error: { code: err.code, message: partialMessage },
      }], exitCodeOf(err))
      return
    }
    throw err
  }

  const thread = updated.answer
  const verb = status === 'resolved' ? 'Resolved' : 'Reopened'
  output.print(reply
    ? `Replied (message #${reply.id}) and ${verb.toLowerCase()} thread #${threadId} of ${slug}.`
    : `${verb} thread #${threadId} of ${slug}.`)
  output.finish([{ slug, threadId, status: thread.status, thread, ...(reply ? { reply } : {}) }])
}
