import type { AddressRead } from '@vignettes/core/deck'
import type { DECK_MARKDOWN, MEDIA_FILE, Route } from './api.ts'
import type { CliErrorCode } from './messages.ts'
import type { FailedAnswer } from './push-plan.ts'
import { isRefusedEmbedUrl } from '@vignettes/core/deck'
import manifest from '../package.json' with { type: 'json' }
import { ErrorBodySchema, ROUTE_REFUSED } from './api.ts'
import { CliError } from './messages.ts'
import { refusalReason } from './push-plan.ts'

export interface RemoteCall {
  origin: string
  /** The address the path of a route follows, at this origin: the one of a space, from `openSpace`; the origin by default. */
  address?: string
  token: string
  /** The `fetch` of Node, replaced by the tests. */
  fetch?: typeof fetch
}

/** What a request sends besides its route: the slug and id of its path, a query, and a JSON or multipart body. */
export interface RouteRequest {
  slug?: string
  /** The numeric identifier of a route whose path holds `:id`, such as a comment thread. */
  id?: number | string
  /** The rest of the path of a route whose last segment is `**:path`, such as the name of an image. */
  path?: string
  query?: string
  json?: unknown
  form?: FormData
  /** In milliseconds; 30 seconds by default. */
  timeout?: number
  /** For `callInstance`: the code of a status that its classes leave to `instance-error`, such as 409. */
  refusals?: Partial<Record<number, CliErrorCode>>
  /** For `callInstance`: the code of a `data.reason`, read before the status. */
  reasons?: Partial<Record<string, CliErrorCode>>
}

const TIMEOUT_MS = 30_000

/** The time an upload or a download of an image may take. */
export const IMAGE_TIMEOUT_MS = 120_000

/** The code of the network error under the `TypeError` of `fetch`, such as `ECONNREFUSED`. */
function networkCode(error: unknown): string {
  if ((error as { name?: unknown }).name === 'TimeoutError')
    return 'timeout'
  const code = (error as { cause?: { code?: unknown } }).cause?.code
  return typeof code === 'string' && /^[A-Z_]+$/.test(code) ? code : 'no answer'
}

/** Whether a value or one of its fields holds the token. */
function repeats(value: unknown, token: string): boolean {
  return typeof value === 'string'
    ? value.includes(token)
    : typeof value === 'object' && value !== null && Object.values(value).some(field => repeats(field, token))
}

/** The address of a route in its space, at the origin of the instance and nowhere else. */
function routeUrl(route: Omit<Route<unknown>, 'answer'>, call: RemoteCall, request: RouteRequest): URL {
  const path = route.path
    .replace(':slug', encodeURIComponent(request.slug ?? ''))
    .replace(':id', encodeURIComponent(request.id === undefined ? '' : String(request.id)))
    .replace('**:path', (request.path ?? '').split('/').map(encodeURIComponent).join('/'))
  const url = new URL(`${call.address ?? call.origin}${path}${request.query ? `?${request.query}` : ''}`)
  if (url.origin !== call.origin)
    throw new CliError('internal', 'a route left the origin of the instance.')
  return url
}

/** Sends a request with the token; a network error, a closed connection or a timeout gives `unreachable`, its code. */
async function send(route: Omit<Route<unknown>, 'answer'>, call: RemoteCall, request: RouteRequest, accept = 'application/json'): Promise<{ url: URL, response: Response } | { unreachable: string }> {
  const url = routeUrl(route, call, request)
  const headers: Record<string, string> = { 'authorization': `Bearer ${call.token}`, 'accept': accept, 'user-agent': `vignettes-cli/${manifest.version}` }
  if (request.json !== undefined)
    headers['content-type'] = 'application/json'
  try {
    const response = await (call.fetch ?? globalThis.fetch)(url, {
      method: route.method,
      redirect: 'manual',
      headers,
      body: request.form ?? (request.json === undefined ? undefined : JSON.stringify(request.json)),
      signal: AbortSignal.timeout(request.timeout ?? TIMEOUT_MS),
    })
    return { url, response }
  }
  catch (error) {
    return { unreachable: networkCode(error) }
  }
}

/** The address a redirection names, with `<token>` for the token. */
function redirection(response: Response, url: URL, token: string): string {
  const location = response.headers.get('location')
  return location ? (URL.parse(location, url.href)?.href ?? location).replaceAll(token, '<token>') : 'no address'
}

/**
 * Calls a route of the instance with the token, at the origin of the instance
 * and nowhere else: a redirection stops the command, and each status other
 * than a success stops it with the code of its class.
 */
export async function callInstance<Answer>(route: Route<Answer>, call: RemoteCall, request: RouteRequest = {}): Promise<Answer> {
  const sent = await send(route, call, request)
  if ('unreachable' in sent)
    throw new CliError('instance-unreachable', call.origin, sent.unreachable)
  const { url, response } = sent
  if (response.status >= 300 && response.status < 400)
    throw new CliError('instance-redirect', call.origin, redirection(response, url, call.token))
  if (response.status === 401)
    throw new CliError('token-refused', call.origin)
  if (response.status === 403) {
    const error = ErrorBodySchema.safeParse(await response.json().catch(() => undefined))
    throw error.success && error.data.statusMessage === ROUTE_REFUSED ? new CliError('route-refused', call.origin, route.path) : new CliError('token-forbidden', call.address ?? call.origin)
  }
  if (response.status === 404)
    throw new CliError('route-unknown', call.origin, route.path)
  if (!response.ok) {
    const { failure } = await failedAnswer(response, url, call)
    const reason = request.reasons && refusalReason(failure, Object.keys(request.reasons))
    const refusal = (reason && request.reasons?.[reason]) ?? request.refusals?.[response.status]
    throw refusal ? new CliError(refusal, call.address ?? call.origin, route.path) : new CliError('instance-error', call.origin, String(response.status))
  }
  const answer = route.answer.safeParse(await response.json().catch(() => undefined))
  // A field of the answer could repeat the token: it never reaches an output or a file.
  if (!answer.success || repeats(answer.data, call.token))
    throw new CliError('instance-answer', call.origin, route.path)
  return answer.data
}

/** The answer of a route of a deck: its success, or what `deckOutcome` classes, with the detail that `stopError` puts in its message. */
export type DeckAnswer<Answer>
  = | { ok: true, answer: Answer }
    | { ok: false, failure: FailedAnswer, detail: string }

/** An answer that is not a success: its status, the message of the server without the token, and its `data`; a redirection names its address. */
async function failedAnswer(response: Response, url: URL, call: RemoteCall): Promise<{ ok: false, failure: FailedAnswer, detail: string }> {
  if (response.status >= 300 && response.status < 400)
    return { ok: false, failure: { kind: 'status', status: response.status }, detail: redirection(response, url, call.token) }
  const error = ErrorBodySchema.safeParse(await response.json().catch(() => undefined))
  const statusMessage = error.success ? error.data.statusMessage?.replaceAll(call.token, '<token>') : undefined
  return { ok: false, failure: { kind: 'status', status: response.status, statusMessage, data: error.success ? error.data.data : undefined }, detail: statusMessage ?? String(response.status) }
}

/**
 * Sends a request to the instance and keeps a successful answer: a network error, a
 * closed connection or a timeout gives `unreachable`, and a status that is not
 * a success the failure `failedAnswer` reads.
 */
async function answered(route: Omit<Route<unknown>, 'answer'>, call: RemoteCall, request: RouteRequest, accept?: string): Promise<{ ok: true, response: Response } | { ok: false, failure: FailedAnswer, detail: string }> {
  const sent = await send(route, call, request, accept)
  if ('unreachable' in sent)
    return { ok: false, failure: { kind: 'unreachable' }, detail: sent.unreachable }
  return sent.response.ok ? { ok: true, response: sent.response } : failedAnswer(sent.response, sent.url, call)
}

/**
 * Calls a route of a deck as `callInstance` does, and gives each answer that
 * is not a success to the caller, which classes it by `deckOutcome`: the
 * status, the message of the server without the token, and its `data`.
 */
export async function callDeckRoute<Answer>(route: Route<Answer>, call: RemoteCall, request: RouteRequest): Promise<DeckAnswer<Answer>> {
  const sent = await answered(route, call, request)
  if (!sent.ok)
    return sent
  const { response } = sent
  const answer = route.answer.safeParse(await response.json().catch(() => undefined))
  if (!answer.success || repeats(answer.data, call.token))
    return { ok: false, failure: { kind: 'unreadable' }, detail: route.path }
  return { ok: true, answer: answer.data }
}

/**
 * Reads the stored text of a deck as `callDeckRoute` reads a route, and gives
 * the bytes of the body as they came: an answer that is not `text/markdown`, or
 * whose text holds the token, is an answer the command line does not read, and
 * a body cut before its end is no answer.
 */
export async function callMarkdown(route: typeof DECK_MARKDOWN, call: RemoteCall, request: RouteRequest): Promise<DeckAnswer<Uint8Array>> {
  const sent = await answered(route, call, request, 'text/markdown')
  if (!sent.ok)
    return sent
  const { response } = sent
  let bytes
  try {
    bytes = new Uint8Array(await response.arrayBuffer())
  }
  catch (error) {
    return { ok: false, failure: { kind: 'unreachable' }, detail: networkCode(error) }
  }
  const markdown = /^text\/markdown\s*(?:;|$)/i.test(response.headers.get('content-type') ?? '')
  if (!markdown || new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes).includes(call.token))
    return { ok: false, failure: { kind: 'unreadable' }, detail: route.path }
  return { ok: true, answer: bytes }
}

/**
 * The bytes of a body, read up to `limit`: undefined when its `Content-Length`
 * or the body itself passes it, and the read stops there. A body cut before
 * its end throws.
 */
async function limitedBody(response: Response, limit: number): Promise<Uint8Array | undefined> {
  if (Number(response.headers.get('content-length') ?? 0) > limit) {
    await response.body?.cancel()
    return undefined
  }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body?.getReader()
  for (let read = await reader?.read(); read && !read.done; read = await reader!.read()) {
    const { value } = read
    size += value.length
    if (size > limit) {
      await reader!.cancel()
      return undefined
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

/**
 * The bytes of an uploaded image, read up to `limit`: an answer whose
 * `Content-Length` or whose body passes it gives `tooLarge`, and the read
 * stops there.
 */
export async function callMedia(route: typeof MEDIA_FILE, call: RemoteCall, name: string, limit: number): Promise<DeckAnswer<{ bytes: Uint8Array } | { tooLarge: true }>> {
  const sent = await answered(route, call, { path: name, timeout: IMAGE_TIMEOUT_MS }, 'image/*')
  if (!sent.ok)
    return sent
  let bytes
  try {
    bytes = await limitedBody(sent.response, limit)
  }
  catch (error) {
    return { ok: false, failure: { kind: 'unreachable' }, detail: networkCode(error) }
  }
  return { ok: true, answer: bytes ? { bytes } : { tooLarge: true } }
}

const CHECK_TIMEOUT_MS = 10_000
const CHECK_BODY_LIMIT = 5_000_000
const CHECK_READS_AT_ONCE = 4

/** Whether the command line reads an address a check names: `https:`, or `http:` to a host of `LOCAL_HTTP_HOSTS`. */
function isCheckAddress(address: string): boolean {
  const url = URL.parse(address)
  return url?.protocol === 'https:' || (url?.protocol === 'http:' && !isRefusedEmbedUrl(address))
}

async function readCheckAddress(address: string, fetcher: typeof fetch): Promise<AddressRead> {
  if (!isCheckAddress(address))
    return { state: 'failed', reason: 'refused' }
  let body
  try {
    const response = await fetcher(address, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      headers: { 'accept': 'application/json', 'user-agent': `vignettes-cli/${manifest.version}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { state: 'failed', reason: 'status' }
    }
    body = await limitedBody(response, CHECK_BODY_LIMIT)
  }
  catch {
    return { state: 'failed', reason: 'network' }
  }
  if (!body)
    return { state: 'failed', reason: 'too-large' }
  try {
    return { state: 'read', body: JSON.parse(new TextDecoder().decode(body)) }
  }
  catch {
    return { state: 'failed', reason: 'not-json' }
  }
}

/**
 * Reads the addresses the checks of the extensions name, each once, four at
 * a time: a `GET` without a token or a cookie, which follows no redirection,
 * stops after 10 seconds and reads at most 5 MB of JSON. An address outside
 * `https:`, and `http:` to a host of `LOCAL_HTTP_HOSTS`, is refused without a
 * request.
 */
export async function readCheckAddresses(addresses: readonly string[], fetcher: typeof fetch = globalThis.fetch): Promise<Map<string, AddressRead>> {
  const pending = [...new Set(addresses)]
  const reads = new Map<string, AddressRead>()
  const worker = async () => {
    for (let address = pending.shift(); address !== undefined; address = pending.shift())
      reads.set(address, await readCheckAddress(address, fetcher))
  }
  await Promise.all(Array.from({ length: CHECK_READS_AT_ONCE }, worker))
  return reads
}
