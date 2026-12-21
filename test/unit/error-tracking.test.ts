import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createError } from 'h3'
import { describe, expect, it } from 'vitest'
import { ERROR_TRACKING_DEFAULTS, isRequestRefusal, readTracesSampleRate, scrubErrorEvent, scrubTransactionEvent, sendsServerTraces, STATIC_API_ROUTES, tracesSampler } from '../../layers/studio/shared/error-tracking'
import { ADAPTERS, NOW, useAdapter } from './helpers/adapters'

describe('scrubErrorEvent', () => {
  it('keeps nothing of a request but its path', () => {
    const event = scrubErrorEvent({
      user: { id: 1 },
      breadcrumbs: [{ message: 'typed text' }],
      extra: { deck: 'text' },
      request: {
        url: 'https://decks.example.org/deck-pass?ticket=secret#top',
        data: { password: 'secret' },
        cookies: { session: 'secret' },
        headers: { cookie: 'secret' },
        query_string: 'ticket=secret',
      },
    })
    expect(event).toEqual({ request: { url: 'https://decks.example.org/deck-pass' } })
  })

  it('cleans what the SDK writes for an error of a Nuxt route', () => {
    const event = scrubErrorEvent({
      transaction: 'GET /deck-pass?ticket=secret',
      contexts: {
        nuxt: { method: 'GET', path: '/deck-pass?ticket=secret' },
        vue: { propsData: { slide: 'text' } },
        runtime: { name: 'node' },
      },
    })
    expect(event).toEqual({ transaction: 'GET /deck-pass', contexts: { runtime: { name: 'node' } } })
  })

  it('removes the parameters of an address from a message', () => {
    const event = scrubErrorEvent({
      message: '[GET] "/x?ticket=a&next=b": 500',
      exception: { values: [{ value: '[GET] "/api/p?ticket=a": 500 Server Error' }] },
    })
    expect(event.message).toBe('[GET] "/x": 500')
    expect(event.exception!.values![0]!.value).toBe('[GET] "/api/p": 500 Server Error')
  })

  it('keeps the SQL of a failed query and removes its values', () => {
    const event = scrubErrorEvent({
      exception: { values: [{ value: 'Failed query: select * from t where a = ? and b = ?\nparams: secret,other' }] },
    })
    expect(event.exception!.values![0]!.value).toBe('Failed query: select * from t where a = ? and b = ?')
  })

  it('leaves a query written without spaces', () => {
    const event = scrubErrorEvent({ exception: { values: [{ value: 'Failed query: update t set a=?,b=? where c=?' }] } })
    expect(event.exception!.values![0]!.value).toBe('Failed query: update t set a=?,b=? where c=?')
  })

  it('removes the query of the file of a stack frame', () => {
    const event = scrubErrorEvent({ exception: { values: [{ stacktrace: { frames: [{ filename: 'https://decks.example.org/deck-pass?ticket=secret' }] } }] } })
    expect(event.exception!.values![0]!.stacktrace!.frames![0]!.filename).toBe('https://decks.example.org/deck-pass')
  })

  it('accepts an event without any of these fields', () => {
    expect(scrubErrorEvent({})).toEqual({})
  })
})

describe('isRequestRefusal', () => {
  it('names the 4xx errors a route throws, and leaves the server errors', () => {
    expect(isRequestRefusal(createError({ statusCode: 404, statusMessage: 'Not found' }))).toBe(true)
    expect(isRequestRefusal(createError({ statusCode: 500 }))).toBe(false)
    expect(isRequestRefusal(new Error('Cannot remove headers after they are sent to the client'))).toBe(false)
  })
})

describe('the error of a failed query', () => {
  const pglite = ADAPTERS.filter(adapter => adapter.name === 'pglite')

  describe.each(pglite)('$name', (adapter) => {
    const db = useAdapter(adapter)

    it('loses the values it carries', async () => {
      const project = { slug: 'secret-slug', title: 'Secret title', createdAt: NOW, updatedAt: NOW }
      await db.rows.insert('projects', project)
      const error = await db.rows.insert('projects', project).catch((failure: Error) => failure) as Error
      expect(error.message).toContain('Secret title')

      const event = scrubErrorEvent({ exception: { values: [{ value: error.message }] } })
      expect(event.exception!.values![0]!.value).toMatch(/^Failed query: insert into/)
      expect(event.exception!.values![0]!.value).not.toContain('Secret title')
    })
  })
})

describe('the options of the SDK', () => {
  it('sends no personal data, and no trace from the browser', () => {
    expect(ERROR_TRACKING_DEFAULTS).toEqual({
      tracesSampleRate: 0,
      sendDefaultPii: false,
      maxBreadcrumbs: 0,
      attachProps: false,
      sendClientReports: false,
    })
  })
})

describe('readTracesSampleRate', () => {
  it.each([[0.1, 0.1], ['0.1', 0.1], [1, 1], ['0', 0]])('reads %j as %j', (value, rate) => {
    expect(readTracesSampleRate(value)).toBe(rate)
  })

  it.each([[''], [' '], ['abc'], [-0.1], [1.5], [Number.NaN], [undefined], [null], [true]])('reads %j as 0', (value) => {
    expect(readTracesSampleRate(value)).toBe(0)
  })
})

describe('sendsServerTraces', () => {
  it('holds with a DSN and a positive rate only', () => {
    expect(sendsServerTraces({ dsn: 'https://key@errors.test/1', tracesSampleRate: '0.1' })).toBe(true)
    expect(sendsServerTraces({ dsn: 'https://key@errors.test/1', tracesSampleRate: '' })).toBe(false)
    expect(sendsServerTraces({ dsn: 'https://key@errors.test/1', tracesSampleRate: 0 })).toBe(false)
    expect(sendsServerTraces({ dsn: '', tracesSampleRate: 0.1 })).toBe(false)
  })
})

describe('tracesSampler', () => {
  // The context the SDK gives for an incoming request: the address of the
  // request is absolute, and `url.path` holds its path.
  const context = (path: string | undefined, parentSampled?: boolean) => ({
    name: `GET ${path}`,
    parentSampled,
    normalizedRequest: { url: `https://app.example.org${path}?ticket=secret` },
    attributes: path === undefined ? {} : { 'url.path': path, 'http.target': `${path}?ticket=secret` },
  })

  it('samples the API requests at the rate', () => {
    expect(tracesSampler(context('/api/presentations/private-deck'), 0.1)).toBe(0.1)
    expect(tracesSampler(context('/atelier/api/presentations/private-deck'), 0.1)).toBe(0.1)
  })

  it('leaves out the pages and the requests without a path, whatever their parent decided', () => {
    expect(tracesSampler(context('/slides/private-deck', true), 0.1)).toBe(0)
    expect(tracesSampler(context('/deck-pass', true), 0.1)).toBe(0)
    expect(tracesSampler(context(undefined, true), 0.1)).toBe(0)
  })
})

describe('scrubTransactionEvent', () => {
  const SLUG = 'private-deck-slug'
  // A transaction of the shape the SDK sends for an API request.
  const transaction = (path: string, method: string, extra: Record<string, unknown> = {}, status = 200) => ({
    type: 'transaction',
    event_id: 'e1',
    platform: 'node',
    environment: 'staging',
    start_timestamp: 1,
    timestamp: 2,
    transaction: `${method} ${path}`,
    transaction_info: { source: 'url' },
    request: { method, url: `https://app.example.org${path}?ticket=secret`, headers: { 'user-agent': 'agent/1' }, cookies: {} },
    user: { ip_address: '203.0.113.9' },
    tags: { deck: SLUG },
    contexts: {
      runtime: { name: 'node', version: 'v22' },
      nuxt: { path },
      trace: {
        span_id: 's1',
        trace_id: 't1',
        op: 'http.server',
        origin: 'auto.http.otel.http',
        status: 'ok',
        data: {
          'sentry.op': 'http.server',
          'sentry.source': 'url',
          'url.full': `https://app.example.org${path}?ticket=secret`,
          'url.path': path,
          'http.url': `https://app.example.org${path}?ticket=secret`,
          'http.target': `${path}?ticket=secret`,
          'http.method': method,
          'http.user_agent': 'agent/1',
          'http.request.header.user_agent': 'agent/1',
          'net.peer.ip': '203.0.113.9',
          'http.status_code': status,
          ...extra,
        },
      },
    },
    spans: [
      { span_id: 's2', parent_span_id: 's1', trace_id: 't1', op: 'middleware.nuxt', origin: 'auto.middleware.nuxt', description: 'app-session', start_timestamp: 1, timestamp: 1.1, data: { 'http.route': `${path}?ticket=secret`, 'http.request.header.user_agent': 'agent/1', 'nuxt.middleware.name': 'app-session' } },
      { span_id: 's3', parent_span_id: 's1', trace_id: 't1', origin: 'manual', description: 'actor.read', start_timestamp: 1.1, timestamp: 1.2, data: { 'sentry.origin': 'manual' } },
      { span_id: 's4', parent_span_id: 's1', trace_id: 't1', op: 'cache.get_item', origin: 'auto.cache.nuxt', description: `cache:decks:${SLUG}.json`, start_timestamp: 1.2, timestamp: 1.3, data: { 'cache.key': `cache:decks:${SLUG}.json` } },
      { span_id: 's5', parent_span_id: 's1', trace_id: 't1', op: 'http.client', origin: 'auto.http.otel.node_fetch', description: `GET https://bucket.example.org/decks/${SLUG}/image.png?X-Amz-Signature=secret`, start_timestamp: 1.3, timestamp: 1.4, data: { 'url.full': `https://bucket.example.org/decks/${SLUG}/image.png` } },
    ],
  })

  const leaks = (event: unknown) => {
    const text = JSON.stringify(event)
    return [SLUG, 'ticket=', '203.0.113.9', 'agent/1', 'X-Amz'].filter(value => text.includes(value))
  }

  it('names a route with parameters by its template and keeps nothing of the request', () => {
    const event = scrubTransactionEvent(transaction(`/api/presentations/${SLUG}/viewer`, 'GET', {
      'http.route': '/api/presentations/:slug/viewer',
      'params.slug': SLUG,
      'url.path.parameter.slug': SLUG,
    }))
    expect(event?.transaction).toBe('GET /api/presentations/:slug/viewer')
    expect(event?.contexts?.trace?.data).toEqual({
      'sentry.op': 'http.server',
      'sentry.source': 'route',
      'http.method': 'GET',
      'http.route': '/api/presentations/:slug/viewer',
      'http.status_code': 200,
    })
    expect(Object.keys(event!).sort()).toEqual(['contexts', 'environment', 'event_id', 'platform', 'spans', 'start_timestamp', 'timestamp', 'transaction', 'transaction_info', 'type'])
    expect(leaks(event)).toEqual([])
  })

  it('leaves out the name of the space', () => {
    const event = scrubTransactionEvent(transaction('/atelier/api/projects', 'GET', { 'http.route': '/api/projects' }))
    expect(event?.transaction).toBe('GET /api/projects')
    expect(JSON.stringify(event)).not.toContain('atelier')
    expect(scrubTransactionEvent(transaction('/atelier/edit/talk', 'GET'))).toBeNull()
  })

  it('keeps the timings of the spans, and the names of the middlewares and of the role read', () => {
    const event = scrubTransactionEvent(transaction(`/api/presentations/${SLUG}`, 'GET', { 'http.route': '/api/presentations/:slug' }))
    expect(event?.spans?.map(span => [span.description, span.timestamp])).toEqual([
      ['app-session', 1.1],
      ['actor.read', 1.2],
      ['cache.get_item', 1.3],
      ['GET https://bucket.example.org', 1.4],
    ])
    expect(leaks(event)).toEqual([])
  })

  it('names a route without parameters by its path', () => {
    const event = scrubTransactionEvent(transaction('/api/presentations', 'GET'))
    expect(event?.transaction).toBe('GET /api/presentations')
    expect(leaks(event)).toEqual([])
  })

  it('reads a route equal to the path as no template', () => {
    expect(scrubTransactionEvent(transaction(`/api/presentations/${SLUG}`, 'GET', { 'http.route': `/api/presentations/${SLUG}` }))).toBeNull()
    expect(scrubTransactionEvent(transaction('/api/presentations', 'GET', { 'http.route': '/api/presentations' }))?.transaction).toBe('GET /api/presentations')
  })

  it('drops a request that a middleware refused before the router gave it a template', () => {
    expect(scrubTransactionEvent(transaction(`/api/presentations/${SLUG}`, 'PUT', {}, 403))).toBeNull()
    expect(scrubTransactionEvent(transaction(`/api/presentations/${SLUG}`, 'GET', {}, 404))).toBeNull()
  })

  it('drops the pages, which the SDK names after an API route they call', () => {
    expect(scrubTransactionEvent(transaction(`/slides/${SLUG}`, 'GET', { 'http.route': '/api/presentations/:slug/viewer' }))).toBeNull()
  })

  it('drops a trace without a path, such as the role read of a collaboration socket', () => {
    expect(scrubTransactionEvent({ type: 'transaction', transaction: 'actor.read', contexts: { trace: { data: {} } } })).toBeNull()
  })
})

describe('the static API routes', () => {
  const API = join(import.meta.dirname, '../../layers/studio/server/api')
  const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

  // The routes Nitro gives the files of `server/api` without a parameter:
  // `index` serves its folder, a method suffix sets the method, a file without
  // one answers every method, and a `(group)` folder leaves the path.
  function staticRoutes(): string[] {
    return readdirSync(API, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
      .map(entry => relative(API, join(entry.parentPath, entry.name)))
      .filter(file => !file.includes('['))
      .flatMap((file) => {
        const parts = file.replace(/\.ts$/, '').split('/').filter(part => !/^\(.*\)$/.test(part))
        const name = parts.pop()!.split('.')
        const method = METHODS.includes(name.at(-1)!) ? name.pop()!.toUpperCase() : null
        const path = ['/api', ...parts, ...(name.join('.') === 'index' ? [] : [name.join('.')])].join('/')
        return method ? [`${method} ${path}`] : METHODS.map(each => `${each.toUpperCase()} ${path}`)
      })
      .sort()
  }

  it('lists the routes of the files without a parameter', () => {
    expect([...STATIC_API_ROUTES].sort()).toEqual(staticRoutes())
  })
})
