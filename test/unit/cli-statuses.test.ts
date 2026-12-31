import type { ArchiveOrigin } from '@vignettes/core/deck'
import type { DeckOutcome, DeckRoute, FailedAnswer, RemoteDraft } from '../../packages/cli/src/push-plan.ts'
import { Buffer } from 'node:buffer'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeDeckArchive } from '@vignettes/archive'
import { creationDraft, deckArchiveEntries, registerDeckExtension, resetDeckExtensions, TEXT_VOLUME_REFUSAL } from '@vignettes/core/deck'
import { textDigest } from '@vignettes/core/digest'
import { mediaName } from '@vignettes/core/media'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import manifest from '../../packages/cli/package.json' with { type: 'json' }
import { baseOf, readState, STATE_FILE, writeBase } from '../../packages/cli/src/files.ts'
import { readLocalDeck } from '../../packages/cli/src/local-deck.ts'
import { EXIT_CODES } from '../../packages/cli/src/output.ts'
import { ACTION_EXIT_CODES, deckOutcome, digestOutcome, outcomeExit, TOO_MANY_INVALID_TOKENS, TOO_MANY_TOKEN_REQUESTS } from '../../packages/cli/src/push-plan.ts'
import { currentTokenAnswer, runCommand } from './helpers/cli-run'
import { DEMO_CHECK_EXTENSION } from './helpers/demo-check.ts'

const ROUTES: DeckRoute[] = ['read', 'projects', 'create', 'reread', 'image', 'save', 'publish', 'markdown', 'meta']

const status = (code: number, over: Partial<Extract<FailedAnswer, { kind: 'status' }>> = {}): FailedAnswer => ({ kind: 'status', status: code, statusMessage: 'Refused', ...over })

const stopped = (code: Extract<DeckOutcome, { action: 'stopped' }>['code']): DeckOutcome => ({ action: 'stopped', code })

/** The outcome of each answer on each route of a deck. */
function expected(route: DeckRoute, name: string): DeckOutcome {
  switch (name) {
    case '301':
    case '302':
      return stopped('instance-redirect')
    case '400':
      return { action: 'refused', problem: 'instance-refused' }
    case '401':
      return stopped('token-refused')
    case '401 asking for a password':
      return { action: 'forbidden', reason: 'password' }
    case '403':
      return { action: 'forbidden', reason: 'refused' }
    case '404':
      return route === 'read' ? { action: 'absent' } : { action: 'forbidden', reason: 'refused' }
    case '409 with data.conflict':
      return route === 'create' ? { action: 'exists' } : { action: 'conflict' }
    case '409':
      return route === 'create' ? { action: 'exists' } : route === 'save' ? { action: 'live-session' } : { action: 'conflict' }
    case '413':
      return { action: 'refused', problem: route === 'image' ? 'image-refused' : 'deck-body-too-large' }
    case '415':
      return route === 'image' ? { action: 'refused', problem: 'image-refused' } : stopped('instance-error')
    case '429 of the requests of a token':
      return stopped('too-many-token-requests')
    case '429 of the volume of text':
      return stopped('too-much-text')
    case '429 of the refused tokens':
      return stopped('too-many-invalid-tokens')
    case 'a network error':
      return stopped('instance-unreachable')
    case 'a body outside its schema':
      return stopped('instance-answer')
    default:
      return stopped('instance-error')
  }
}

const ANSWERS: [string, FailedAnswer][] = [
  ['301', status(301)],
  ['302', status(302)],
  ['400', status(400)],
  ['401', status(401)],
  ['401 asking for a password', status(401, { data: { requiresPassword: true } })],
  ['403', status(403)],
  ['404', status(404)],
  ['409 with data.conflict', status(409, { data: { conflict: true } })],
  ['409', status(409)],
  ['411', status(411)],
  ['413', status(413)],
  ['415', status(415)],
  ['418, outside the table', status(418)],
  ['429 of the requests of a token', status(429, { statusMessage: TOO_MANY_TOKEN_REQUESTS })],
  ['429 of the refused tokens', status(429, { statusMessage: TOO_MANY_INVALID_TOKENS })],
  ['429 of the volume of text', status(429, { data: { reason: TEXT_VOLUME_REFUSAL } })],
  ['429 of another message', status(429)],
  ['500', status(500)],
  ['502', status(502)],
  ['503', status(503)],
  ['a network error', { kind: 'unreachable' }],
  ['a body outside its schema', { kind: 'unreadable' }],
]

describe('the answers of the routes of a deck (packages/cli/src/push-plan.ts)', () => {
  it.each(ROUTES.flatMap(route => ANSWERS.map(([name, answer]) => [route, name, answer] as const)))('gives the %s route its outcome for %s', (route, name, answer) => {
    expect(deckOutcome(route, answer)).toEqual(expected(route, name))
  })

  it('lets the next decks go after the codes 1, 4 and 5, and stops the command after the codes 3 and 6', () => {
    const exits = ANSWERS.flatMap(([, answer]) => ROUTES.map(route => deckOutcome(route, answer)))
      .flatMap(outcome => outcome.action === 'absent' ? [] : [outcomeExit(outcome)])
    for (const { exit, stops } of exits)
      expect(stops).toBe(exit === EXIT_CODES.authentication || exit === EXIT_CODES.instance)
    expect(new Set(exits.map(({ exit }) => exit))).toEqual(new Set([1, 3, 4, 5, 6]))
    expect(outcomeExit({ action: 'refused', problem: 'instance-refused' })).toEqual({ exit: EXIT_CODES.deckError, stops: false })
    expect(outcomeExit({ action: 'exists' })).toEqual({ exit: EXIT_CODES.conflict, stops: false })
    expect(outcomeExit(stopped('too-many-invalid-tokens'))).toEqual({ exit: EXIT_CODES.authentication, stops: true })
  })

  it('refuses a draft push did not send and an unfinished creation with the code 5, and gives each action its code', () => {
    expect(ACTION_EXIT_CODES).toEqual({
      'create': 0,
      'publish': 0,
      'created': 0,
      'published': 0,
      'identical': 0,
      'unpublished-draft': 5,
      'creation-unfinished': 5,
      'published-ahead': 5,
      'live-session': 5,
      'conflict': 5,
      'exists': 5,
      'digest-unchecked': 6,
      'forbidden': 4,
      'refused': 1,
      'stopped': 6,
      'skipped': 0,
    })
  })

  it('reads a 404 of the first read as an absent deck, then a 409 of the creation as a taken slug', () => {
    expect(deckOutcome('read', status(404))).toEqual({ action: 'absent' })
    expect(deckOutcome('create', status(409))).toEqual({ action: 'exists' })
    expect(deckOutcome('reread', status(404))).toEqual({ action: 'forbidden', reason: 'refused' })
  })

  it('stops on a save or a publication whose answer does not repeat the digest sent', () => {
    const digest = 'a'.repeat(64)
    expect(digestOutcome(digest, digest)).toBeNull()
    expect(digestOutcome(null, null)).toBeNull()
    for (const answered of [undefined, 'b'.repeat(64), null])
      expect(digestOutcome(digest, answered)).toEqual(stopped('digest-unchecked'))
    expect(digestOutcome(null, undefined)).toEqual(stopped('digest-unchecked'))
    expect(outcomeExit(stopped('digest-unchecked'))).toEqual({ exit: EXIT_CODES.instance, stops: true })
  })
})

// A made-up secret, and an instance in memory that answers each route of push
// as the studio does, but for the answer a test replaces: the creation keeps
// the draft of its creation, the save and the publication check the digest of
// the draft they replace or publish.
const SECRET = 'vgt_witness-secret-of-the-status-tests'
const ORIGIN = 'https://studio.example.test'
const PNG = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0])

type Replace = (call: { route: DeckRoute, slug: string }) => Response | undefined

interface Instance {
  /** The role of the account of the token: `editor` is a global role. */
  role?: 'editor' | 'viewer'
  /** The decks on the instance before the command. */
  decks?: Record<string, RemoteDraft>
  folders?: { slug: string, parent?: string, myGrant?: string, canCreateDeck?: boolean }[]
  /** Runs at each save, before its answer. */
  onSave?: (slug: string) => void
  /** The space keeps every deck private, and the text asks for another status. */
  keptPrivate?: boolean
}

function instance(replace: Replace, setup: Instance = {}) {
  const calls: string[] = []
  const decks = new Map(Object.entries(setup.decks ?? {}))
  const reads = new Map<string, number>()
  // The folder each creation names, null for none.
  const created = new Map<string, string | null>()
  const fetch: typeof globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    calls.push(`${method} ${url.pathname}${url.search}`)
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    if (url.pathname === '/api/tokens/current')
      return Response.json(currentTokenAnswer({ role: setup.role }))
    const slug = url.pathname === '/api/presentations' ? body.slug : url.pathname === '/api/media' ? url.searchParams.get('deck')! : url.pathname.split('/')[3] ?? ''
    let route: DeckRoute
    if (url.pathname === '/api/projects')
      route = 'projects'
    else if (url.pathname === '/api/media')
      route = 'image'
    else if (method === 'POST' && url.pathname === '/api/presentations')
      route = 'create'
    else if (method === 'PUT')
      route = 'save'
    else if (url.pathname.endsWith('/publish'))
      route = 'publish'
    else
      route = (reads.get(slug) ?? 0) === 0 ? 'read' : 'reread'
    if (route === 'read' || route === 'reread')
      reads.set(slug, (reads.get(slug) ?? 0) + 1)
    const replaced = replace({ route, slug })
    if (replaced)
      return replaced
    const deck = decks.get(slug)
    const conflict = () => Response.json({ statusCode: 409, statusMessage: 'Conflict', data: { conflict: true } }, { status: 409 })
    switch (route) {
      case 'projects':
        return Response.json(setup.folders ?? [])
      case 'read':
      case 'reread':
        return deck ? Response.json(deck) : Response.json({ statusCode: 404, statusMessage: 'Not found' }, { status: 404 })
      case 'create':
        created.set(slug, body.project ?? null)
        decks.set(slug, { content: creationDraft(body.raw, body.project ? { project: body.project } : {}), from: 'draft', stamp: 1, publishedRaw: null, publishedVersion: null })
        return Response.json({ slug }, { status: 201 })
      case 'image':
        return Response.json({ src: `/media/${((init.body as FormData).get('file') as File).name}` })
      case 'save':
        setup.onSave?.(slug)
        if (!deck || body.draftDigest !== (deck.from === 'draft' ? await textDigest(deck.content) : null))
          return conflict()
        decks.set(slug, { ...deck, content: body.raw, from: 'draft', stamp: (deck.stamp ?? 0) + 1 })
        return Response.json({ ok: true, stamp: (deck.stamp ?? 0) + 1, draftDigest: body.draftDigest })
      case 'publish':
        if (!deck || deck.from !== 'draft' || body.digest !== await textDigest(deck.content))
          return conflict()
        if ('expectedPublished' in body && body.expectedPublished !== (deck.publishedRaw === null ? null : await textDigest(deck.publishedRaw)))
          return conflict()
        decks.set(slug, { ...deck, publishedRaw: deck.content, publishedVersion: (deck.publishedVersion ?? 0) + 1 })
        return Response.json({ ok: true, bytes: 1, digest: body.digest, ...('expectedPublished' in body && { expectedPublished: body.expectedPublished }), ...(setup.keptPrivate && { keptPrivate: true }) })
    }
  }
  return { fetch, calls, decks, created }
}

let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'vignettes-statuses-'))
  writeFileSync(join(folder, 'first.md'), '---\ntitle: First\n---\n\n# One\n\n![a](./a.png)\n')
  writeFileSync(join(folder, 'second.md'), '---\ntitle: Second\n---\n\n# Two\n')
  writeFileSync(join(folder, 'third.md'), '---\ntitle: Third\nproject: cli\n---\n\n# Three\n')
  writeFileSync(join(folder, 'a.png'), PNG)
})
afterEach(() => rmSync(folder, { recursive: true }))

async function pushFiles(files: string[], replace: Replace, setup: Instance = {}, options: Record<string, unknown> = {}) {
  const { fetch, calls, decks, created } = instance(replace, setup)
  const run = await runCommand('push', { operands: files.map(file => join(folder, file)), fetch, options: { instance: ORIGIN, json: true, ...options }, environment: { token: SECRET, configHome: folder } })
  return { ...run, calls, decks, created, document: JSON.parse(run.stdout) }
}

const pushBoth = (replace: Replace, setup: Instance = {}) => pushFiles(['first.md', 'second.md'], replace, setup)

/** The text push sends for the file `name` of the folder. */
const sentOf = async (name: string) => (await readLocalDeck(join(folder, name))).sent

describe('the answers of an instance to push (packages/cli/src/commands/push.ts)', () => {
  it('reads the addresses of the checks once, before its first request to the instance, and publishes a deck with a warning', async () => {
    registerDeckExtension(DEMO_CHECK_EXTENSION)
    try {
      const deck = (id: string) => `---\ntitle: A\ndemo: https://index.example\n---\n\n# B\n\n:layout{src="demo:${id}"}\n`
      writeFileSync(join(folder, 'first.md'), deck('a'))
      writeFileSync(join(folder, 'second.md'), deck('b'))
      const { fetch: studio, calls } = instance(() => undefined)
      const fetch: typeof globalThis.fetch = async (input, init) => {
        if (!String(input).startsWith('https://index.example/'))
          return studio(input, init)
        calls.push(`${init?.method} ${String(input)}`)
        return Response.json(['a'])
      }
      const run = await runCommand('push', { operands: [join(folder, 'first.md'), join(folder, 'second.md')], fetch, options: { instance: ORIGIN, json: true }, environment: { token: SECRET, configHome: folder } })
      expect(calls.slice(0, 2)).toEqual(['GET https://index.example/index.json', 'GET /api/tokens/current'])
      expect(calls.filter(call => call.includes('index.example'))).toHaveLength(1)
      const document = JSON.parse(run.stdout)
      expect(document.results.map((result: { action: string }) => result.action)).toEqual(['created', 'created'])
      expect(document.results[1].problems).toEqual([expect.objectContaining({ code: 'demo-unknown', severity: 'warning', line: 8 })])
    }
    finally {
      resetDeckExtensions()
    }
  })

  const failing = ANSWERS.filter(([name]) => name !== 'a body outside its schema' && name !== 'a network error')
  // The decks of these tests have no folder: test 'keeps the results of the decks before a list of the folders that fails' reads the route of the folders. The markdown route is that of pull, tested below.
  it.each(ROUTES.filter(route => route !== 'projects' && route !== 'markdown' && route !== 'meta').flatMap(route => failing.map(([name, answer]) => [route, name, answer] as const)))('gives the %s route of the first deck its action and its code for %s, then sends or skips the second deck', async (route, name, answer) => {
    const status = answer.kind === 'status' ? answer : undefined
    const respond = () => Response.json({ statusCode: status!.status, statusMessage: status!.statusMessage, data: status!.data }, { status: status!.status, headers: status!.status < 400 ? { location: `/login?token=${SECRET}` } : {} })
    const run = await pushBoth(call => call.route === route && call.slug === 'first' ? respond() : undefined)
    const outcome = deckOutcome(route, answer)
    const [first, second] = run.document.results
    if (outcome.action === 'absent') {
      expect(first.action).toBe('created')
      expect(run.code).toBe(EXIT_CODES.success)
      return
    }
    const { exit, stops } = outcomeExit(outcome)
    expect(first.action).toBe(outcome.action)
    expect(run.code).toBe(exit)
    expect(second.action).toBe(stops ? 'skipped' : 'created')
    expect(run.stdout + run.stderr).not.toContain(SECRET)
  })

  it('refuses a deck on a 400 with the message of the server and the version of the command line, and sends the next decks', async () => {
    const run = await pushBoth(call => call.route === 'save' && call.slug === 'first' ? Response.json({ statusCode: 400, statusMessage: 'Invalid slug \u001B[31mred' }, { status: 400 }) : undefined)
    const [first, second] = run.document.results
    expect(first).toMatchObject({ action: 'refused', problems: [{ severity: 'error', code: 'instance-refused', message: expect.stringContaining(`Invalid slug \u001B[31mred. Command line ${manifest.version}`) }] })
    expect(second.action).toBe('created')
    expect(run.code).toBe(EXIT_CODES.deckError)
    const text = await runCommand('push', { operands: [join(folder, 'first.md')], fetch: instance(call => call.route === 'save' ? Response.json({ statusMessage: 'Invalid \u001B[2J' }, { status: 400 }) : undefined).fetch, options: { instance: ORIGIN }, environment: { token: SECRET, configHome: folder } })
    expect(text.stdout).toContain('Invalid [2J')
    expect([...text.stdout + text.stderr].filter(character => character < ' ' && character !== '\n')).toEqual([])
  })

  it.each([['create', 'deck-limit', 'write'], ['publish', 'text-limit', 'publish']])('refuses at the route %s a deck the space has no room for, with the message of the server, and sends the next decks', async (route, reason, action) => {
    const run = await pushBoth(call => call.route === route && call.slug === 'first' ? Response.json({ statusCode: 400, statusMessage: 'The space reaches its limit', data: { reason, limit: 3 } }, { status: 400 }) : undefined)
    const [first, second] = run.document.results
    expect(first).toMatchObject({ action: 'refused', problems: [{ severity: 'error', code: reason, message: `The instance did not ${action} first. The space reaches its limit.` }] })
    expect(second.action).toBe('created')
    expect(run.code).toBe(EXIT_CODES.deckError)
  })

  it('names each image it sends, in the result and in the text output, and an image the instance refuses with its reason', async () => {
    const name = (await readLocalDeck(join(folder, 'first.md'))).images[0]!.name
    const run = await pushBoth(() => undefined)
    expect(run.document.results.map((result: { files?: unknown }) => result.files)).toEqual([[{ path: './a.png', name }], undefined])
    const text = (options: Record<string, unknown>) => runCommand('push', { operands: [join(folder, 'first.md')], fetch: instance(() => undefined).fetch, options: { instance: ORIGIN, ...options }, environment: { token: SECRET, configHome: folder } })
    expect((await text({})).stdout).toContain(`  Sent ./a.png as /media/${name}.`)
    expect((await text({ 'dry-run': true })).stdout).toContain(`  Would send ./a.png as /media/${name}.`)
    const refusal = (data: unknown) => pushBoth(call => call.route === 'image' && call.slug === 'first' ? Response.json({ statusCode: 415, statusMessage: 'Unsupported image', data }, { status: 415 }) : undefined)
    const [refused] = (await refusal({ reason: 'type' })).document.results
    expect(refused).toMatchObject({ action: 'refused', files: [{ path: './a.png', name }], problems: [{ code: 'image-refused', message: `The instance refused the image ./a.png: Unsupported image (reason type). Command line ${manifest.version}.` }] })
    expect((await refusal({ reason: `${SECRET} other` })).document.results[0].problems[0].message).toBe(`The instance refused the image ./a.png: Unsupported image. Command line ${manifest.version}.`)
  })

  it('refuses a deck with an error before any request, and names the version of the command line', async () => {
    writeFileSync(join(folder, 'first.md'), '---\ntitle: First\n---\n\n# One\n\n![a](./absent.png)\n')
    const run = await pushBoth(() => undefined)
    expect(run.document.results[0]).toMatchObject({ action: 'refused', message: `first was not sent: fix its errors, then run the command again. Command line ${manifest.version}.` })
    expect(run.calls).toEqual([])
  })

  it.each(['save', 'publish'] as const)('stops after a %s whose answer does not repeat the digest, without another request, and names the two reads of pull', async (route) => {
    const run = await pushBoth(call => call.route === route ? Response.json({ ok: true, bytes: 1, stamp: 2 }) : undefined)
    const [first, second] = run.document.results
    expect(first).toMatchObject({ action: 'digest-unchecked', error: { code: 'digest-unchecked', message: expect.stringContaining('run vignettes pull first to read the published version, and vignettes pull first --draft to read the draft') } })
    expect(second.action).toBe('skipped')
    expect(run.code).toBe(EXIT_CODES.instance)
    expect(run.calls.at(-1)).toBe(route === 'save' ? 'PUT /api/presentations/first' : 'POST /api/presentations/first/publish')
  })

  it('stops on a network error and on an answer outside its schema, and skips the next decks', async () => {
    const unreachable = await pushBoth(call => call.route === 'image'
      ? (() => {
          throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
        })()
      : undefined)
    expect(unreachable.document.results.map((result: { action: string }) => result.action)).toEqual(['stopped', 'skipped'])
    expect(unreachable.code).toBe(EXIT_CODES.instance)
    const repeated = await pushBoth(call => call.route === 'read' ? Response.json({ content: `# ${SECRET}`, from: 'draft', stamp: 1, publishedRaw: null, publishedVersion: null }) : undefined)
    expect(repeated.document.results[0]).toMatchObject({ action: 'stopped', error: { code: 'instance-answer' } })
    expect(repeated.stdout).not.toContain(SECRET)
  })

  it('says that a space keeps private a deck whose text asks for another status', async () => {
    const run = await pushFiles(['first.md'], () => undefined, { keptPrivate: true })
    expect(run.code).toBe(0)
    expect(run.document.results[0]).toMatchObject({ action: 'created', warnings: [{ code: 'kept-private', message: expect.stringContaining('this space keeps every deck private') }] })
  })

  it('stops a created deck whose draft read again holds another text, with the code 5 and without a save or a publication', async () => {
    const run = await pushBoth(call => call.route === 'reread' && call.slug === 'first'
      ? Response.json({ content: '# SOMEONE ELSE TYPED THIS', from: 'draft', stamp: 2, publishedRaw: null, publishedVersion: null })
      : undefined)
    const [first, second] = run.document.results
    expect(first.action).toBe('conflict')
    expect(second.action).toBe('created')
    expect(run.code).toBe(EXIT_CODES.conflict)
    expect(run.calls.filter(call => call.endsWith('/first') || call.endsWith('/first/publish')).filter(call => !call.startsWith('GET'))).toEqual([])
  })

  it('saves with the digest of the draft it read and publishes with the digest of the text it sends, with --force over a published version the folder has no record of', async () => {
    const published = '---\ntitle: First\n---\n\n# Old\n'
    const run = await pushFiles(['first.md'], () => undefined, { decks: { first: { content: published, from: 'published', stamp: null, publishedRaw: published, publishedVersion: 4 } } }, { force: true })
    expect(run.document.results[0]).toMatchObject({ action: 'published', warnings: [{ code: 'published-replaced' }] })
    expect(run.decks.get('first')!.publishedRaw).toBe(await sentOf('first.md'))
    const drafted = { content: '---\ntitle: First\n---\n\n# Theirs\n', from: 'draft' as const, stamp: 7, publishedRaw: published, publishedVersion: 4 }
    let copied = false
    const forced = await pushFiles(['first.md'], () => undefined, { decks: { first: drafted }, onSave: () => {
      copied = existsSync(join(folder, 'first.md.replaced-7'))
    } }, { force: true })
    expect(forced.document.results[0]).toMatchObject({ action: 'published', replaced: join(realpathSync(folder), 'first.md.replaced-7') })
    expect(copied).toBe(true)
    expect(readFileSync(join(folder, 'first.md.replaced-7'), 'utf8')).toBe(drafted.content)
    expect(forced.decks.get('first')!.publishedRaw).toBe(await sentOf('first.md'))
  })

  it('refuses a draft it did not send and an unfinished creation with the code 5, without a save or a publication', async () => {
    const foreign = await pushFiles(['first.md'], () => undefined, { decks: { first: { content: '# Theirs', from: 'draft', stamp: 1, publishedRaw: null, publishedVersion: null } } })
    expect(foreign.document.results[0].action).toBe('unpublished-draft')
    expect(foreign.code).toBe(EXIT_CODES.conflict)
    writeFileSync(join(folder, 'open.md'), '---\ntitle: Open\nstatus: public\n---\n\n# Open\n')
    const unfinished = await pushFiles(['open.md'], () => undefined, { decks: { open: { content: creationDraft(await sentOf('open.md'), {}), from: 'draft', stamp: 1, publishedRaw: null, publishedVersion: null } } })
    expect(unfinished.document.results[0].action).toBe('creation-unfinished')
    expect(unfinished.code).toBe(EXIT_CODES.conflict)
    expect([...foreign.calls, ...unfinished.calls].filter(call => !call.startsWith('GET') && !call.startsWith('POST /api/media'))).toEqual([])
  })

  it('refuses a deck to create without a folder for a collaborator, and a folder where the account may not create one, and sends the next decks', async () => {
    const collaborator = { role: 'viewer' as const, folders: [{ slug: 'cli', myGrant: 'editor' }] }
    const unfiled = await pushFiles(['first.md', 'third.md'], () => undefined, collaborator)
    expect(unfiled.document.results.map((result: { action: string }) => result.action)).toEqual(['refused', 'created'])
    expect(unfiled.document.results[0].error.code).toBe('folder-required')
    expect(unfiled.code).toBe(EXIT_CODES.usage)
    expect(unfiled.calls.filter(call => call.includes('first') && !call.startsWith('GET'))).toEqual([])
    for (const folders of [[{ slug: 'cli', myGrant: 'viewer' }], []]) {
      const refused = await pushFiles(['third.md', 'second.md'], () => undefined, { role: 'viewer', folders }, { folder: undefined })
      expect(refused.document.results[0]).toMatchObject({ action: 'forbidden', error: { code: 'folder-refused' } })
      expect(refused.code).toBe(EXIT_CODES.permission)
      expect(refused.calls.filter(call => call.includes('third') && !call.startsWith('GET'))).toEqual([])
    }
  })

  it('creates a deck that names no folder in the default folder of the instance, and --folder or the project key wins over it', async () => {
    writeFileSync(join(folder, 'other.md'), '---\ntitle: Other\n---\n\n# Other\n')
    mkdirSync(join(folder, 'vignettes'))
    writeFileSync(join(folder, 'vignettes', 'folders.json'), JSON.stringify({ [ORIGIN]: 'vrac', 'https://other.example.test': 'cli' }))
    const collaborator = { role: 'viewer' as const, folders: [{ slug: 'vrac', myGrant: 'editor' }, { slug: 'cli', canCreateDeck: true }] }
    const planned = await pushFiles(['second.md', 'third.md'], () => undefined, collaborator, { 'dry-run': true })
    expect(planned.document.results).toMatchObject([
      { action: 'create', folder: 'vrac', message: 'second would be created in the folder vrac, then published.' },
      { action: 'create', folder: 'cli', message: 'third would be created in the folder cli, then published.' },
    ])
    const run = await pushFiles(['second.md', 'third.md'], () => undefined, collaborator)
    expect(run.document.results).toMatchObject([
      { action: 'created', folder: 'vrac', message: `Created and published second in the folder vrac: ${ORIGIN}/edit/second` },
      { action: 'created', folder: 'cli' },
    ])
    expect(Object.fromEntries(run.created)).toEqual({ second: 'vrac', third: 'cli' })
    const chosen = await pushFiles(['other.md'], () => undefined, collaborator, { folder: 'cli' })
    expect(chosen.document.results[0]).toMatchObject({ action: 'created', folder: 'cli', warnings: [] })
    const text = await runCommand('push', { operands: [join(folder, 'other.md')], fetch: instance(() => undefined, collaborator).fetch, options: { 'instance': ORIGIN, 'dry-run': true }, environment: { token: SECRET, configHome: folder } })
    expect(text.stdout).toContain('other would be created in the folder vrac, then published.')
  })

  it('creates a deck in the subfolder --folder names by its path', async () => {
    const collaborator = { role: 'viewer' as const, folders: [{ slug: 'cli', myGrant: 'editor' }, { slug: 'cli/drafts', parent: 'cli', myGrant: 'editor' }] }
    const run = await pushFiles(['second.md'], () => undefined, collaborator, { folder: 'cli/drafts' })
    expect(run.document.results[0]).toMatchObject({ action: 'created', folder: 'cli/drafts', message: `Created and published second in the folder cli/drafts: ${ORIGIN}/edit/second` })
    expect(Object.fromEntries(run.created)).toEqual({ second: 'cli/drafts' })
  })

  it('creates a deck without a folder for an account of a global role, says so, and names folder only for a creation', async () => {
    const run = await pushFiles(['second.md'], () => undefined)
    expect(run.document.results[0]).toMatchObject({ action: 'created', folder: null, message: `Created and published second without a folder: ${ORIGIN}/edit/second` })
    expect(Object.fromEntries(run.created)).toEqual({ second: null })
    expect((await pushFiles(['second.md'], () => undefined, {}, { 'dry-run': true })).document.results[0]).toMatchObject({ action: 'create', folder: null, message: 'second would be created without a folder, then published.' })
    const published = '---\ntitle: Second\n---\n\n# Old\n'
    const existing = await pushFiles(['second.md'], () => undefined, { decks: { second: { content: published, from: 'published', stamp: null, publishedRaw: published, publishedVersion: 1 } } }, { force: true })
    expect(existing.document.results[0].action).toBe('published')
    expect(existing.document.results[0]).not.toHaveProperty('folder')
  })

  it('refuses a deck whose default folder the account may not create a deck in, and names default-folder', async () => {
    mkdirSync(join(folder, 'vignettes'))
    writeFileSync(join(folder, 'vignettes', 'folders.json'), JSON.stringify({ [ORIGIN]: 'shut' }))
    const run = await pushFiles(['second.md'], () => undefined, { role: 'viewer', folders: [{ slug: 'shut', myGrant: 'editor', canCreateDeck: false }] })
    expect(run.document.results[0]).toMatchObject({ action: 'forbidden', error: { code: 'folder-refused', message: expect.stringContaining('vignettes default-folder <path>') } })
    expect(run.code).toBe(EXIT_CODES.permission)
    expect(run.calls.filter(call => !call.startsWith('GET'))).toEqual([])
  })

  it('reads folders.json for a deck to create without a folder alone', async () => {
    mkdirSync(join(folder, 'vignettes'))
    writeFileSync(join(folder, 'vignettes', 'folders.json'), '{ not json')
    const published = '---\ntitle: Second\n---\n\n# Old\n'
    const run = await pushFiles(['third.md', 'second.md'], () => undefined, { folders: [{ slug: 'cli', canCreateDeck: true }], decks: { second: { content: published, from: 'published', stamp: null, publishedRaw: published, publishedVersion: 1 } } }, { force: true })
    expect(run.document.results.map((result: { action: string }) => result.action)).toEqual(['created', 'published'])
    expect(run.code).toBe(EXIT_CODES.success)
    const unfiled = await pushFiles(['first.md', 'third.md'], () => undefined, { folders: [{ slug: 'cli', canCreateDeck: true }] })
    expect(unfiled.document.results).toMatchObject([{ action: 'refused', error: { code: 'unreadable-config' } }, { action: 'created' }])
    expect(unfiled.code).toBe(EXIT_CODES.usage)
  })

  it('keeps the results of the decks before a list of the folders that fails', async () => {
    const published = '---\ntitle: First\n---\n\n# Old\n'
    const run = await pushFiles(['first.md', 'third.md'], call => call.route === 'projects' ? Response.json({ statusCode: 429, statusMessage: TOO_MANY_TOKEN_REQUESTS }, { status: 429 }) : undefined, { decks: { first: { content: published, from: 'published', stamp: null, publishedRaw: published, publishedVersion: 1 } } }, { force: true })
    expect(run.document.results).toMatchObject([{ action: 'published' }, { action: 'stopped', error: { code: 'too-many-token-requests' } }])
    expect(run.code).toBe(EXIT_CODES.instance)
  })
})

// An instance in memory that answers `GET /api/presentations/:slug/markdown`
// with the text of each deck, as the studio does, but for the answer a test
// replaces.
function markdownInstance(replace: (slug: string) => Response | undefined, media: Record<string, Uint8Array | (() => Response)> = {}) {
  const calls: string[] = []
  const fetch: typeof globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input))
    calls.push(`${init.method ?? 'GET'} ${url.pathname}${url.search}`)
    if (url.pathname === '/api/tokens/current')
      return Response.json(currentTokenAnswer())
    if (url.pathname.startsWith('/media/')) {
      const image = media[decodeURIComponent(url.pathname.slice('/media/'.length))]
      if (typeof image === 'function')
        return image()
      return image ? new Response(image as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/png' } }) : Response.json({ statusCode: 404, statusMessage: 'Not found' }, { status: 404 })
    }
    const slug = url.pathname.split('/')[3]!
    const replaced = replace(slug)
    if (replaced)
      return replaced
    if (!url.pathname.endsWith('/markdown'))
      return Response.json({ content: `# ${slug}\n`, from: 'draft', stamp: 1, publishedRaw: `# ${slug} published\n`, publishedVersion: 1 })
    return new Response(`# ${slug}\n`, { headers: { 'content-type': 'text/markdown; charset=utf-8' } })
  }
  return { fetch, calls }
}

async function pullBoth(replace: (slug: string) => Response | undefined, options: Record<string, unknown> = {}) {
  const { fetch, calls } = markdownInstance(replace)
  mkdirSync(join(folder, 'pulled'), { recursive: true })
  const run = await runCommand('pull', { operands: ['first', 'second'], fetch, options: { instance: ORIGIN, json: true, out: join(folder, 'pulled'), ...options }, environment: { token: SECRET, configHome: folder } })
  return { ...run, calls, document: JSON.parse(run.stdout) }
}

describe('the answers of an instance to pull (packages/cli/src/commands/pull.ts)', () => {
  it.each(ANSWERS)('gives the read of the first deck its action and its code for %s, then reads or skips the second deck', async (name, answer) => {
    const respond = (): Response => {
      if (answer.kind === 'unreachable')
        throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
      if (answer.kind === 'unreadable')
        return Response.json({ content: '# first' })
      return Response.json({ statusCode: answer.status, statusMessage: answer.statusMessage, data: answer.data }, { status: answer.status, headers: answer.status < 400 ? { location: `/login?token=${SECRET}` } : {} })
    }
    const run = await pullBoth(slug => slug === 'first' ? respond() : undefined)
    const [first, second] = run.document.results
    const outcome = deckOutcome('markdown', answer)
    if (outcome.action === 'forbidden') {
      expect(first.action).toBe('forbidden')
      expect(run.code).toBe(EXIT_CODES.permission)
      expect(second.action).toBe('written')
      if (outcome.reason === 'password')
        expect(first.message).toBe('first asks for its password, which a token does not carry; open it in the studio.')
    }
    else {
      const code = outcome.action === 'stopped' ? outcome.code : 'instance-error'
      expect(first).toMatchObject({ action: 'stopped', error: { code } })
      expect(run.code).toBe(outcome.action === 'stopped' ? outcomeExit(outcome).exit : EXIT_CODES.instance)
      expect(second.action).toBe('skipped')
    }
    expect(run.stdout + run.stderr).not.toContain(SECRET)
    expect(run.calls.filter(call => call.includes('/second/'))).toEqual(second.action === 'skipped' ? [] : ['GET /api/presentations/second/markdown'])
  })

  it.each(ANSWERS)('gives the first read of --draft, the draft and its published version, its action and its code for %s', async (name, answer) => {
    const respond = (): Response => {
      if (answer.kind === 'unreachable')
        throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
      if (answer.kind === 'unreadable')
        return Response.json({ content: '# first' })
      return Response.json({ statusCode: answer.status, statusMessage: answer.statusMessage, data: answer.data }, { status: answer.status, headers: answer.status < 400 ? { location: `/login?token=${SECRET}` } : {} })
    }
    const run = await pullBoth(slug => slug === 'first' ? respond() : undefined, { draft: true })
    const [first, second] = run.document.results
    const outcome = deckOutcome('read', answer)
    expect(run.calls.filter(call => call.includes('/first'))).toEqual(['GET /api/presentations/first?draft'])
    if (outcome.action === 'absent' || outcome.action === 'forbidden') {
      expect(first.action).toBe('forbidden')
      expect(run.code).toBe(EXIT_CODES.permission)
      expect(second.action).toBe('written')
    }
    else {
      expect(first).toMatchObject({ action: 'stopped', error: { code: outcome.action === 'stopped' ? outcome.code : 'instance-error' } })
      expect(second.action).toBe('skipped')
    }
    expect(run.stdout + run.stderr).not.toContain(SECRET)
  })

  it('names a draft this account may not edit on a 403 of --draft, and refuses a text that holds the token or is not markdown', async () => {
    const frozen = await pullBoth(slug => slug === 'first' ? Response.json({ statusCode: 403, statusMessage: 'Forbidden' }, { status: 403 }) : undefined, { draft: true })
    expect(frozen.document.results[0]).toMatchObject({ action: 'forbidden', message: 'This account may not edit first: the deck is frozen or archived, or shared with this account for reading alone.' })
    expect(frozen.calls).toContain('GET /api/presentations/first?draft')
    expect(frozen.calls).not.toContain('GET /api/presentations/first/markdown?draft')
    for (const response of [new Response(`# ${SECRET}\n`, { headers: { 'content-type': 'text/markdown' } }), new Response('# first\n', { headers: { 'content-type': 'text/plain' } })]) {
      const refused = await pullBoth(slug => slug === 'first' ? response : undefined)
      expect(refused.document.results[0]).toMatchObject({ action: 'stopped', error: { code: 'instance-answer' } })
      expect(refused.code).toBe(EXIT_CODES.instance)
      expect(existsSync(join(folder, 'pulled', 'first.md'))).toBe(false)
      expect(refused.stdout).not.toContain(SECRET)
    }
  })

  it('stops on a body cut before its end, and keeps the results of the decks before it', async () => {
    const cut = () => new Response(new ReadableStream({ start: controller => controller.error(new TypeError('terminated', { cause: { code: 'ECONNRESET' } })) }), { headers: { 'content-type': 'text/markdown' } })
    const run = await pullBoth(slug => slug === 'second' ? cut() : undefined)
    const [first, second] = run.document.results
    expect(first.action).toBe('written')
    expect(second).toMatchObject({ action: 'stopped', error: { code: 'instance-unreachable', message: `The instance “${ORIGIN}” cannot be reached (ECONNRESET).` } })
    expect(run.code).toBe(EXIT_CODES.instance)
  })

  it('writes the bytes the instance sends, its byte order mark, its CRLF and its control characters kept', async () => {
    const RAW = Uint8Array.from([0xEF, 0xBB, 0xBF, 0x23, 0x20, 0x41, 0x0D, 0x0A, 0x1B, 0x62, 0xC2, 0x85, 0x0A])
    const run = await pullBoth(slug => slug === 'first' ? new Response(RAW, { headers: { 'content-type': 'text/markdown; charset=utf-8' } }) : undefined)
    expect(run.document.results[0].action).toBe('written')
    expect(new Uint8Array(readFileSync(join(folder, 'pulled', 'first.md')))).toEqual(RAW)
    expect((await pullBoth(() => undefined)).document.results.map((result: { action: string }) => result.action)).toEqual(['local-differs', 'identical'])
  })
})

describe('the answers of an instance to set (packages/cli/src/commands/set.ts)', () => {
  /** An instance that files each deck, unless `replace` gives an answer for its slug. */
  function filing(replace: (slug: string) => Response | undefined = () => undefined, token: { role?: string, scope?: string } = {}) {
    const calls: string[] = []
    const bodies: unknown[] = []
    const fetch: typeof globalThis.fetch = async (input, init = {}) => {
      const url = new URL(String(input))
      calls.push(`${init.method ?? 'GET'} ${url.pathname}${url.search}`)
      if (url.pathname === '/api/tokens/current')
        return Response.json(currentTokenAnswer(token))
      const slug = url.pathname.split('/')[4]!
      const body = JSON.parse(String(init.body)) as Record<string, string | null>
      bodies.push(body)
      const after = Object.fromEntries(Object.entries({ project: 'atelier', family: 'Old', ...body }).filter(([, value]) => value !== null))
      return replace(slug) ?? Response.json({ slug, ...after })
    }
    return { fetch, calls, bodies }
  }
  const setDecks = async (slugs: string[], options: Record<string, unknown>, instance = filing()) => {
    const run = await runCommand('set', { operands: slugs, fetch: instance.fetch, options: { instance: ORIGIN, json: true, ...options }, environment: { token: SECRET, configHome: folder } })
    return { ...run, calls: instance.calls, bodies: instance.bodies, document: JSON.parse(run.stdout) }
  }
  const refusal = (status: number, statusMessage: string, data?: unknown) => Response.json({ statusCode: status, statusMessage, ...(data !== undefined && { data }) }, { status })

  it('reads the token, then sends one request per deck in the order of the operands with the settings given alone, null for a --no- option, and gives the settings after the command', async () => {
    const run = await setDecks(['first', 'second'], { 'folder': 'vrac/drafts', 'no-family': true, 'variant': 'FR' })
    expect(run.calls).toEqual(['GET /api/tokens/current', 'PATCH /api/admin/decks/first', 'PATCH /api/admin/decks/second'])
    expect(run.bodies).toEqual([1, 2].map(() => ({ project: 'vrac/drafts', family: null, variantLabel: 'FR' })))
    expect(run.code).toBe(EXIT_CODES.success)
    expect(run.document.results).toEqual(['first', 'second'].map(slug => ({
      slug,
      action: 'set',
      folder: 'vrac/drafts',
      alias: null,
      family: null,
      variant: 'FR',
      replacedBy: null,
      message: `Set ${slug}: folder vrac/drafts, family none, variant FR.`,
    })))
  })

  it('sends ?dry-run under --dry-run, and gives the settings each deck would have with would-set', async () => {
    const run = await setDecks(['first'], { 'alias': 'first-stable', 'replaced-by': 'second', 'dry-run': true })
    expect(run.calls).toEqual(['GET /api/tokens/current', 'PATCH /api/admin/decks/first?dry-run'])
    expect(run.document.results).toEqual([{ slug: 'first', action: 'would-set', folder: 'atelier', alias: 'first-stable', family: 'Old', variant: null, replacedBy: 'second', message: 'Would set first: folder atelier, alias first-stable, family Old, replaced by second.' }])
  })

  it('refuses a deck on a 400 or a lifecycle 409 with the message of the server and with forbidden on a 403 or a 404, sends the next decks, and exits with the code of the first refusal', async () => {
    const answers: Record<string, Response> = {
      first: refusal(400, 'The family "Conf" belongs to another folder'),
      second: refusal(409, 'The deck is frozen', { reason: 'frozen' }),
      third: refusal(409, 'Another deck answers to this name, by its slug, its alias or its bundle', { reason: 'name-taken' }),
      fourth: refusal(404, 'Not found'),
      fifth: refusal(403, 'Owner or editor role required'),
    }
    const run = await setDecks(['first', 'second', 'third', 'fourth', 'fifth', 'sixth'], { 'no-alias': true }, filing(slug => answers[slug]))
    expect(run.document.results.map((result: { action: string }) => result.action)).toEqual(['refused', 'refused', 'refused', 'forbidden', 'forbidden', 'set'])
    expect(run.document.results[0]).toEqual({ slug: 'first', action: 'refused', message: 'The instance refused the settings of first: The family "Conf" belongs to another folder.' })
    expect(run.document.results[1]).toEqual({ slug: 'second', action: 'refused', message: 'The instance refused the settings of second: The deck is frozen.' })
    expect(run.document.results[2]).toEqual({ slug: 'third', action: 'refused', message: 'The instance refused the settings of third: Another deck answers to this name, by its slug, its alias or its bundle.' })
    expect(run.code).toBe(EXIT_CODES.deckError)
    expect(run.calls).toHaveLength(7)
  })

  it.each([
    ['401', refusal(401, 'Unauthorized'), 'token-refused', EXIT_CODES.authentication],
    ['429 of the requests of a token', refusal(429, TOO_MANY_TOKEN_REQUESTS), 'too-many-token-requests', EXIT_CODES.instance],
    ['500', refusal(500, 'Server error'), 'instance-error', EXIT_CODES.instance],
    ['409', refusal(409, 'Conflict'), 'instance-error', EXIT_CODES.instance],
  ])('stops the command on a %s with its code, and skips the next decks without a request', async (name, answer, code, exit) => {
    const run = await setDecks(['first', 'second'], { family: 'Conf' }, filing(slug => slug === 'first' ? answer : undefined))
    expect(run.document.results).toEqual([
      { slug: 'first', action: 'stopped', message: 'The command stopped at first.', error: { code, message: expect.any(String) } },
      { slug: 'second', action: 'skipped', message: 'second was not changed: the command stopped at an earlier deck.' },
    ])
    expect(run.code).toBe(exit)
    expect(run.calls).toEqual(['GET /api/tokens/current', 'PATCH /api/admin/decks/first'])
    expect(run.stdout + run.stderr).not.toContain(SECRET)
  })

  it('stops with route-refused or setting-refused and the code 4 on an instance of an earlier version', async () => {
    const route = await setDecks(['first', 'second'], { family: 'Conf' }, filing(() => refusal(403, 'This route does not accept a personal token')))
    expect(route.document).toMatchObject({ ok: false, error: { code: 'route-refused' } })
    expect(route.code).toBe(EXIT_CODES.permission)
    expect(route.calls).toEqual(['GET /api/tokens/current', 'PATCH /api/admin/decks/first'])

    const setting = await setDecks(['first', 'second'], { 'no-alias': true }, filing(() => refusal(403, 'A personal token cannot change alias')))
    expect(setting.document).toMatchObject({ ok: false, error: { code: 'setting-refused', message: expect.stringContaining('Update the instance') } })
    expect(setting.code).toBe(EXIT_CODES.permission)
    expect(setting.calls).toEqual(['GET /api/tokens/current', 'PATCH /api/admin/decks/first'])
  })

  it('stops after the read of the token with set-read-scope for a read token, and token-forbidden for an account without a global role, both with the code 4', async () => {
    const read = await setDecks(['first'], { family: 'Conf' }, filing(undefined, { scope: 'read' }))
    expect(read.document).toMatchObject({ ok: false, error: { code: 'set-read-scope' } })
    const viewer = await setDecks(['first'], { family: 'Conf' }, filing(undefined, { role: 'viewer' }))
    expect(viewer.document).toMatchObject({ ok: false, error: { code: 'token-forbidden' } })
    for (const run of [read, viewer]) {
      expect(run.code).toBe(EXIT_CODES.permission)
      expect(run.calls).toEqual(['GET /api/tokens/current'])
    }
  })

  it('refuses under --dry-run a deck outside the folder that the first deck gives a new family', async () => {
    const run = await setDecks(['first', 'second', 'third'], { 'family': 'Conf', 'dry-run': true }, filing(slug => slug === 'second' ? Response.json({ slug, project: 'vrac', family: 'Conf' }) : undefined))
    expect(run.document.results.map((result: { action: string }) => result.action)).toEqual(['would-set', 'refused', 'would-set'])
    expect(run.code).toBe(EXIT_CODES.deckError)
  })

  it('writes a line per deck in the text output', async () => {
    const run = await runCommand('set', { operands: ['first'], fetch: filing().fetch, options: { instance: ORIGIN, family: 'Conf' }, environment: { token: SECRET, configHome: folder } })
    expect(run.stdout).toBe('first  set  Set first: folder atelier, family Conf.\n')
  })
})

describe('the version a deck file comes from (.vignettes/state.json)', () => {
  const PUBLISHED = '---\ntitle: First\n---\n\n# Old\n'
  const publishedDeck = (over: Partial<RemoteDraft> = {}): RemoteDraft => ({ content: PUBLISHED, from: 'published', stamp: null, publishedRaw: PUBLISHED, publishedVersion: 4, ...over })
  const home = () => realpathSync(folder)
  const writes = (calls: string[]) => calls.filter(call => !call.startsWith('GET'))

  it('stops a deck whose published version the folder has no record of, without a write, under --dry-run too', async () => {
    for (const options of [{}, { 'dry-run': true }]) {
      const run = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck() } }, options)
      expect(run.document.results[0]).toMatchObject({ action: 'published-ahead', message: expect.stringContaining(`The folder "${home()}" keeps no record of the version first comes from`) })
      expect(run.document.results[0].message).toContain(`vignettes pull first --draft --force --out "${home()}"`)
      expect(run.document.results[0].message).toContain(`vignettes push "${join(folder, 'first.md')}" --force`)
      expect(run.code).toBe(EXIT_CODES.conflict)
      expect(writes(run.calls)).toEqual([])
      expect(existsSync(join(folder, STATE_FILE))).toBe(false)
    }
  })

  it('publishes over the published version the file comes from, and over the draft it saw published since, then records the text sent', async () => {
    const sent = await sentOf('first.md')
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED) })
    const run = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck() } })
    expect(run.document.results[0].action).toBe('published')
    expect(baseOf(await readState(home()), ORIGIN, 'first')).toEqual({ published: await textDigest(sent), draft: await textDigest(sent) })
    const seen = '---\ntitle: First\n---\n\n# Seen draft\n'
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED), draft: await textDigest(seen) })
    const after = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck({ content: seen, publishedRaw: seen }) } })
    expect(after.document.results[0].action).toBe('published')
  })

  it('names --slug and the file pull writes when the slug is not the name of the file', async () => {
    writeFileSync(join(folder, 'other.md'), '---\ntitle: First\n---\n\n# Mine\n')
    const run = await pushFiles(['other.md'], () => undefined, { decks: { first: publishedDeck() } }, { slug: 'first' })
    expect(run.document.results[0].action).toBe('published-ahead')
    expect(run.document.results[0].message).toContain(`which writes "${join(home(), 'first.md')}"`)
    expect(run.document.results[0].message).toContain(`vignettes push "${join(folder, 'other.md')}" --slug first --force`)
  })

  it('stops on another published version, and --force publishes over it with its warning', async () => {
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest('# Another\n') })
    const run = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck() } })
    expect(run.document.results[0]).toMatchObject({ action: 'published-ahead', message: expect.stringContaining(`Someone published or unpublished first on ${ORIGIN} since this file was pulled or pushed.`) })
    expect(writes(run.calls)).toEqual([])
    const forced = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck() } }, { force: true })
    expect(forced.document.results[0]).toMatchObject({ action: 'published', warnings: [{ code: 'published-replaced' }] })
  })

  it('stops when the deck was unpublished since, and lets a deck without a published version and without a record go', async () => {
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED) })
    const draftOnly = { content: '# Draft\n', from: 'draft' as const, stamp: 1, publishedRaw: null, publishedVersion: null }
    const unpublished = await pushFiles(['first.md'], () => undefined, { decks: { first: draftOnly } }, { force: false })
    expect(unpublished.document.results[0].action).toBe('published-ahead')
    writeFileSync(join(folder, 'new.md'), '---\ntitle: New\n---\n\n# New\n')
    const created = await pushFiles(['new.md'], () => undefined, {})
    expect(created.document.results[0].action).toBe('created')
    expect(baseOf(await readState(home()), ORIGIN, 'new')).toBeDefined()
  })

  it('publishes without --force a draft the file was pulled from, and stops on a draft written since', async () => {
    const pulled = '---\ntitle: First\n---\n\n# Pulled draft\n'
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED), draft: await textDigest(pulled) })
    const run = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck({ content: pulled, from: 'draft', stamp: 3 }) } })
    expect(run.document.results[0].action).toBe('published')
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED), draft: await textDigest(pulled) })
    const written = await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck({ content: '# Typed since\n', from: 'draft', stamp: 4 }) } })
    expect(written.document.results[0].action).toBe('unpublished-draft')
  })

  it('stops on a publication refused because another version was published meanwhile, after its save', async () => {
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED) })
    const run = await pushFiles(['first.md'], call => call.route === 'publish' ? Response.json({ statusCode: 409, statusMessage: 'Conflict', data: { conflict: true } }, { status: 409 }) : undefined, { decks: { first: publishedDeck() } })
    expect(run.document.results[0].action).toBe('conflict')
    expect(run.code).toBe(EXIT_CODES.conflict)
    expect(baseOf(await readState(home()), ORIGIN, 'first')).toEqual({ published: await textDigest(PUBLISHED) })
  })

  it('stops on a publication whose answer repeats the digest of the text but not the published version it expected, with the code 6', async () => {
    await writeBase(home(), ORIGIN, 'first', { published: await textDigest(PUBLISHED) })
    const digest = await textDigest(await sentOf('first.md'))
    const run = await pushFiles(['first.md'], call => call.route === 'publish' ? Response.json({ ok: true, bytes: 1, digest }) : undefined, { decks: { first: publishedDeck() } })
    expect(run.document.results[0].action).toBe('digest-unchecked')
    expect(run.code).toBe(EXIT_CODES.instance)
  })

  it('keeps the action and its code with a warning when it cannot record the version, for push and for pull', async () => {
    mkdirSync(join(folder, '.vignettes'))
    chmodSync(join(folder, '.vignettes'), 0o555)
    try {
      writeFileSync(join(folder, 'new.md'), '---\ntitle: New\n---\n\n# New\n')
      const created = await pushFiles(['new.md'], () => undefined, {})
      expect(created.code).toBe(EXIT_CODES.success)
      expect(created.document.results[0]).toMatchObject({ action: 'created', warnings: [{ code: 'state-unwritten', message: expect.stringContaining(join(home(), STATE_FILE)) }] })
      const { fetch } = markdownInstance(() => undefined)
      const pulled = await runCommand('pull', { operands: ['first'], fetch, options: { instance: ORIGIN, json: true, out: folder, force: true }, environment: { token: SECRET, configHome: folder } })
      expect(pulled.code).toBe(EXIT_CODES.success)
      expect(JSON.parse(pulled.stdout).results[0]).toMatchObject({ action: 'written', warnings: [{ code: 'state-unwritten' }] })
    }
    finally {
      chmodSync(join(folder, '.vignettes'), 0o755)
    }
  })

  it('records nothing under --dry-run, nor after a pull that leaves a local file with another text', async () => {
    writeFileSync(join(folder, 'new.md'), '---\ntitle: New\n---\n\n# New\n')
    expect((await pushFiles(['new.md'], () => undefined, {}, { 'dry-run': true })).document.results[0].action).toBe('create')
    const base = { published: await textDigest(PUBLISHED) }
    await writeBase(home(), ORIGIN, 'first', base)
    expect((await pushFiles(['first.md'], () => undefined, { decks: { first: publishedDeck() } }, { 'dry-run': true })).document.results[0].action).toBe('publish')
    expect(await readState(home())).toEqual({ version: 1, instances: { [ORIGIN]: { first: base } } })
    const { fetch } = markdownInstance(() => undefined)
    const pulled = await runCommand('pull', { operands: ['first'], fetch, options: { instance: ORIGIN, json: true, out: folder }, environment: { token: SECRET, configHome: folder } })
    expect(JSON.parse(pulled.stdout).results[0].action).toBe('local-differs')
    expect(baseOf(await readState(home()), ORIGIN, 'first')).toEqual(base)
  })

  it('reads the state file of every folder before the first request', async () => {
    mkdirSync(join(folder, 'other', '.vignettes'), { recursive: true })
    writeFileSync(join(folder, 'other', 'other.md'), '---\ntitle: Other\n---\n\n# Other\n')
    writeFileSync(join(folder, 'other', STATE_FILE), '{')
    const { fetch, calls } = instance(() => undefined)
    const run = await runCommand('push', { operands: [join(folder, 'first.md'), join(folder, 'other', 'other.md')], fetch, options: { instance: ORIGIN, json: true }, environment: { token: SECRET, configHome: folder } })
    expect(run.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(run.stdout)).toMatchObject({ error: { code: 'state-unreadable' } })
    expect(calls).toEqual([])
  })

  it('stops the command on a state file it cannot read, before any request', async () => {
    mkdirSync(join(folder, '.vignettes'))
    writeFileSync(join(folder, STATE_FILE), '{')
    for (const command of ['push', 'pull'] as const) {
      const { fetch, calls } = instance(() => undefined)
      const run = await runCommand(command, { operands: [command === 'push' ? join(folder, 'first.md') : 'first'], fetch, options: { instance: ORIGIN, json: true, ...(command === 'pull' && { out: folder }) }, environment: { token: SECRET, configHome: folder } })
      expect(run.code).toBe(EXIT_CODES.usage)
      expect(JSON.parse(run.stdout)).toMatchObject({ ok: false, error: { code: 'state-unreadable' } })
      expect(calls).toEqual([])
    }
  })

  it('records the version pull writes: the published version, or the draft with the published version read first', async () => {
    const published = await pullBoth(() => undefined)
    expect(published.document.results.map((result: { action: string }) => result.action)).toEqual(['written', 'written'])
    const pulled = realpathSync(join(folder, 'pulled'))
    expect(baseOf(await readState(pulled), ORIGIN, 'first')).toEqual({ published: await textDigest('# first\n') })
    const draft = await pullBoth(() => undefined, { draft: true, force: true })
    expect(draft.calls.filter(call => call.includes('/first'))).toEqual(['GET /api/presentations/first?draft', 'GET /api/presentations/first/markdown?draft'])
    expect(baseOf(await readState(pulled), ORIGIN, 'first')).toEqual({ published: await textDigest('# first published\n'), draft: await textDigest('# first\n') })
  })
})

describe('the uploaded images of a pulled deck', () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
  const OTHER = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 4, 5, 6])
  let name: string
  beforeEach(async () => {
    name = await mediaName(PNG, 'image/png')
  })
  const text = () => `# Deck\n\n![A](/media/${name}) ![B](/media/${name}?v=2) ![C](/media/unknown.png)\n`
  const pull = async (media: Record<string, Uint8Array | (() => Response)>, options: Record<string, unknown> = {}, body = text()) => {
    const { fetch, calls } = markdownInstance(() => new Response(body, { headers: { 'content-type': 'text/markdown; charset=utf-8' } }), media)
    const run = await runCommand('pull', { operands: ['deck'], fetch, options: { instance: ORIGIN, json: true, out: folder, ...options }, environment: { token: SECRET, configHome: folder } })
    return { ...run, calls, result: JSON.parse(run.stdout).results[0] }
  }
  const file = () => readFileSync(join(folder, 'deck.md'), 'utf8')

  it('writes each uploaded image to media/ and cites it there, then pulls again without a request of an image', async () => {
    const first = await pull({ [name]: PNG })
    expect(first.result.action).toBe('written')
    expect(readFileSync(join(folder, 'media', name))).toEqual(Buffer.from(PNG))
    expect(file()).toBe(`# Deck\n\n![A](media/${name}) ![B](/media/${name}?v=2) ![C](/media/unknown.png)\n`)
    expect(first.calls.filter(call => call.startsWith('GET /media/'))).toEqual([`GET /media/${name}`])
    const again = await pull({})
    expect(again.result.action).toBe('identical')
    expect(again.calls.filter(call => call.startsWith('GET /media/'))).toEqual([])
    expect(readdirSync(join(folder, 'media'))).toEqual([name])
  })

  it('writes again without --force the file of an earlier pull, and one whose image came since', async () => {
    writeFileSync(join(folder, 'deck.md'), text())
    expect((await pull({ [name]: PNG })).result.action).toBe('written')
    expect(file()).toContain(`![A](media/${name})`)
    rmSync(join(folder, 'media'), { recursive: true })
    writeFileSync(join(folder, 'deck.md'), text())
    const refused = await pull({})
    expect(refused.result).toMatchObject({ action: 'identical', warnings: [{ code: 'image-unpulled', message: expect.stringContaining(`/media/${name}`) }] })
    expect((await pull({ [name]: PNG })).result.action).toBe('written')
    expect(file()).toContain(`![A](media/${name})`)
  })

  it('leaves the address of an image whose bytes do not give its name, without writing them', async () => {
    const run = await pull({ [name]: OTHER })
    expect(run.result).toMatchObject({ action: 'written', warnings: [{ code: 'image-unpulled' }] })
    expect(file()).toContain(`![A](/media/${name})`)
    expect(existsSync(join(folder, 'media', name))).toBe(false)
  })

  it('stops on a local image with other bytes without a write, and --force copies it first', async () => {
    mkdirSync(join(folder, 'media'))
    writeFileSync(join(folder, 'media', name), OTHER)
    const kept = await pull({ [name]: PNG })
    expect(kept.result).toMatchObject({ action: 'local-differs', message: expect.stringContaining(join(folder, 'media', name)) })
    expect(kept.code).toBe(EXIT_CODES.conflict)
    expect(existsSync(join(folder, 'deck.md'))).toBe(false)
    expect(readdirSync(join(folder, 'media'))).toEqual([name])
    const forced = await pull({ [name]: PNG }, { force: true })
    expect(forced.result).toMatchObject({ action: 'written', replacedImages: [expect.stringContaining(`${name}.replaced-local-`)] })
    expect(readFileSync(join(folder, 'media', name))).toEqual(Buffer.from(PNG))
  })

  it.each([
    ['401', () => Response.json({ statusCode: 401, statusMessage: 'Unauthorized' }, { status: 401 }), 'token-refused'],
    ['429', () => Response.json({ statusCode: 429, statusMessage: 'Too many requests with this token, try again later' }, { status: 429 }), 'too-many-token-requests'],
    ['500', () => Response.json({ statusCode: 500, statusMessage: 'Error' }, { status: 500 }), 'instance-error'],
    ['redirection', () => new Response(null, { status: 302, headers: { location: '/login' } }), 'instance-redirect'],
  ] as const)('stops the command on a %s of an image, without writing, and removes the image read before it', async (_, answer, code) => {
    const body = `# Deck\n\n![A](/media/${name}) ![B](/media/${'b'.repeat(32)}.png)\n`
    const run = await pull({ [name]: PNG, [`${'b'.repeat(32)}.png`]: answer }, {}, body)
    expect(run.result).toMatchObject({ action: 'stopped', error: { code } })
    expect(existsSync(join(folder, 'deck.md'))).toBe(false)
    expect(existsSync(join(folder, 'media')) ? readdirSync(join(folder, 'media')) : []).toEqual([])
  })

  it.each(ANSWERS)('gives the read of an image its outcome for %s: the address kept, or the command stopped', async (_, answer) => {
    const respond = (): Response => {
      if (answer.kind === 'unreachable')
        throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
      if (answer.kind === 'unreadable')
        return Response.json({ content: '# not an image' })
      return Response.json({ statusCode: answer.status, statusMessage: answer.statusMessage, data: answer.data }, { status: answer.status, headers: answer.status < 400 ? { location: '/login' } : {} })
    }
    const run = await pull({ [name]: respond })
    const kept = answer.kind === 'unreadable' || (answer.kind === 'status' && [403, 404, 413, 415].includes(answer.status))
    if (kept) {
      expect(run.result).toMatchObject({ action: 'written', warnings: [{ code: 'image-unpulled' }] })
      expect(file()).toContain(`![A](/media/${name})`)
    }
    else {
      expect(run.result.action).toBe('stopped')
      expect(existsSync(join(folder, 'deck.md'))).toBe(false)
    }
    expect(run.stdout).not.toContain(SECRET)
  })

  it('stops the command on a body cut while an image is read, and removes the image read before it', async () => {
    const second = `${'b'.repeat(32)}.png`
    const cut = () => new Response(new ReadableStream({ start: controller => controller.error(new TypeError('terminated', { cause: { code: 'ECONNRESET' } })) }), { headers: { 'content-type': 'image/png' } })
    const run = await pull({ [name]: PNG, [second]: cut }, {}, `# Deck\n\n![A](/media/${name}) ![B](/media/${second})\n`)
    expect(run.result).toMatchObject({ action: 'stopped', error: { code: 'instance-unreachable', message: `The instance “${ORIGIN}” cannot be reached (ECONNRESET).` } })
    expect(existsSync(join(folder, 'media')) ? readdirSync(join(folder, 'media')) : []).toEqual([])
  })

  it('stops the command on a text that is not UTF-8, without writing', async () => {
    const { fetch } = markdownInstance(() => new Response(Uint8Array.from([0x23, 0x20, 0xFF, 0x0A]), { headers: { 'content-type': 'text/markdown; charset=utf-8' } }))
    const run = await runCommand('pull', { operands: ['deck'], fetch, options: { instance: ORIGIN, json: true, out: folder }, environment: { token: SECRET, configHome: folder } })
    expect(JSON.parse(run.stdout).results[0]).toMatchObject({ action: 'stopped', error: { code: 'instance-answer' } })
    expect(existsSync(join(folder, 'deck.md'))).toBe(false)
  })

  it('keeps the warning of an image it could not download when the local file holds another text', async () => {
    writeFileSync(join(folder, 'deck.md'), '# Mine\n')
    const run = await pull({})
    expect(run.result).toMatchObject({ action: 'local-differs', warnings: [{ code: 'image-unpulled' }] })
    expect(file()).toBe('# Mine\n')
  })

  it('stops reading a body without Content-Length once it passes the weight an instance accepts', async () => {
    const chunk = new Uint8Array(1024 * 1024)
    const endless = () => new Response(new ReadableStream({ pull: controller => controller.enqueue(chunk) }), { headers: { 'content-type': 'image/png' } })
    const run = await pull({ [name]: endless })
    expect(run.result).toMatchObject({ action: 'written', warnings: [{ code: 'image-unpulled' }] })
  })

  it.each([
    ['403', () => Response.json({ statusCode: 403, statusMessage: 'Forbidden' }, { status: 403 })],
    ['413', () => Response.json({ statusCode: 413, statusMessage: 'Too large' }, { status: 413 })],
    ['415', () => Response.json({ statusCode: 415, statusMessage: 'Unsupported' }, { status: 415 })],
    ['a body above the weight an instance accepts', () => new Response(null, { headers: { 'content-length': String(11 * 1024 * 1024) } })],
  ] as const)('keeps the address of an image on %s, with a warning', async (_, answer) => {
    const run = await pull({ [name]: answer })
    expect(run.result).toMatchObject({ action: 'written', warnings: [{ code: 'image-unpulled' }] })
    expect(file()).toContain(`![A](/media/${name})`)
  })

  it('stops before the images of a deck that would pass the requests of a token', async () => {
    const many = Array.from({ length: 300 }, (_, i) => `![${i}](/media/${i.toString(16).padStart(32, '0')}.png)`).join('\n')
    const run = await pull({}, {}, `# Deck\n\n${many}\n`)
    expect(run.result).toMatchObject({ action: 'stopped', error: { code: 'too-many-requests-planned' } })
    expect(run.calls.filter(call => call.startsWith('GET /media/'))).toEqual([])
  })

  it('refuses a symbolic link at media/ before any write', async () => {
    mkdirSync(join(folder, 'elsewhere'))
    symlinkSync(join(folder, 'elsewhere'), join(folder, 'media'))
    const run = await pull({ [name]: PNG })
    expect(run.result).toMatchObject({ action: 'refused', error: { code: 'pulled-link' } })
    expect(readdirSync(join(folder, 'elsewhere'))).toEqual([])
  })
})

describe('the archive of a deck (vignettes push deck.zip)', () => {
  const PUBLISHED = '---\ntitle: First\n---\n\n# Old\n'
  const TEXT = '---\ntitle: First\n---\n\n# One\n\n![a](media/{name})\n'
  const publishedDeck = (): RemoteDraft => ({ content: PUBLISHED, from: 'published', stamp: null, publishedRaw: PUBLISHED, publishedVersion: 4 })

  /** Writes `first.zip`, the archive of the text with `a.png`, and gives the name of the image. */
  async function writeArchive(origin?: ArchiveOrigin, text = TEXT): Promise<string> {
    const name = await mediaName(PNG, 'image/png')
    const raw = text.replace('media/{name}', `/media/${name}`)
    writeFileSync(join(folder, 'first.zip'), writeDeckArchive(deckArchiveEntries({ slug: 'first', raw, images: [{ name, data: PNG }], ...(origin && { origin }) })))
    return name
  }

  it('sends the text and the images that push sends for the folder of the archive, and writes no state file', async () => {
    const name = await writeArchive()
    mkdirSync(join(folder, 'unzipped', 'media'), { recursive: true })
    writeFileSync(join(folder, 'unzipped', 'first.md'), TEXT.replace('{name}', name))
    writeFileSync(join(folder, 'unzipped', 'media', name), PNG)
    const archive = await pushFiles(['first.zip'], () => undefined)
    const unzipped = await pushFiles(['unzipped/first.md'], () => undefined)
    expect(archive.document.results[0]).toMatchObject({ action: 'created', slug: 'first', files: [{ path: `media/${name}`, name }] })
    expect(archive.decks.get('first')).toEqual(unzipped.decks.get('first'))
    expect(archive.calls).toEqual(unzipped.calls)
    expect(existsSync(join(folder, STATE_FILE))).toBe(false)
    expect(existsSync(join(folder, 'unzipped', STATE_FILE))).toBe(true)
  })

  it('publishes over the version the archive was downloaded from, and stops on a version published since or on another instance', async () => {
    const origin = { instance: ORIGIN, slug: 'first', published: await textDigest(PUBLISHED) }
    await writeArchive(origin)
    expect((await pushFiles(['first.zip'], () => undefined, { decks: { first: publishedDeck() } })).document.results[0].action).toBe('published')
    for (const [other, cause] of [
      [{ ...origin, published: await textDigest('# Another\n') }, 'differs from the one this archive was downloaded from'],
      [{ ...origin, instance: 'https://other.example' }, `comes from first in another instance, https://other.example, and the published version of first on ${ORIGIN} differs from it. Check that ${ORIGIN} is where you want to push it. Download`],
      // An archive received from anyone chooses this address: no command to run repeats it.
      [{ ...origin, instance: 'https://$(id)' }, `Check that ${ORIGIN} is where you want to push it. Download`],
      [{ ...origin, slug: 'second' }, 'does not name the version of first'],
    ] as const) {
      await writeArchive(other)
      const run = await pushFiles(['first.zip'], () => undefined, { decks: { first: publishedDeck() } })
      expect(run.document.results[0]).toMatchObject({ action: 'published-ahead', message: expect.stringMatching(/run vignettes push "[^"]+first\.zip" (?:--instance \S+ )?--force/) })
      expect(run.document.results[0].message).toContain(cause)
      expect(run.document.results[0].message).not.toContain('vignettes pull')
      expect(run.document.results[0].message.match(/--instance \S+/g) ?? []).toEqual(other.instance === ORIGIN ? [] : [`--instance ${ORIGIN}`])
      expect(run.calls.filter(call => !call.startsWith('GET'))).toEqual([])
    }
    const forced = await pushFiles(['first.zip'], () => undefined, { decks: { first: publishedDeck() } }, { force: true })
    expect(forced.document.results[0]).toMatchObject({ action: 'published', warnings: [{ code: 'published-replaced' }] })
    expect(existsSync(join(folder, STATE_FILE))).toBe(false)
  })

  it('publishes without --force over the draft the archive was downloaded from, and reads no state file beside it', async () => {
    const draft = '---\ntitle: First\n---\n\n# Draft\n'
    await writeBase(realpathSync(folder), ORIGIN, 'first', { published: await textDigest('# Another\n') })
    await writeArchive({ instance: ORIGIN, slug: 'first', published: await textDigest(PUBLISHED), draft: await textDigest(draft) })
    const run = await pushFiles(['first.zip'], () => undefined, { decks: { first: { ...publishedDeck(), content: draft, from: 'draft', stamp: 3 } } })
    expect(run.document.results[0].action).toBe('published')
  })

  it('writes the draft that --force replaces beside the archive', async () => {
    await writeArchive({ instance: ORIGIN, slug: 'first', published: await textDigest(PUBLISHED) })
    const theirs = '---\ntitle: First\n---\n\n# Theirs\n'
    const run = await pushFiles(['first.zip'], () => undefined, { decks: { first: { ...publishedDeck(), content: theirs, from: 'draft', stamp: 7 } } }, { force: true })
    expect(run.document.results[0]).toMatchObject({ action: 'published', replaced: join(realpathSync(folder), 'first.md.replaced-7') })
    expect(readFileSync(join(folder, 'first.md.replaced-7'), 'utf8')).toBe(theirs)
  })

  it('stops an archive without an origin on a published deck, as a file without a record', async () => {
    await writeArchive()
    const run = await pushFiles(['first.zip'], () => undefined, { decks: { first: publishedDeck() } })
    expect(run.document.results[0]).toMatchObject({ action: 'published-ahead', message: expect.stringContaining(`The archive "${join(folder, 'first.zip')}" does not name the version of first`) })
  })

  it('refuses a local source without an entry in the archive, as image-missing', async () => {
    await writeArchive(undefined, `${TEXT}\n![b](media/absent.png)\n`)
    const run = await pushFiles(['first.zip'], () => undefined)
    expect(run.document.results[0]).toMatchObject({ action: 'refused', problems: [expect.objectContaining({ code: 'image-missing', line: 9 })] })
    expect(run.calls).toEqual([])
  })

  it('stops on an archive it refuses, with the code 2 and its reason', async () => {
    writeFileSync(join(folder, 'first.zip'), '# Not a zip\n')
    const run = await runCommand('push', { operands: [join(folder, 'first.zip')], fetch: instance(() => undefined).fetch, options: { instance: ORIGIN }, environment: { token: SECRET, configHome: folder } })
    expect(run.code).toBe(EXIT_CODES.usage)
    expect(run.stderr).toContain(`The archive “${join(folder, 'first.zip')}” cannot be read: it is no zip file`)
  })
})
