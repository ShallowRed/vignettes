import type { KeyringFailure } from './helpers/keyring'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { Readable } from 'node:stream'
import { textDigest } from '@vignettes/core/digest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOO_MANY_COMMENT_WRITES as SERVER_COMMENT_WRITES } from '../../layers/studio/server/utils/comments'
import { REQUESTS_PER_TOKEN, ROUTE_NOT_FOR_TOKENS, TOO_MANY_INVALID_TOKENS as SERVER_INVALID_TOKENS, TOO_MANY_TOKEN_REQUESTS as SERVER_TOKEN_REQUESTS, TOKEN_ROUTES } from '../../layers/studio/server/utils/personal-token'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDeckMeta, useProjectStore } from '../../layers/studio/server/utils/sources'
import { MAX_COMMENT_BODY_LENGTH } from '../../layers/studio/shared/comments'
import { TOKEN_LIST_FIELDS } from '../../layers/studio/shared/presentations/list-item'
import { TOKEN_FIELD_REFUSED_PREFIX as SERVER_FIELD_REFUSED_PREFIX, TOKEN_META_FIELDS } from '../../layers/studio/shared/presentations/requests'
import manifest from '../../packages/cli/package.json' with { type: 'json' }
import { CREATE_DECK, CREATE_FOLDER, CURRENT_TOKEN, DECK_DRAFT, DeckMetaAnswerSchema, FREEZE_DECK, LIST_COMMENTS, LIST_DECKS, ListedDeckSchema, MAX_COMMENT_LENGTH, PROJECTS, PUBLISH_DECK, REPLY_COMMENT, REVOKE_TOKEN, ROUTE_REFUSED, ROUTES, SAVE_DRAFT, SET_DECK_META, SET_DECK_META_FIELDS, TOKEN_FIELD_REFUSED_PREFIX, TOO_MANY_COMMENT_WRITES, UNFREEZE_DECK, UPDATE_COMMENT_STATUS, UPLOAD_MEDIA } from '../../packages/cli/src/api.ts'
import { EXIT_CODES } from '../../packages/cli/src/output.ts'
import { TOKEN_REQUEST_LIMIT, TOO_MANY_INVALID_TOKENS, TOO_MANY_TOKEN_REQUESTS } from '../../packages/cli/src/push-plan.ts'
import { createStorage } from '../../packages/cli/src/storage.ts'
import { currentTokenAnswer, runCommand } from './helpers/cli-run'
import { fakeKeyring } from './helpers/keyring'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

// The client of the command line against the two handlers of
// /api/tokens/current, reached through a fetch that builds the fake events of
// the server tests.
stubH3Globals()
setupServerDb()

vi.mock('../../layers/studio/server/utils/media-store', async importOriginal => ({
  ...await importOriginal<typeof import('../../layers/studio/server/utils/media-store')>(),
  storeMedia: vi.fn(),
}))

const prompts = vi.hoisted(() => ({ cancel: Symbol('cancel'), password: vi.fn() }))
vi.mock('@clack/prompts', () => ({ password: prompts.password, isCancel: (value: unknown) => value === prompts.cancel }))

const { default: currentToken } = await import('../../layers/studio/server/api/tokens/current.get')
const { default: revokeToken } = await import('../../layers/studio/server/api/tokens/current.delete')
const { default: createToken } = await import('../../layers/studio/server/api/tokens/index.post')
const { default: listProjects } = await import('../../layers/studio/server/api/projects.get')
const { default: createDeck } = await import('../../layers/studio/server/api/presentations.post')
const { default: loadDeck } = await import('../../layers/studio/server/api/presentations/[slug].get')
const { default: saveDraft } = await import('../../layers/studio/server/api/presentations/[slug].put')
const { default: publishDeck } = await import('../../layers/studio/server/api/presentations/[slug]/publish.post')
const { default: uploadMedia } = await import('../../layers/studio/server/api/media.post')
const { default: deckMarkdown } = await import('../../layers/studio/server/api/presentations/[slug]/markdown.get')
const { default: listDecks } = await import('../../layers/studio/server/api/presentations.get')
const { default: createProject } = await import('../../layers/studio/server/api/admin/projects/index.post')
const { default: freezeDeck } = await import('../../layers/studio/server/api/presentations/[slug]/freeze.post')
const { default: unfreezeDeck } = await import('../../layers/studio/server/api/presentations/[slug]/unfreeze.post')
const { default: patchDeckMeta } = await import('../../layers/studio/server/api/admin/decks/[slug].patch')
const { default: listComments } = await import('../../layers/studio/server/api/presentations/[slug]/comments/index.get')
const { default: createCommentThread } = await import('../../layers/studio/server/api/presentations/[slug]/comments/index.post')
const { default: replyComment } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id]/replies.post')
const { default: patchCommentThread } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id].patch')

const ORIGIN = 'https://studio.example.test'
const HANDLERS: Record<string, (event: unknown) => Promise<unknown>> = {
  'GET /api/tokens/current': currentToken,
  'DELETE /api/tokens/current': revokeToken,
  'POST /api/admin/projects': createProject,
}

interface Call { method: string, url: string, redirect: RequestRedirect | undefined, authorization: string | null, userAgent: string | null }

let calls: Call[]
let home: string
beforeEach(async () => {
  resetRateLimits()
  calls = []
  home = mkdtempSync(join(tmpdir(), 'vignettes-routes-'))
  await seedAccount(1, 'ann', 'editor')
})
afterEach(() => rmSync(home, { recursive: true }))

function record(input: string | URL | Request, init: RequestInit = {}): { url: URL, method: string, headers: Headers } {
  const url = new URL(String(input))
  const headers = new Headers(init.headers)
  const method = init.method ?? 'GET'
  calls.push({ method, url: url.href, redirect: init.redirect, authorization: headers.get('authorization'), userAgent: headers.get('user-agent') })
  return { url, method, headers }
}

/** The studio: each request reaches the handler of its route, as a fake event. */
const studio: typeof fetch = async (input, init) => {
  const { url, method, headers } = record(input, init)
  const handler = HANDLERS[`${method} ${url.pathname}`]
  if (!handler)
    return new Response(null, { status: 404 })
  try {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    return Response.json(await handler(anon({ method, path: url.pathname, headers: Object.fromEntries(headers), body })))
  }
  catch (error) {
    const { statusCode = 500, statusMessage = '' } = error as { statusCode?: number, statusMessage?: string }
    return Response.json({ statusCode, statusMessage }, { status: statusCode })
  }
}

/** A secret the studio creates for the test account, or for another account. */
async function createdSecret(scope: 'read' | 'write' = 'read', account: [number, string] = [1, 'ann']): Promise<string> {
  const created = await createToken(asUser(...account, { method: 'POST', path: '/api/tokens', body: { name: 'CLI', scope, days: 30 } })) as { secret: string }
  return created.secret
}

const environment = (over: Record<string, string> = {}) => ({ configHome: home, ...over })

/** Every output of a run, the JSON document included, without the secret. */
function expectNoSecret(run: { stdout: string, stderr: string }, secret: string) {
  expect(run.stdout).not.toContain(secret)
  expect(run.stderr).not.toContain(secret)
}

describe('the routes of the command line (packages/cli/src/api.ts)', () => {
  it('calls the routes of TOKEN_ROUTES only', () => {
    for (const route of ROUTES)
      expect(TOKEN_ROUTES).toContainEqual(expect.objectContaining({ method: route.method, path: route.path }))
  })

  it('reads the answers of the handlers of the routes of push', async () => {
    const as = (over: Record<string, unknown>) => asUser(1, 'ann', over)
    const raw = '---\ntitle: Talk\n---\n\n# One\n'
    const read = (answer: unknown, route: typeof ROUTES[number]) => {
      const more = Array.isArray(answer) ? answer.map(item => ({ ...item, more: 1 })) : { ...(answer as object), more: 1 }
      expect(route.answer.parse(answer)).toEqual(route.answer.parse(more))
      return route.answer.parse(answer)
    }
    expect(read(await createDeck(as({ method: 'POST', body: { slug: 'talk', raw } })), CREATE_DECK)).toEqual({ slug: 'talk' })
    const draft = read(await loadDeck(as({ params: { slug: 'talk' }, query: { draft: '' } })), DECK_DRAFT)
    expect(draft).toMatchObject({ from: 'draft', publishedRaw: null, publishedVersion: null })
    const png = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0])
    expect(read(await uploadMedia(as({ method: 'POST', query: { deck: 'talk' }, parts: [{ name: 'file', filename: 'a.png', type: 'image/png', data: png }] })), UPLOAD_MEDIA).src).toMatch(/^\/media\/[0-9a-f]{32}\.png$/)
    const loaded = await textDigest((draft as { content: string }).content)
    expect(read(await saveDraft(as({ params: { slug: 'talk' }, body: { raw, stamp: (draft as { stamp: number }).stamp, draftDigest: loaded } })), SAVE_DRAFT)).toMatchObject({ draftDigest: loaded })
    const digest = await textDigest(raw)
    expect(read(await publishDeck(as({ params: { slug: 'talk' }, body: { digest } })), PUBLISH_DECK)).toMatchObject({ ok: true, digest })
    const markdown = as({ params: { slug: 'talk' } })
    expect(await deckMarkdown(markdown)).toBe(raw)
    expect(markdown.responseHeaders['content-type']).toMatch(/^text\/markdown\s*;/)
    await useProjectStore().create({ title: 'Command line', slug: 'cli' })
    expect(read(await listProjects(as({})), PROJECTS)).toEqual([{ slug: 'cli', title: 'Command line', canCreateDeck: true }])
  })

  it('reads the answers of the handlers of freeze and unfreeze', async () => {
    const raw = '---\ntitle: Talk\n---\n\n# One\n'
    const as = (over: Record<string, unknown>) => asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, runtimeConfig: { app: {}, public: {} }, ...over })
    await createDeck(as({ params: {}, body: { slug: 'talk', raw } }))
    await publishDeck(as({ body: {} }))
    await useDeckMeta().update('talk', { alias: 'talk' })
    const cwd = process.cwd()
    const workdir = mkdtempSync(join(tmpdir(), 'vignettes-routes-frozen-'))
    try {
      process.chdir(workdir)
      mkdirSync(join('.frozen', 'talk', 'slides', 'talk--standalone'), { recursive: true })
      mkdirSync(join('.frozen', 'talk', 'source'))
      writeFileSync(join('.frozen', 'talk', 'slides', 'talk--standalone', 'index.html'), '<h1>Talk</h1>')
      writeFileSync(join('.frozen', 'talk', 'source', 'talk.md'), raw)
      const frozen = await freezeDeck(as({ body: { archive: true } }))
      expect(FREEZE_DECK.answer.parse(frozen)).toEqual(frozen)
      expect(FREEZE_DECK.answer.parse({ ...frozen as object, more: 1 })).toEqual({ slug: 'talk', lifecycle: 'archived', frozenBundle: 'talk' })
      const unfrozen = await unfreezeDeck(as({}))
      expect(UNFREEZE_DECK.answer.parse(unfrozen)).toEqual({ slug: 'talk', lifecycle: 'live', frozenBundle: 'talk' })
    }
    finally {
      process.chdir(cwd)
      rmSync(workdir, { recursive: true })
    }
  })

  it('reads the folders and the created folder the handlers give a token', async () => {
    const secret = await createdSecret('write')
    const event = (method: string, path: string, body?: unknown) => anon({ method, path, headers: { authorization: `Bearer ${secret}` }, body, context: {} })
    const created = await createProject(event('POST', '/api/admin/projects', { title: 'Vrac', slug: 'vrac' }))
    expect(CREATE_FOLDER.answer.parse(created)).toEqual({ slug: 'vrac', title: 'Vrac' })
    expect(PROJECTS.answer.parse(await listProjects(event('GET', '/api/projects')))).toEqual([{ slug: 'vrac', title: 'Vrac', canCreateDeck: true }])
    expect(CREATE_FOLDER.answer.parse(await createProject(event('POST', '/api/admin/projects', { title: 'Drafts', parent: 'vrac', slug: 'drafts' })))).toEqual({ slug: 'vrac/drafts', title: 'Drafts' })
    expect(PROJECTS.answer.parse(await listProjects(event('GET', '/api/projects')))).toContainEqual({ slug: 'vrac/drafts', parent: 'vrac', title: 'Drafts', canCreateDeck: true })
  })

  it('copies the request limit, the two 429 messages, the refusal of a route and the prefix of a refused setting', () => {
    expect(TOKEN_REQUEST_LIMIT).toBe(REQUESTS_PER_TOKEN)
    expect(TOO_MANY_TOKEN_REQUESTS).toBe(SERVER_TOKEN_REQUESTS)
    expect(TOO_MANY_INVALID_TOKENS).toBe(SERVER_INVALID_TOKENS)
    expect(TOO_MANY_COMMENT_WRITES).toBe(SERVER_COMMENT_WRITES)
    expect(MAX_COMMENT_LENGTH).toBe(MAX_COMMENT_BODY_LENGTH)
    expect(ROUTE_REFUSED).toBe(ROUTE_NOT_FOR_TOKENS)
    expect(TOKEN_FIELD_REFUSED_PREFIX).toBe(SERVER_FIELD_REFUSED_PREFIX)
  })

  it('reads the catalog the handler gives a token, its theme, family, variant label, replacement and date included, whose fields are the ones the command line reads', async () => {
    await createDeck(asUser(1, 'ann', { method: 'POST', body: { slug: 'listed', raw: '---\ntitle: Listed\n---\n\n# One\n' } }))
    await useDeckMeta().update('listed', { alias: 'listed-alias', family: 'Conf', variantLabel: 'FR', supersededBy: 'listed-2027' })
    const secret = await createdSecret()
    const answer = await listDecks(anon({ method: 'GET', path: '/api/presentations', headers: { authorization: `Bearer ${secret}` }, context: {} }))
    expect(LIST_DECKS.answer.parse(answer)).toEqual(answer)
    expect(LIST_DECKS.answer.parse(answer)).toEqual([expect.objectContaining({ slug: 'listed', alias: 'listed-alias', theme: expect.any(String), family: 'Conf', variantLabel: 'FR', supersededBy: 'listed-2027', updatedAt: expect.any(Number) })])
    expect(Object.keys(ListedDeckSchema.shape).sort()).toEqual([...TOKEN_LIST_FIELDS].sort())
  })

  it('sends the settings a token changes, and reads the answer the handler gives a token, a dry run included', async () => {
    expect([...SET_DECK_META_FIELDS]).toEqual([...TOKEN_META_FIELDS])
    expect(Object.keys(DeckMetaAnswerSchema.shape).sort()).toEqual(['slug', ...TOKEN_META_FIELDS].sort())
    await createProject(asUser(1, 'ann', { method: 'POST', path: '/api/admin/projects', body: { title: 'Vrac', slug: 'vrac' } }))
    await createDeck(asUser(1, 'ann', { method: 'POST', body: { slug: 'filed', raw: '---\ntitle: Filed\n---\n\n# One\n' } }))
    const secret = await createdSecret('write')
    const patch = (body: unknown, query: Record<string, string> = {}) => patchDeckMeta(anon({ method: 'PATCH', path: '/api/admin/decks/filed', params: { slug: 'filed' }, headers: { authorization: `Bearer ${secret}` }, body, query, context: {} }))
    expect(SET_DECK_META.answer.parse(await patch({ project: 'vrac', alias: 'filed-v2', family: 'Conf' }, { 'dry-run': '' }))).toEqual({ slug: 'filed', project: 'vrac', alias: 'filed-v2', family: 'Conf' })
    expect(SET_DECK_META.answer.parse(await patch({ project: 'vrac', alias: 'filed-v2', family: 'Conf', variantLabel: 'FR' }))).toEqual({ slug: 'filed', project: 'vrac', alias: 'filed-v2', family: 'Conf', variantLabel: 'FR' })
    expect(SET_DECK_META.answer.parse(await patch({ alias: null, family: null }))).toEqual({ slug: 'filed', project: 'vrac', variantLabel: 'FR' })
  })

  it('reads the answers of the two handlers of /api/tokens/current', async () => {
    const secret = await createdSecret()
    const event = (method: string) => anon({ method, path: '/api/tokens/current', headers: { authorization: `Bearer ${secret}` } })
    const answer = await currentToken(event('GET'))
    expect(CURRENT_TOKEN.answer.parse(answer)).toEqual(answer)
    expect(CURRENT_TOKEN.answer.parse({ ...answer, more: 1 })).toEqual(answer)
    expect(REVOKE_TOKEN.answer.parse(await revokeToken(event('DELETE')))).toEqual({ action: 'revoked' })
  })

  it('reads the answers of the comment handlers that accept a personal token', async () => {
    await createDeck(asUser(1, 'ann', { method: 'POST', body: { slug: 'review', raw: '---\ntitle: Review\n---\n\n# One\n' } }))
    await publishDeck(asUser(1, 'ann', { method: 'POST', params: { slug: 'review' }, body: {} }))
    const created = await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/review/comments',
      params: { slug: 'review' },
      body: { slideIndexH: 0, slideIndexV: 0, slideSlug: 'one', slideTitle: 'One', xRatio: 0.4, yRatio: 0.5, body: 'Tighten title' },
    })) as { id: number }
    const secret = await createdSecret('write')
    const tokenEvent = (method: string, path: string, params: Record<string, string>, over: Record<string, unknown> = {}) =>
      anon({ method, path, params, headers: { authorization: `Bearer ${secret}` }, context: {}, ...over })

    const listed = await listComments(tokenEvent('GET', '/api/presentations/review/comments', { slug: 'review' }, { query: { status: 'open' } }))
    expect(LIST_COMMENTS.answer.parse(listed)).toEqual(listed)
    expect(LIST_COMMENTS.answer.parse({ ...listed as object, more: 1 })).toEqual(listed)

    const replied = await replyComment(tokenEvent('POST', `/api/presentations/review/comments/${created.id}/replies`, { slug: 'review', id: String(created.id) }, { body: { body: 'Done' } }))
    expect(REPLY_COMMENT.answer.parse(replied)).toEqual(replied)

    const updated = await patchCommentThread(tokenEvent('PATCH', `/api/presentations/review/comments/${created.id}`, { slug: 'review', id: String(created.id) }, { body: { status: 'resolved' } }))
    expect(UPDATE_COMMENT_STATUS.answer.parse(updated)).toEqual(updated)
  })
})

describe('login, whoami and logout against the studio (packages/cli/src/commands)', () => {
  it.each([undefined, 'locked'] as (KeyringFailure | undefined)[])('signs in, shows the token and signs out, with the keyring %s, and never writes the secret', async (failure) => {
    const secret = await createdSecret()
    const keyring = fakeKeyring(failure)
    const common = { fetch: studio, keyring: keyring.load, environment: environment() }
    const runs = []

    const signedIn = await runCommand('login', { ...common, options: { 'instance': `${ORIGIN}/catalog`, 'token-stdin': true }, stdin: Readable.from([`${secret}\n`]) })
    runs.push(signedIn)
    expect(signedIn).toMatchObject({ code: EXIT_CODES.success })
    expect(signedIn.stdout).toContain('Signed in to https://studio.example.test as “studio.example.test”.')
    expect(signedIn.stdout).toMatch(/Account {3}ann\nRole {6}editor\nScope {5}read\nToken {5}vgt_\S{8} \(CLI\)\nExpires {3}\d{4}-/)
    expect(signedIn.stderr).toEqual(failure ? expect.stringContaining('credentials.json, which your account alone can read') : '')
    expect(readdirSync(join(home, 'vignettes')).sort()).toEqual(failure ? ['config.json', 'credentials.json'] : ['config.json'])
    expect(readFileSync(join(home, 'vignettes', 'config.json'), 'utf8')).not.toContain(secret)

    const shown = await runCommand('whoami', { ...common, options: { json: true } })
    runs.push(shown)
    expect(JSON.parse(shown.stdout)).toEqual({
      ok: true,
      cli: manifest.version,
      command: 'whoami',
      instance: ORIGIN,
      space: null,
      results: [{ instance: ORIGIN, login: 'ann', role: 'editor', token: { name: 'CLI', prefix: secret.slice(0, 12), scope: 'read', expiresAt: expect.any(String) } }],
    })

    const again = await runCommand('login', { ...common, options: { 'token-stdin': true }, stdin: Readable.from([secret]) })
    runs.push(again)
    expect(again).toMatchObject({ code: EXIT_CODES.usage, stderr: expect.stringContaining('run vignettes logout --instance https://studio.example.test first') })

    const signedOut = await runCommand('logout', common)
    runs.push(signedOut)
    expect(signedOut).toMatchObject({ code: EXIT_CODES.success, stdout: 'Signed out of https://studio.example.test: the token is revoked, and erased from this machine.\n' })
    expect(readdirSync(join(home, 'vignettes'))).toEqual(['config.json'])
    expect(keyring.passwords.size).toBe(0)
    await expect(currentToken(anon({ method: 'GET', path: '/api/tokens/current', headers: { authorization: `Bearer ${secret}` } }))).rejects.toMatchObject({ statusCode: 401 })

    const after = await runCommand('whoami', { ...common, options: { instance: ORIGIN } })
    runs.push(after)
    expect(after).toMatchObject({ code: EXIT_CODES.usage, stderr: expect.stringContaining('No token of “https://studio.example.test”') })

    for (const run of runs)
      expectNoSecret(run, secret)
    expect(new Set(calls.map(call => `${call.method} ${call.url}`))).toEqual(new Set(['GET https://studio.example.test/api/tokens/current', 'DELETE https://studio.example.test/api/tokens/current']))
    for (const call of calls)
      expect(call).toMatchObject({ redirect: 'manual', authorization: `Bearer ${secret}`, userAgent: `vignettes-cli/${manifest.version}` })
  })

  it('asks for the token on the standard error in a terminal, and stops with code 130 when the question is cancelled', async () => {
    const secret = await createdSecret()
    const common = { fetch: studio, keyring: fakeKeyring().load, environment: environment(), interactive: true, options: { instance: ORIGIN } }
    prompts.password.mockResolvedValueOnce(prompts.cancel)
    const cancelled = await runCommand('login', common)
    expect(cancelled).toMatchObject({ code: EXIT_CODES.interrupted, stdout: '', stderr: 'vignettes: Stopped by Ctrl+C.\n' })
    expect(readdirSync(home)).toEqual([])
    expect(calls).toEqual([])

    prompts.password.mockResolvedValueOnce(`${secret}\n`)
    const signedIn = await runCommand('login', common)
    expect(signedIn).toMatchObject({ code: EXIT_CODES.success, stdout: expect.stringContaining('Signed in to https://studio.example.test') })
    expectNoSecret(signedIn, secret)
    expect(prompts.password).toHaveBeenLastCalledWith({ message: 'Token of https://studio.example.test', output: process.stderr })
  })

  it('signs out with code 0 when the instance refuses a token revoked already', async () => {
    const secret = await createdSecret()
    const common = { fetch: studio, keyring: fakeKeyring().load, environment: environment() }
    await runCommand('login', { ...common, options: { 'instance': ORIGIN, 'token-stdin': true }, stdin: Readable.from([secret]) })
    await revokeToken(anon({ method: 'DELETE', path: '/api/tokens/current', headers: { authorization: `Bearer ${secret}` } }))
    const signedOut = await runCommand('logout', common)
    expect(signedOut).toMatchObject({ code: EXIT_CODES.success, stdout: expect.stringContaining('the instance had revoked the token or the token had expired') })
    expect(await runCommand('logout', { ...common, options: { instance: ORIGIN } })).toMatchObject({ code: EXIT_CODES.usage })
  })
})

// A secret made up for the tests, which each answer below repeats.
const WITNESS = 'vgt_witness-secret-of-the-route-tests'

/** An instance that answers every request with `answer`. */
function answering(answer: () => Response): typeof fetch {
  return async (input, init) => {
    record(input, init)
    return answer()
  }
}

const echo = { statusMessage: `Personal token ${WITNESS} refused` }

const REDIRECT = () => new Response(null, { status: 302, headers: { location: `https://elsewhere.example.test/login?token=${WITNESS}` } })

const STATUSES: [string, () => Response, number][] = [
  ['302', REDIRECT, EXIT_CODES.instance],
  ['301 to a path', () => new Response(null, { status: 301, headers: { location: '/api/tokens/current/' } }), EXIT_CODES.instance],
  ['401', () => Response.json(echo, { status: 401 }), EXIT_CODES.authentication],
  ['403', () => Response.json(echo, { status: 403 }), EXIT_CODES.permission],
  ['404', () => Response.json(echo, { status: 404 }), EXIT_CODES.instance],
  ...[400, 411, 413, 415, 429, 500, 502, 503].map(status => [String(status), () => Response.json(echo, { status }), EXIT_CODES.instance] as [string, () => Response, number]),
  ['an answer outside its schema', () => Response.json({ ...echo, login: 1 }), EXIT_CODES.instance],
  ['a valid answer that repeats the token', () => Response.json({ login: 'ann', role: 'editor', name: WITNESS, prefix: WITNESS, scope: 'read', expiresAt: '2027-01-01T00:00:00.000Z' }), EXIT_CODES.instance],
  ['an answer that is not JSON', () => new Response(`<html>${WITNESS}</html>`), EXIT_CODES.instance],
]

describe('the answers of an instance (packages/cli/src/remote.ts)', () => {
  it.each(STATUSES)('gives %s its exit code, and writes no secret', async (_, answer, code) => {
    const fetch = answering(answer)
    for (const json of [false, true]) {
      const shown = await runCommand('whoami', { fetch, keyring: fakeKeyring().load, options: { instance: ORIGIN, json }, environment: environment({ token: WITNESS }) })
      expect(shown.code).toBe(code)
      expectNoSecret(shown, WITNESS)
      if (json)
        expect(JSON.parse(shown.stdout)).toMatchObject({ ok: false, command: 'whoami', instance: ORIGIN, error: { code: expect.any(String) } })

      const signedIn = await runCommand('login', { fetch, keyring: fakeKeyring().load, options: { 'instance': ORIGIN, 'token-stdin': true, json }, stdin: Readable.from([WITNESS]), environment: environment() })
      expect(signedIn.code).toBe(code)
      expectNoSecret(signedIn, WITNESS)
    }
    expect(readdirSync(home)).toEqual([])
    expect(calls).toHaveLength(4)
    expect(calls.every(call => call.url === `${ORIGIN}/api/tokens/current` && call.redirect === 'manual')).toBe(true)
  })

  it('names the address of a redirection without the secret', async () => {
    const shown = await runCommand('whoami', { fetch: answering(REDIRECT), options: { instance: ORIGIN }, environment: environment({ token: WITNESS }) })
    expect(shown.stderr).toBe('vignettes: The instance “https://studio.example.test” redirects to “https://elsewhere.example.test/login?token=<token>”: the command line sends the token to the origin it was given only, so give the origin of the instance itself.\n')
  })

  it('gives a network error code 6', async () => {
    const unreachable: typeof fetch = async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error(`connect ECONNREFUSED ${WITNESS}`), { code: 'ECONNREFUSED' }) })
    }
    const shown = await runCommand('whoami', { fetch: unreachable, options: { instance: ORIGIN }, environment: environment({ token: WITNESS }) })
    expect(shown).toMatchObject({ code: EXIT_CODES.instance, stderr: 'vignettes: The instance “https://studio.example.test” cannot be reached (ECONNREFUSED).\n' })
  })

  it('keeps the secret when logout fails on the instance, and says so', async () => {
    const keyring = fakeKeyring()
    const secret = 'vgt_made-up-secret-kept-after-a-failure'
    await runCommand('login', { fetch: answering(() => Response.json({ login: 'ann', role: 'editor', name: 'CLI', prefix: secret.slice(0, 12), scope: 'read', expiresAt: '2027-01-01T00:00:00.000Z' })), keyring: keyring.load, options: { 'instance': ORIGIN, 'token-stdin': true }, stdin: Readable.from([secret]), environment: environment() })
    const failed = await runCommand('logout', { fetch: answering(() => new Response(secret, { status: 503 })), keyring: keyring.load, environment: environment() })
    expect(failed).toMatchObject({ code: EXIT_CODES.instance, stderr: expect.stringContaining('The token stays on this machine: run vignettes logout again, or vignettes logout --instance https://studio.example.test --local') })
    expectNoSecret(failed, secret)
    expect(keyring.passwords.get(`vignettes/${ORIGIN}`)).toBe(secret)
  })
})

describe('the texts pull reads (packages/cli/src/commands/pull.ts)', () => {
  const markdown = (text: string, type = 'text/markdown; charset=utf-8'): typeof fetch => async (input, init) => {
    const { url } = record(input, init)
    return url.pathname === '/api/tokens/current' ? Response.json(currentTokenAnswer({ scope: 'read' })) : new Response(text, { headers: { 'content-type': type } })
  }

  it('writes nothing of a text that holds the secret, or of an answer that is not markdown', async () => {
    for (const fetch of [markdown(`# ${WITNESS}`), markdown('# Talk', 'text/html')]) {
      const run = await runCommand('pull', { operands: ['talk'], fetch, options: { instance: ORIGIN, out: home, json: true }, environment: environment({ token: WITNESS }) })
      expect(run.code).toBe(EXIT_CODES.instance)
      expect(JSON.parse(run.stdout).results[0]).toMatchObject({ action: 'stopped', error: { code: 'instance-answer' } })
      expectNoSecret(run, WITNESS)
    }
    expect(readdirSync(home)).toEqual([])
  })
})

describe('list against an instance (packages/cli/src/commands/list.ts)', () => {
  /** An instance that answers the catalog with `body`. */
  const answering = (body: unknown, status = 200) => {
    const calls: string[] = []
    const fetch: typeof globalThis.fetch = async (input, init = {}) => {
      const { pathname } = new URL(String(input))
      calls.push(`${init.method ?? 'GET'} ${pathname}`)
      return pathname === '/api/tokens/current'
        ? Response.json(currentTokenAnswer({ scope: 'read' }))
        : Response.json(body, { status })
    }
    return { fetch, calls }
  }
  const run = (fetch: typeof globalThis.fetch, json = true) => runCommand('list', { fetch, options: { instance: ORIGIN, ...(json && { json: true }) }, environment: environment({ token: 'vgt_list-secret' }) })

  it('lists the decks in the order of the catalog with their theme, family, variant, replacement and date, null for a field the instance leaves out, and the changes for a deck the account edits alone', async () => {
    const { fetch, calls } = answering([
      { slug: 'mine', title: 'Mine', status: 'private', project: 'cli', alias: 'mine-v2', canEdit: true, unpublishedChanges: true, published: true, theme: 'dsfr', family: 'Conf', variantLabel: 'FR', supersededBy: 'mine-2027', updatedAt: Date.UTC(2026, 11, 11, 9, 30) },
      // A deck as an instance of an earlier version gives it: no alias, theme, family, variant label, replacement nor date.
      { slug: 'theirs', title: 'Theirs', status: 'public', lifecycle: 'archived' },
    ])
    const listed = await run(fetch)
    expect(JSON.parse(listed.stdout).results).toEqual([
      { slug: 'mine', title: 'Mine', folder: 'cli', alias: 'mine-v2', status: 'private', lifecycle: null, published: true, editable: true, unpublishedChanges: true, theme: 'dsfr', family: 'Conf', variant: 'FR', replacedBy: 'mine-2027', updatedAt: '2026-12-11T09:30:00.000Z' },
      { slug: 'theirs', title: 'Theirs', folder: null, alias: null, status: 'public', lifecycle: 'archived', published: null, editable: false, unpublishedChanges: null, theme: null, family: null, variant: null, replacedBy: null, updatedAt: null },
    ])
    expect(calls).toEqual(['GET /api/tokens/current', 'GET /api/presentations'])
    expect((await run(fetch, false)).stdout).toBe('mine  private  cli  2026-12-11  Mine\ntheirs  public  -  -  Theirs\n')
  })

  it('writes a title of several lines on the line of its deck', async () => {
    const { fetch } = answering([{ slug: 'mine', title: 'Mine\ntheirs  public  -  -  Theirs', status: 'private' }])
    expect((await run(fetch, false)).stdout).toBe('mine  private  -  -  Mine theirs public - - Theirs\n')
  })

  it('says that the account sees no deck, with the code 0', async () => {
    const empty = await run(answering([]).fetch, false)
    expect(empty).toMatchObject({ code: EXIT_CODES.success, stdout: expect.stringContaining('sees no deck') })
  })

  it('names an instance that does not open its catalog to a token, and stops on an answer it does not read', async () => {
    const refused = await run(answering({ statusCode: 403, statusMessage: ROUTE_REFUSED }, 403).fetch)
    expect(refused.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(refused.stdout)).toMatchObject({ ok: false, error: { code: 'route-refused' } })
    expect(JSON.parse((await run(answering({ statusCode: 403, statusMessage: 'Forbidden' }, 403).fetch)).stdout)).toMatchObject({ error: { code: 'token-forbidden' } })
    const unread = await run(answering([{ slug: 'x' }]).fetch)
    expect(unread.code).toBe(EXIT_CODES.instance)
    expect(JSON.parse(unread.stdout)).toMatchObject({ error: { code: 'instance-answer' } })
  })
})

describe('folders, create-folder and default-folder against an instance (packages/cli/src/commands)', () => {
  const SECRET = 'vgt_folders-secret-of-the-route-tests'
  /** An instance that answers each route by its `METHOD path`, and 404 elsewhere. */
  const routes = (answers: Record<string, () => Response>) => {
    const calls: string[] = []
    const fetch: typeof globalThis.fetch = async (input, init = {}) => {
      const key = `${init.method ?? 'GET'} ${new URL(String(input)).pathname}`
      calls.push(key)
      return answers[key]?.() ?? Response.json({ statusCode: 404 }, { status: 404 })
    }
    return { fetch, calls }
  }
  const run = (name: 'folders' | 'create-folder' | 'default-folder', fetch: typeof globalThis.fetch, input: { operands?: string[], options?: Record<string, string | boolean>, token?: string } = {}) =>
    runCommand(name, { fetch, operands: input.operands ?? [], options: { instance: ORIGIN, json: true, ...input.options }, environment: environment({ token: input.token ?? SECRET }) })
  const foldersFile = () => join(home, 'vignettes', 'folders.json')

  it('lists the folders in the order of the answer, with the grant, the right to create a deck and the default folder', async () => {
    await createStorage({ configHome: home }).setDefaultFolder(ORIGIN, 'cli')
    const token = { 'GET /api/tokens/current': () => Response.json(currentTokenAnswer({ scope: 'read' })) }
    const { fetch, calls } = routes({ ...token, 'GET /api/projects': () => Response.json([
      { slug: 'cli', title: 'Command line', myGrant: 'editor', canCreateDeck: true },
      { slug: 'cli/drafts', parent: 'cli', title: 'Drafts', myGrant: 'editor', canCreateDeck: true },
      { slug: 'notes', title: 'Notes\n  of the team', myGrant: 'viewer', canCreateDeck: false },
      { slug: 'old' },
    ]) })
    const listed = await run('folders', fetch)
    expect(listed.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(listed.stdout).results).toEqual([
      { slug: 'cli', parent: null, title: 'Command line', grant: 'editor', canCreateDeck: true, default: true },
      { slug: 'cli/drafts', parent: 'cli', title: 'Drafts', grant: 'editor', canCreateDeck: true, default: false },
      { slug: 'notes', parent: null, title: 'Notes\n  of the team', grant: 'viewer', canCreateDeck: false, default: false },
      { slug: 'old', parent: null, title: 'old', grant: null, canCreateDeck: null, default: false },
    ])
    expect((await run('folders', fetch, { options: { json: false } })).stdout).toBe('cli  create  Command line  (default)\ncli/drafts  create  Drafts\nnotes  read  Notes of the team\nold  -  old\n')
    expect(calls).toEqual(['GET /api/tokens/current', 'GET /api/projects', 'GET /api/tokens/current', 'GET /api/projects'])
    const empty = await run('folders', routes({ ...token, 'GET /api/projects': () => Response.json([]) }).fetch, { options: { json: false } })
    expect(empty).toMatchObject({ code: EXIT_CODES.success, stdout: expect.stringContaining('sees no folder') })
  })

  it('creates a folder with a write token on the studio, then stops with folder-taken on the same slug', async () => {
    const secret = await createdSecret('write')
    const created = await run('create-folder', studio, { operands: ['vrac'], options: { title: '  Vrac  ' }, token: secret })
    expect(created.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(created.stdout).results).toEqual([{ slug: 'vrac', title: 'Vrac' }])
    expect(calls.map(call => `${call.method} ${new URL(call.url).pathname}`)).toEqual(['GET /api/tokens/current', 'POST /api/admin/projects'])
    expect(JSON.parse((await run('create-folder', studio, { operands: ['notes'], token: secret })).stdout).results).toEqual([{ slug: 'notes', title: 'notes' }])
    const taken = await run('create-folder', studio, { operands: ['vrac'], token: secret })
    expect(taken.code).toBe(EXIT_CODES.conflict)
    expect(JSON.parse(taken.stdout)).toMatchObject({ ok: false, error: { code: 'folder-taken' } })
    expectNoSecret(taken, secret)
  })

  it('creates a subfolder by its path, sending its parent and its last segment, and names the refusal of its parent', async () => {
    const secret = await createdSecret('write')
    const bodies: unknown[] = []
    const recording: typeof fetch = async (input, init) => {
      if (init?.method === 'POST')
        bodies.push(JSON.parse(String(init.body)))
      return studio(input, init)
    }
    await run('create-folder', recording, { operands: ['vrac'], token: secret })
    const created = await run('create-folder', recording, { operands: ['vrac/drafts'], token: secret })
    expect(created.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(created.stdout).results).toEqual([{ slug: 'vrac/drafts', title: 'drafts' }])
    expect(bodies).toEqual([{ title: 'vrac', slug: 'vrac' }, { title: 'drafts', parent: 'vrac', slug: 'drafts' }])
    const orphan = await run('create-folder', recording, { operands: ['absent/drafts'], token: secret })
    expect(orphan.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(orphan.stdout)).toMatchObject({ error: { code: 'folder-parent-refused' } })
  })

  it('names the refusal of a subfolder by an instance without subfolders, and leaves the 400 of a top-level folder to instance-error', async () => {
    // The body schema of an instance before subfolders is strict and refuses `parent`.
    const earlier = routes({
      'GET /api/tokens/current': () => Response.json(currentTokenAnswer()),
      'POST /api/admin/projects': () => Response.json({ statusCode: 400, statusMessage: 'Body must be { title, color?, icon? , slug? }' }, { status: 400 }),
    }).fetch
    const sub = await run('create-folder', earlier, { operands: ['vrac/drafts'] })
    expect(sub.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(sub.stdout)).toMatchObject({ error: { code: 'folder-parent-refused', message: expect.stringContaining('update the instance') } })
    const top = await run('create-folder', earlier, { operands: ['vrac'] })
    expect(JSON.parse(top.stdout)).toMatchObject({ error: { code: 'instance-error' } })
  })

  it('names the limit of folders of the space, for a folder and a subfolder', async () => {
    const full = routes({
      'GET /api/tokens/current': () => Response.json(currentTokenAnswer()),
      'POST /api/admin/projects': () => Response.json({ statusCode: 400, statusMessage: 'The space reaches its limit of 2 folders', data: { reason: 'folder-limit', limit: 2 } }, { status: 400 }),
    }).fetch
    for (const path of ['vrac', 'vrac/drafts']) {
      const refused = await run('create-folder', full, { operands: [path] })
      expect(refused.code).toBe(EXIT_CODES.permission)
      expect(JSON.parse(refused.stdout)).toMatchObject({ error: { code: 'folder-limit' } })
    }
  })

  it('refuses an invalid slug before any request, and a read token after the read of the token alone', async () => {
    const silent = routes({})
    for (const command of ['create-folder', 'default-folder'] as const) {
      for (const path of ['two words', 'a/', '/a', 'a//b', 'a/-b']) {
        const invalid = await run(command, silent.fetch, { operands: [path] })
        expect(invalid.code).toBe(EXIT_CODES.usage)
        expect(JSON.parse(invalid.stdout)).toMatchObject({ error: { code: 'invalid-folder-slug', message: expect.stringContaining('folder/subfolder') } })
      }
    }
    expect(silent.calls).toEqual([])
    const { fetch, calls: sent } = routes({ 'GET /api/tokens/current': () => Response.json(currentTokenAnswer({ scope: 'read' })) })
    const read = await run('create-folder', fetch, { operands: ['vrac'] })
    expect(read.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(read.stdout)).toMatchObject({ error: { code: 'folder-read-scope' } })
    expect(sent).toEqual(['GET /api/tokens/current'])
  })

  it('gives the refusal of an account without a global role, of an earlier instance and an answer outside its schema their codes', async () => {
    await seedAccount(2, 'vic', 'viewer')
    const viewer = await run('create-folder', studio, { operands: ['vrac'], token: await createdSecret('write', [2, 'vic']) })
    expect(viewer.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(viewer.stdout)).toMatchObject({ error: { code: 'token-forbidden' } })
    const answering = (answer: () => Response) => routes({ 'GET /api/tokens/current': () => Response.json(currentTokenAnswer()), 'POST /api/admin/projects': answer }).fetch
    const earlier = await run('create-folder', answering(() => Response.json({ statusCode: 403, statusMessage: ROUTE_REFUSED }, { status: 403 })), { operands: ['vrac'] })
    expect(earlier.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(earlier.stdout)).toMatchObject({ error: { code: 'route-refused' } })
    const unread = await run('create-folder', answering(() => Response.json({ slug: 1 }, { status: 201 })), { operands: ['vrac'] })
    expect(unread.code).toBe(EXIT_CODES.instance)
    expect(JSON.parse(unread.stdout)).toMatchObject({ error: { code: 'instance-answer' } })
  })

  it('sets as default a folder the instance lists where the account may create a deck, for its origin alone', async () => {
    await createStorage({ configHome: home }).setDefaultFolder('https://other.example.test', 'notes')
    const { fetch, calls: sent } = routes({
      'GET /api/tokens/current': () => Response.json(currentTokenAnswer({ scope: 'read', role: 'viewer' })),
      'GET /api/projects': () => Response.json([{ slug: 'cli', myGrant: 'editor' }, { slug: 'cli/drafts', parent: 'cli', canCreateDeck: true }, { slug: 'notes', myGrant: 'viewer' }, { slug: 'shut', myGrant: 'editor', canCreateDeck: false }]),
    })
    const sub = await run('default-folder', fetch, { operands: ['cli/drafts'] })
    expect(JSON.parse(sub.stdout).results).toEqual([{ folder: 'cli/drafts' }])
    sent.length = 0
    const set = await run('default-folder', fetch, { operands: ['cli'] })
    expect(set.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(set.stdout).results).toEqual([{ folder: 'cli' }])
    expect(sent).toEqual(['GET /api/tokens/current', 'GET /api/projects'])
    expect(JSON.parse(readFileSync(foldersFile(), 'utf8'))).toEqual({ 'https://other.example.test': 'notes', [ORIGIN]: 'cli' })
    for (const slug of ['notes', 'shut', 'absent']) {
      const refused = await run('default-folder', fetch, { operands: [slug] })
      expect(refused.code).toBe(EXIT_CODES.permission)
      expect(JSON.parse(refused.stdout)).toMatchObject({ error: { code: 'folder-refused' } })
    }
    expect(JSON.parse(readFileSync(foldersFile(), 'utf8'))[ORIGIN]).toBe('cli')
    const both = await run('default-folder', fetch, { operands: ['cli'], options: { clear: true } })
    expect(both.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(both.stdout)).toMatchObject({ error: { code: 'unexpected-operand' } })
  })

  it('shows and removes the default folder after the read of the token alone', async () => {
    await createStorage({ configHome: home }).setDefaultFolder(ORIGIN, 'vrac')
    const { fetch, calls: sent } = routes({ 'GET /api/tokens/current': () => Response.json(currentTokenAnswer({ scope: 'read' })) })
    const shown = await run('default-folder', fetch)
    expect(shown.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(shown.stdout)).toMatchObject({ instance: ORIGIN, results: [{ folder: 'vrac' }] })
    const cleared = await run('default-folder', fetch, { options: { clear: true } })
    expect(JSON.parse(cleared.stdout).results).toEqual([{ folder: null }])
    expect((await run('default-folder', fetch, { options: { json: false } })).stdout).toContain('This machine has no default folder for https://studio.example.test')
    expect(JSON.parse(readFileSync(foldersFile(), 'utf8'))).toEqual({})
    expect(sent).toEqual(Array.from({ length: 3 }, () => 'GET /api/tokens/current'))
  })

  it('keeps folders.json through login and logout', async () => {
    const secret = await createdSecret()
    const common = { fetch: studio, keyring: fakeKeyring().load, environment: environment() }
    await runCommand('login', { ...common, options: { 'instance': ORIGIN, 'token-stdin': true }, stdin: Readable.from([secret]) })
    await createStorage({ configHome: home }).setDefaultFolder(ORIGIN, 'vrac')
    const before = readFileSync(foldersFile(), 'utf8')
    expect(await runCommand('logout', common)).toMatchObject({ code: EXIT_CODES.success })
    await runCommand('login', { ...common, options: { 'instance': ORIGIN, 'token-stdin': true }, stdin: Readable.from([await createdSecret()]) })
    expect(readFileSync(foldersFile(), 'utf8')).toBe(before)
  })
})
