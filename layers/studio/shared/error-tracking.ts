import { pathnameOf } from './origins/routes'
import { splitSpacePath } from './origins/space-address'

/**
 * What leaves an instance when it reports an error. The address of a page can
 * carry a ticket, and a request, a component or a failed query can carry a deck,
 * a password or a session.
 */

export const ERROR_TRACKING_DEFAULTS = {
  tracesSampleRate: 0,
  sendDefaultPii: false,
  maxBreadcrumbs: 0,
  attachProps: false,
  sendClientReports: false,
} as const

export interface ErrorTrackingEvent {
  message?: string
  transaction?: string
  user?: unknown
  breadcrumbs?: unknown
  extra?: unknown
  contexts?: Record<string, unknown> | null
  request?: {
    url?: string
    data?: unknown
    cookies?: unknown
    headers?: unknown
    query_string?: unknown
  }
  exception?: { values?: { value?: string, stacktrace?: { frames?: { filename?: string }[] } }[] }
}

// A parameter of an address: a `?` in the SQL of a failed query has no `key=value` after it.
const ADDRESS_PARAMETER = /[?&][\w.~%-]+=[^\s"'&]*/g

/** drizzle writes the values of a failed query after the SQL, in the message of its error. */
function scrubText(text: string): string {
  return text.split('\nparams:', 1)[0]!.replace(ADDRESS_PARAMETER, '')
}

/**
 * The SDK reports every error a server middleware throws, refusals included:
 * a 4xx answers a request the instance declines on purpose, often from a robot.
 */
export function isRequestRefusal(error: unknown): boolean {
  const statusCode = (error as { statusCode?: unknown } | null)?.statusCode
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
}

export function scrubErrorEvent<T extends ErrorTrackingEvent>(event: T): T {
  delete event.user
  delete event.breadcrumbs
  delete event.extra
  if (event.contexts) {
    delete event.contexts.vue
    delete event.contexts.nuxt
  }
  if (event.request) {
    delete event.request.data
    delete event.request.cookies
    delete event.request.headers
    delete event.request.query_string
    if (event.request.url)
      event.request.url = pathnameOf(event.request.url)
  }
  if (event.transaction)
    event.transaction = pathnameOf(event.transaction)
  if (event.message)
    event.message = scrubText(event.message)
  for (const exception of event.exception?.values ?? []) {
    if (exception.value)
      exception.value = scrubText(exception.value)
    // An error without a stack names the address of the page as its file.
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (frame.filename)
        frame.filename = pathnameOf(frame.filename)
    }
  }
  return event
}

/**
 * The share of the API requests whose trace the server sends: a number from 0
 * to 1, written as a number or a string, and 0 for any other value.
 */
export function readTracesSampleRate(value: unknown): number {
  const rate = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof rate === 'number' && rate >= 0 && rate <= 1 ? rate : 0
}

/** Whether the server sends traces, which the privacy page states. */
export function sendsServerTraces(config: { dsn?: unknown, tracesSampleRate?: unknown }): boolean {
  return Boolean(config.dsn) && readTracesSampleRate(config.tracesSampleRate) > 0
}

export interface TracesSamplingContext {
  attributes?: Record<string, unknown>
}

/**
 * The rate of a request, from its path alone: an API request at `rate`, under
 * the name of a space or not, any other at 0. The decision of a parent is left out, so that neither a page nor
 * a client sets the sampling of the server.
 */
export function tracesSampler(context: TracesSamplingContext, rate: number): number {
  const path = context.attributes?.['url.path']
  return typeof path === 'string' && splitSpacePath(path).path.startsWith('/api/') ? rate : 0
}

/**
 * The API routes without a parameter, as the files of `server/api` declare
 * them: the only paths a trace may carry when the SDK gives it no route
 * template. A test compares this list with the files.
 */
export const STATIC_API_ROUTES = [
  'POST /api/admin/hash-password',
  'POST /api/admin/projects',
  'POST /api/admin/themes/reload',
  'GET /api/admin/trash',
  'GET /api/admin/users',
  'POST /api/admin/users/invite',
  'GET /api/account',
  'POST /api/account/close',
  'POST /api/account/reopen',
  'GET /api/spaces',
  'POST /api/spaces',
  'GET /api/auth/deck',
  'GET /api/auth/providers',
  'GET /api/auth/session',
  'GET /api/content/decks',
  'POST /api/content/push',
  'POST /api/content/theme-rename',
  'POST /api/media',
  'GET /api/pictograms',
  'GET /api/presentations',
  'POST /api/presentations',
  'GET /api/projects',
  'GET /api/recette/branch',
  'POST /api/recette/branch',
  'POST /api/recette/seed',
  'GET /api/recette/status',
  'GET /api/templates',
  'GET /api/themes/version-gaps',
  'DELETE /api/tokens/current',
  'GET /api/tokens/current',
  'GET /api/tokens',
  'POST /api/tokens',
] as const

const TRACE_DATA_KEYS = new Set([
  'sentry.op',
  'sentry.origin',
  'sentry.source',
  'sentry.sample_rate',
  'http.method',
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'http.status_code',
])

// A span of a middleware names the raw path of the request in `http.route`.
const SPAN_DATA_KEYS = new Set(['sentry.op', 'sentry.origin'])

const SPAN_FIELDS = ['span_id', 'parent_span_id', 'trace_id', 'op', 'origin', 'start_timestamp', 'timestamp', 'status'] as const

// The spans whose description names code of the studio, not a request.
const NAMED_SPANS = new Set(['middleware.nuxt'])
const NAMED_SPAN_DESCRIPTIONS = new Set(['actor.read'])

type TraceData = Record<string, unknown>

export interface TransactionSpan {
  span_id?: string
  parent_span_id?: string
  trace_id?: string
  op?: string
  origin?: string
  description?: string
  start_timestamp?: number
  timestamp?: number
  status?: string
  data?: TraceData
  [key: string]: unknown
}

export interface TransactionEvent {
  type?: string
  transaction?: string
  transaction_info?: { source?: string }
  contexts?: { trace?: TransactionSpan, [key: string]: unknown }
  spans?: TransactionSpan[]
  [key: string]: unknown
}

const EVENT_FIELDS = ['type', 'event_id', 'platform', 'environment', 'release', 'sdk', 'start_timestamp', 'timestamp'] as const

function keptData(data: TraceData | undefined, keys: Set<string>): TraceData {
  return Object.fromEntries(Object.entries(data ?? {}).filter(([key]) => keys.has(key)))
}

/** The method and the origin of an outgoing request, without its path. */
function outgoingRequest(description: string): string {
  const [method, address] = description.split(' ', 2)
  try {
    return `${method} ${new URL(address ?? '').origin}`
  }
  catch {
    return method ?? ''
  }
}

function spanDescription(span: TransactionSpan): string | undefined {
  const { op, description } = span
  if (description && ((op && NAMED_SPANS.has(op)) || NAMED_SPAN_DESCRIPTIONS.has(description)))
    return description
  if (op === 'http.client' && description)
    return outgoingRequest(description)
  return op
}

function scrubSpan(span: TransactionSpan, keys = SPAN_DATA_KEYS): TransactionSpan {
  const kept: TransactionSpan = {}
  for (const field of SPAN_FIELDS) {
    if (span[field] !== undefined)
      Object.assign(kept, { [field]: span[field] })
  }
  const description = spanDescription(span)
  if (description)
    kept.description = description
  kept.data = keptData(span.data, keys)
  return kept
}

/**
 * What leaves an instance with the trace of a request: its route template, its
 * method, its status and the durations of its spans. A trace of a page, of a
 * request without a path, or of an API path that is neither a route template
 * nor a route of `STATIC_API_ROUTES`, stays on the server, and so does the name
 * of the space.
 */
export function scrubTransactionEvent<T extends object>(source: T): T | null {
  const event = source as TransactionEvent
  const trace = event.contexts?.trace
  const data = trace?.data ?? {}
  const address = data['url.path']
  if (typeof address !== 'string')
    return null
  const { path } = splitSpacePath(address)
  if (!path.startsWith('/api/'))
    return null
  const method = String(data['http.request.method'] ?? data['http.method'] ?? '').toUpperCase()
  // The SDK writes the route the router matched, which is the path itself for
  // a route without parameter.
  const template = data['http.route']
  const route = typeof template === 'string' && template !== path
    ? template
    : (STATIC_API_ROUTES as readonly string[]).includes(`${method} ${pathnameOf(path)}`) ? pathnameOf(path) : null
  if (!method || !route)
    return null
  const kept: TransactionEvent = {}
  for (const field of EVENT_FIELDS) {
    if (event[field] !== undefined)
      Object.assign(kept, { [field]: event[field] })
  }
  kept.transaction = `${method} ${route}`
  kept.transaction_info = { source: 'route' }
  kept.contexts = { trace: scrubSpan(trace!, TRACE_DATA_KEYS) }
  kept.contexts.trace!.data = { ...kept.contexts.trace!.data, 'sentry.source': 'route' }
  if (event.contexts?.runtime)
    kept.contexts.runtime = event.contexts.runtime
  kept.spans = (event.spans ?? []).map(span => scrubSpan(span))
  return kept as T
}
