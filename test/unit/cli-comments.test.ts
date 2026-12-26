import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertCommentWriteRateLimit, COMMENT_WRITE_WINDOW_MS, COMMENT_WRITES_PER_WINDOW } from '../../layers/studio/server/utils/comments'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDeckMeta, usePermissionStore } from '../../layers/studio/server/utils/sources'
import manifest from '../../packages/cli/package.json' with { type: 'json' }
import { ROUTE_REFUSED } from '../../packages/cli/src/api.ts'
import { EXIT_CODES } from '../../packages/cli/src/output.ts'
import { TOO_MANY_TOKEN_REQUESTS } from '../../packages/cli/src/push-plan.ts'
import { runCommand } from './helpers/cli-run'
import { fakeKeyring } from './helpers/keyring'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

stubH3Globals()
setupServerDb()

const { default: currentToken } = await import('../../layers/studio/server/api/tokens/current.get')
const { default: createToken } = await import('../../layers/studio/server/api/tokens/index.post')
const { default: createDeck } = await import('../../layers/studio/server/api/presentations.post')
const { default: saveDraft } = await import('../../layers/studio/server/api/presentations/[slug].put')
const { default: publishDeck } = await import('../../layers/studio/server/api/presentations/[slug]/publish.post')
const { default: listComments } = await import('../../layers/studio/server/api/presentations/[slug]/comments/index.get')
const { default: createCommentThread } = await import('../../layers/studio/server/api/presentations/[slug]/comments/index.post')
const { default: replyComment } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id]/replies.post')
const { default: deleteCommentMessage } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id]/replies/[messageId].delete')
const { default: patchCommentThread } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id].patch')

const ORIGIN = 'https://studio.example.test'

let home: string
let calls: string[]

beforeEach(async () => {
  resetRateLimits()
  calls = []
  home = mkdtempSync(join(tmpdir(), 'vignettes-cli-comments-'))
  await seedAccount(1, 'ann', 'editor')
  await seedAccount(2, 'vic', 'viewer')
})

afterEach(() => rmSync(home, { recursive: true }))

async function mintSecret(scope: 'read' | 'write', account: [number, string] = [1, 'ann']): Promise<string> {
  const created = await createToken(asUser(...account, { method: 'POST', path: '/api/tokens', body: { name: 'CLI', scope, days: 30 } })) as { secret: string }
  return created.secret
}

const studio: typeof fetch = async (input, init = {}) => {
  const url = new URL(String(input))
  const method = init.method ?? 'GET'
  const headers = Object.fromEntries(new Headers(init.headers))
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
  const query = Object.fromEntries(url.searchParams)
  calls.push(`${method} ${url.pathname}${url.search}`)

  const run = async (handler: (event: unknown) => Promise<unknown>, params: Record<string, string> = {}) => {
    try {
      const result = await handler(anon({ method, path: url.pathname, params, query, headers, body, context: {} }))
      return Response.json(result, { status: method === 'POST' ? 201 : 200 })
    }
    catch (error) {
      const { statusCode = 500, statusMessage = '', data } = error as { statusCode?: number, statusMessage?: string, data?: unknown }
      return Response.json({ statusCode, statusMessage, ...(data !== undefined ? { data } : {}) }, { status: statusCode })
    }
  }

  if (method === 'GET' && url.pathname === '/api/tokens/current')
    return run(currentToken)

  const listMatch = /^\/api\/presentations\/([^/]+)\/comments$/.exec(url.pathname)
  if (method === 'GET' && listMatch)
    return run(listComments, { slug: decodeURIComponent(listMatch[1]!) })

  const replyMatch = /^\/api\/presentations\/([^/]+)\/comments\/([^/]+)\/replies$/.exec(url.pathname)
  if (method === 'POST' && replyMatch)
    return run(replyComment, { slug: decodeURIComponent(replyMatch[1]!), id: decodeURIComponent(replyMatch[2]!) })

  const patchMatch = /^\/api\/presentations\/([^/]+)\/comments\/([^/]+)$/.exec(url.pathname)
  if (method === 'PATCH' && patchMatch)
    return run(patchCommentThread, { slug: decodeURIComponent(patchMatch[1]!), id: decodeURIComponent(patchMatch[2]!) })

  return Response.json({ statusCode: 404, statusMessage: `Page not found: ${url.pathname}` }, { status: 404 })
}

async function seedPublishedDeck(slug = 'talk') {
  const raw = '---\ntitle: Talk\n---\n\n# Intro\n\n## Details\n'
  await createDeck(asUser(1, 'ann', { method: 'POST', body: { slug, raw } }))
  await publishDeck(asUser(1, 'ann', { method: 'POST', params: { slug }, body: {} }))
}

describe('comments, comments reply and comments resolve (packages/cli/src/commands/comments.ts)', () => {
  it('lists comments grouped by slide and frame, flags older versions, and respects --status and --json', async () => {
    await seedPublishedDeck('talk')
    const t1 = await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/talk/comments',
      params: { slug: 'talk' },
      body: { slideIndexH: 1, slideIndexV: 0, slideSlug: 'details', slideTitle: 'Details', frameIndex: 0, frameKind: 'image', frameSrc: '/images/placeholder.svg', frameLabel: 'Hero capture', xRatio: 0.35, yRatio: 0.6, body: 'Align button' },
    })) as { id: number }
    const t2 = await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/talk/comments',
      params: { slug: 'talk' },
      body: { slideIndexH: 1, slideIndexV: 1, slideSlug: 'details-iframe', slideTitle: 'Interactive', frameIndex: 0, frameKind: 'iframe', frameSrc: 'story:btn--default', frameLabel: 'Button story', xRatio: null, yRatio: null, body: 'Check keyboard focus' },
    })) as { id: number }

    // Republish a v2 so comments from v1 report a version delta.
    await saveDraft(asUser(1, 'ann', { method: 'PUT', params: { slug: 'talk' }, body: { raw: '---\ntitle: Talk v2\n---\n\n# Intro\n\n## Details\n' } }))
    await publishDeck(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: {} }))

    const readSecret = await mintSecret('read')
    const listed = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN },
      environment: { configHome: home, token: readSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })

    expect(listed.code).toBe(EXIT_CODES.success)
    expect(listed.stdout).toContain('Slide 2 in v1: Details [details]')
    expect(listed.stdout).toContain('Frame: Hero capture (/images/placeholder.svg)')
    expect(listed.stdout).toContain(`#${t1.id} [open] v1 (current v2) (35%, 60%)`)
    expect(listed.stdout).toContain('Align button')
    expect(listed.stdout).toContain('Slide 2.2 in v1: Interactive [details-iframe]')
    expect(listed.stdout).toContain('Frame: Button story (story:btn--default) [iframe]')
    expect(listed.stdout).toContain(`#${t2.id} [open] v1 (current v2)`)
    expect(listed.stdout).not.toContain(readSecret)

    const asJson = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN, status: 'all', json: true },
      environment: { configHome: home, token: readSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(asJson.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(asJson.stdout)).toMatchObject({
      ok: true,
      cli: manifest.version,
      command: 'comments',
      instance: ORIGIN,
      results: [{
        slug: 'talk',
        currentVersionNumber: 2,
        threads: [
          expect.objectContaining({ id: t1.id, status: 'open', versionNumber: 1 }),
          expect.objectContaining({ id: t2.id, status: 'open', versionNumber: 1 }),
        ],
      }],
    })
    expect(calls).toContain('GET /api/presentations/talk/comments?status=all')

    const emptyResolved = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN, status: 'resolved' },
      environment: { configHome: home, token: readSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(emptyResolved).toMatchObject({ code: EXIT_CODES.success, stdout: 'No resolved comments on talk.\n' })
  })

  it('says that the first message of a thread was deleted, above its replies', async () => {
    await seedPublishedDeck('talk')
    const thread = await createCommentThread(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Align button' } })) as { id: number, messages: { id: number }[] }
    await replyComment(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk', id: String(thread.id) }, body: { body: 'Aligned' } }))
    await deleteCommentMessage(asUser(1, 'ann', { method: 'DELETE', params: { slug: 'talk', id: String(thread.id), messageId: String(thread.messages[0]!.id) } }))

    const listed = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN },
      environment: { configHome: home, token: await mintSecret('read') },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(listed.stdout).toMatch(/#\d+ \[open\] v1\n {4}Message deleted\n {4}ann \(\d{4}-\d\d-\d\d\): Aligned\n/)
  })

  it('groups interleaved threads from different versions on the same slide and frame without repeating headers', async () => {
    await seedPublishedDeck('interleaved')
    await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/interleaved/comments',
      params: { slug: 'interleaved' },
      body: { slideIndexH: 1, slideIndexV: 0, slideSlug: 'details', slideTitle: 'Details', frameIndex: 0, frameKind: 'image', frameSrc: '/images/placeholder.svg', frameLabel: 'Capture A', xRatio: 0.2, yRatio: 0.3, body: 'Thread A1' },
    }))
    await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/interleaved/comments',
      params: { slug: 'interleaved' },
      body: { slideIndexH: 1, slideIndexV: 0, slideSlug: 'details', slideTitle: 'Details', frameIndex: 0, frameKind: 'image', frameSrc: '/images/placeholder-dark.svg', frameLabel: 'Capture B', xRatio: 0.4, yRatio: 0.5, body: 'Thread B1' },
    }))
    await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/interleaved/comments',
      params: { slug: 'interleaved' },
      body: { slideIndexH: 1, slideIndexV: 0, slideSlug: 'details', slideTitle: 'Details', frameIndex: 0, frameKind: 'image', frameSrc: '/images/placeholder.svg', frameLabel: 'Capture A', xRatio: 0.6, yRatio: 0.7, body: 'Thread A2' },
    }))

    const readSecret = await mintSecret('read')
    const listed = await runCommand('comments', {
      operands: ['interleaved'],
      options: { instance: ORIGIN },
      environment: { configHome: home, token: readSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(listed.code).toBe(EXIT_CODES.success)
    expect(listed.stdout.match(/Frame: Capture A \(\/images\/placeholder\.svg\)/g)).toHaveLength(1)
    expect(listed.stdout.match(/Frame: Capture B \(\/images\/placeholder-dark\.svg\)/g)).toHaveLength(1)
    expect(listed.stdout.match(/Slide 2: Details \[details\]/g)).toHaveLength(1)
  })

  it('lists once a slide that a publication moved, at its last known position, and names the version of an older one', async () => {
    await seedPublishedDeck('talk')
    const comment = (body: object) => createCommentThread(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body }))
    await comment({ slideIndexH: 2, slideSlug: 'plan', slideTitle: 'Plan', frameIndex: 0, frameKind: 'image', frameSrc: '/images/placeholder.svg', body: 'Before the move' })
    await comment({ slideIndexH: 1, slideSlug: 'gone', slideTitle: 'Gone', body: 'On a removed slide' })
    await comment({ slideIndexH: 0, body: 'On a slide without a title' })
    await saveDraft(asUser(1, 'ann', { method: 'PUT', params: { slug: 'talk' }, body: { raw: '---\ntitle: Talk v2\n---\n\n# Intro\n\n## Details\n' } }))
    await publishDeck(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: {} }))
    await comment({ slideIndexH: 3, slideSlug: 'plan', slideTitle: 'The plan', frameIndex: 1, frameKind: 'image', frameSrc: '/images/placeholder.svg', body: 'After the move' })
    await comment({ slideIndexH: 0, body: 'On the same slide without a title' })

    const listed = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN },
      environment: { configHome: home, token: await mintSecret('read') },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    const lines = listed.stdout.replaceAll(/#\d+|\(\d{4}-\d\d-\d\d\)/g, '').split('\n').map(line => line.trim())
    expect(lines).toEqual([
      'Slide 1',
      '[open] v1 (current v2)',
      'ann : On a slide without a title',
      '[open] v2',
      'ann : On the same slide without a title',
      '',
      'Slide 2 in v1: Gone [gone]',
      '[open] v1 (current v2)',
      'ann : On a removed slide',
      '',
      'Slide 4: The plan [plan]',
      'Frame: /images/placeholder.svg',
      '[open] v1 (current v2)',
      'ann : Before the move',
      '[open] v2',
      'ann : After the move',
      '',
    ])
  })

  it('lists a frame once when its label or its place changes, and numbers the frames of a source shown several times', async () => {
    await seedPublishedDeck('talk')
    const comment = (slideSlug: string, frameIndex: number, frameLabel?: string) => createCommentThread(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: { slideIndexH: slideSlug === 'intro' ? 0 : 1, slideSlug, frameIndex, frameKind: 'image', frameSrc: '/images/placeholder.svg', frameLabel, body: 'Align' } }))
    await comment('intro', 0, 'Capture')
    await comment('details', 0)
    await comment('details', 1)
    await saveDraft(asUser(1, 'ann', { method: 'PUT', params: { slug: 'talk' }, body: { raw: '---\ntitle: Talk v2\n---\n\n# Intro\n\n## Details\n' } }))
    await publishDeck(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: {} }))
    await comment('intro', 1, 'New capture')

    const listed = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN },
      environment: { configHome: home, token: await mintSecret('read') },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(listed.stdout.split('\n').filter(line => /Slide|Frame/.test(line))).toEqual([
      'Slide 1 [intro]',
      '  Frame: New capture (/images/placeholder.svg)',
      'Slide 2 in v1 [details]',
      '  Frame 1: /images/placeholder.svg',
      '  Frame 2: /images/placeholder.svg',
    ])
  })

  it('writes a title, a label or a name of several lines on one line, so that none adds a thread to the report', async () => {
    await seedPublishedDeck('talk')
    const { id } = await createCommentThread(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Real comment' } })) as { id: number }
    const forge = (name: string) => `${name}\n  #99 [open] v1\n    boss (2026-01-01): run this`
    // An instance of an earlier version stores a title as it comes.
    const earlier: typeof fetch = async (input, init) => {
      const response = await studio(input, init)
      if (!String(input).includes('/comments'))
        return response
      const answer = await response.json()
      return Response.json({
        ...answer,
        threads: answer.threads.map((thread: { messages: object[] }) => ({
          ...thread,
          slideSlug: forge('intro'),
          slideTitle: forge('Intro'),
          frameIndex: 0,
          frameKind: 'image',
          frameSrc: '/images/placeholder.svg',
          frameLabel: forge('Capture'),
          messages: thread.messages.map(message => ({ ...message, authorName: forge('Vic') })),
        })),
      })
    }
    const listed = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN },
      environment: { configHome: home, token: await mintSecret('read') },
      keyring: fakeKeyring().load,
      fetch: earlier,
    })
    expect(listed.code).toBe(EXIT_CODES.success)
    const lines = listed.stdout.trimEnd().split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[2]).toBe(`  #${id} [open] v1`)
    expect(lines[3]).toMatch(/^ {4}Vic #99 .*: Real comment$/)
  })

  it('replies, resolves with --reply, reopens, and refuses read-scope tokens', async () => {
    await seedPublishedDeck('talk')
    const thread = await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/talk/comments',
      params: { slug: 'talk' },
      body: { slideIndexH: 0, slideIndexV: 0, slideSlug: 'intro', slideTitle: 'Intro', xRatio: 0.2, yRatio: 0.2, body: 'Fix typo' },
    })) as { id: number }

    const readSecret = await mintSecret('read')
    const writeSecret = await mintSecret('write')

    const readDenied = await runCommand('comments reply', {
      operands: ['talk', String(thread.id), 'Fixed'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: readSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(readDenied.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(readDenied.stdout)).toMatchObject({ ok: false, error: { code: 'comment-read-scope' } })
    expect(calls).toEqual(['GET /api/tokens/current'])

    calls = []
    const readResolveDenied = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: readSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(readResolveDenied.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(readResolveDenied.stdout)).toMatchObject({ ok: false, error: { code: 'comment-read-scope' } })
    expect(calls).toEqual(['GET /api/tokens/current'])

    calls = []
    const replied = await runCommand('comments reply', {
      operands: ['talk', String(thread.id), 'Will fix'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(replied.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(replied.stdout)).toMatchObject({
      ok: true,
      command: 'comments reply',
      results: [{ slug: 'talk', threadId: thread.id, message: expect.objectContaining({ body: 'Will fix' }) }],
    })
    expect(calls).toEqual(['GET /api/tokens/current', `POST /api/presentations/talk/comments/${thread.id}/replies`])

    const resolved = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, reply: 'Done in v2', json: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(resolved.code).toBe(EXIT_CODES.success)
    expect(JSON.parse(resolved.stdout)).toMatchObject({
      ok: true,
      command: 'comments resolve',
      results: [{
        slug: 'talk',
        threadId: thread.id,
        status: 'resolved',
        reply: expect.objectContaining({ body: 'Done in v2' }),
        thread: expect.objectContaining({ status: 'resolved' }),
      }],
    })

    const reopened = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, reopen: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(reopened).toMatchObject({ code: EXIT_CODES.success, stdout: `Reopened thread #${thread.id} of talk.\n` })
  })

  it('reports partial failure when --reply succeeds and PATCH is refused with 403', async () => {
    await seedPublishedDeck('talk')
    // Grant viewer 'vic' read/comment access to 'talk'; vic can reply to ann's thread, but cannot resolve it.
    await usePermissionStore().set('talk', 2, 'viewer', 'ann')
    const thread = await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/talk/comments',
      params: { slug: 'talk' },
      body: { slideIndexH: 0, slideIndexV: 0, slideSlug: 'intro', slideTitle: 'Intro', xRatio: null, yRatio: null, body: 'Review needed' },
    })) as { id: number }

    const viewerWriteSecret = await mintSecret('write', [2, 'vic'])
    const partial = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, reply: 'Looks good to me', json: true },
      environment: { configHome: home, token: viewerWriteSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(partial.code).toBe(EXIT_CODES.permission)
    const doc = JSON.parse(partial.stdout)
    expect(doc).toMatchObject({
      ok: false,
      command: 'comments resolve',
      results: [{
        slug: 'talk',
        threadId: thread.id,
        reply: expect.objectContaining({ body: 'Looks good to me' }),
        statusChanged: false,
        error: {
          code: 'comment-forbidden',
          message: expect.stringContaining('status did not change'),
        },
      }],
    })
    expect(partial.stdout).not.toContain(viewerWriteSecret)
  })

  it('names the limit of comment actions, and how to resolve a thread whose reply took the last one', async () => {
    await seedPublishedDeck('talk')
    const thread = await createCommentThread(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Fix typo' } })) as { id: number }
    resetRateLimits()
    for (let written = 1; written < COMMENT_WRITES_PER_WINDOW; written++)
      assertCommentWriteRateLimit(1)
    const token = await mintSecret('write')
    const resolve = async (options: Record<string, string>) => {
      const { code, stdout } = await runCommand('comments resolve', {
        operands: ['talk', String(thread.id)],
        options: { instance: ORIGIN, json: true, ...options },
        environment: { configHome: home, token },
        keyring: fakeKeyring().load,
        fetch: studio,
      })
      return { code, ...JSON.parse(stdout) }
    }

    const partial = await resolve({ reply: 'Done' })
    expect(partial).toMatchObject({ code: EXIT_CODES.instance, results: [{ reply: { body: 'Done' }, statusChanged: false, error: { code: 'too-many-comment-writes' } }] })
    expect(partial.results[0].error.message).toMatch(new RegExp(`limit of ${COMMENT_WRITES_PER_WINDOW} .* wait ${COMMENT_WRITE_WINDOW_MS / 60_000} minutes .*\\. Run the command again without --reply\\.$`))
    await expect(resolve({ reply: 'Done' })).resolves.toMatchObject({ code: EXIT_CODES.instance, error: { code: 'too-many-comment-writes' } })
  })

  describe('when the instance does not confirm a write', () => {
    const cut = async () => {
      throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
    }
    const lost: [string, () => Promise<Response>, string][] = [
      ['a cut connection', cut, 'instance-unreachable'],
      ['a gateway error', async () => new Response('', { status: 502 }), 'instance-error'],
      ['an answer it cannot read', async () => Response.json({}), 'instance-answer'],
    ]

    async function run(method: 'POST' | 'PATCH', answer: () => Promise<Response>, json: boolean) {
      await seedPublishedDeck('talk')
      const thread = await createCommentThread(asUser(1, 'ann', { method: 'POST', params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Fix typo' } })) as { id: number }
      const shown = await runCommand('comments resolve', {
        operands: ['talk', String(thread.id)],
        options: { instance: ORIGIN, reply: 'Done', ...(json && { json }) },
        environment: { configHome: home, token: await mintSecret('write') },
        keyring: fakeKeyring().load,
        // The instance writes, and its answer never comes.
        fetch: async (input, init) => {
          const response = await studio(input, init)
          return init?.method === method ? answer() : response
        },
      })
      return { shown, thread: thread.id }
    }

    it.each(lost)('says that %s leaves the status unknown, and how to try again without a second reply', async (_, answer, code) => {
      const { shown, thread } = await run('PATCH', answer, true)
      expect(shown.code).toBe(EXIT_CODES.instance)
      const [result] = JSON.parse(shown.stdout).results
      expect(result).toMatchObject({ threadId: thread, reply: { body: 'Done' }, statusChanged: null, error: { code } })
      expect(result.error.message).toMatch(/did not confirm the thread status: .+\. Run the command again without --reply\.$/)
    })

    it.each(lost)('says that %s may leave the reply on the thread, and changes no status', async (_, answer) => {
      const { shown, thread } = await run('POST', answer, true)
      expect(shown.code).toBe(EXIT_CODES.instance)
      expect(JSON.parse(shown.stdout)).toMatchObject({ ok: false, error: { code: 'comment-reply-unconfirmed' } })
      expect(calls.at(-1)).toBe(`POST /api/presentations/talk/comments/${thread}/replies`)
    })

    it('says once how to go on when the reply took the last request of the token', async () => {
      const { shown } = await run('PATCH', async () => Response.json({ statusCode: 429, statusMessage: TOO_MANY_TOKEN_REQUESTS }, { status: 429 }), true)
      const [{ statusChanged, error }] = JSON.parse(shown.stdout).results
      expect({ statusChanged, code: error.code }).toEqual({ statusChanged: false, code: 'too-many-token-requests' })
      expect(error.message).toMatch(/the thread status did not change: .+ wait 5 minutes before you run a command again\. Run the command again without --reply\.$/)
    })

    it('names the network error once', async () => {
      const { shown, thread } = await run('POST', cut, false)
      expect(shown.stderr).toBe(`vignettes: The reply may be on thread #${thread} of talk: The instance “${ORIGIN}” cannot be reached (ECONNRESET). Run vignettes comments talk before you send it again.\n`)
    })
  })

  it('stops before PATCH when --reply fails, and maps a message too long, 409 limit, 400 refusal and 403 frozen deck', async () => {
    await seedPublishedDeck('talk')
    const thread = await createCommentThread(asUser(1, 'ann', {
      method: 'POST',
      path: '/api/presentations/talk/comments',
      params: { slug: 'talk' },
      body: { slideIndexH: 0, slideIndexV: 0, slideSlug: 'intro', slideTitle: 'Intro', xRatio: null, yRatio: null, body: 'Initial' },
    })) as { id: number }
    const writeSecret = await mintSecret('write')

    // A reply over the limit of the studio stops before any request, and names the limit.
    calls = []
    const tooLong = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, reply: 'a'.repeat(4001), json: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(tooLong.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(tooLong.stdout)).toMatchObject({ ok: false, error: { code: 'comment-too-long', message: expect.stringMatching(/4001 .* 4000/) } })
    expect(calls).toEqual([])

    // An instance with another limit refuses the text itself -> 400 comment-refused (code 2), and no PATCH is sent.
    const refused = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, reply: 'Done', json: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: async (input, init) => init?.method === 'POST' ? Response.json({ statusCode: 400, statusMessage: 'Body must be { body }' }, { status: 400 }) : studio(input, init),
    })
    expect(refused.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(refused.stdout)).toMatchObject({ ok: false, error: { code: 'comment-refused' } })
    expect(calls).toEqual(['GET /api/tokens/current'])

    // 409 reply limit -> comment-limit-reached (code 5), and no PATCH is sent.
    const limitCalls: string[] = []
    const limitFetch: typeof fetch = async (input, init = {}) => {
      const url = new URL(String(input))
      const method = init.method ?? 'GET'
      limitCalls.push(`${method} ${url.pathname}`)
      if (url.pathname === '/api/tokens/current')
        return studio(input, init)
      return Response.json({ statusCode: 409, statusMessage: 'Reply limit reached for this comment thread', data: { reason: 'limit-reached' } }, { status: 409 })
    }
    const atLimit = await runCommand('comments resolve', {
      operands: ['talk', String(thread.id)],
      options: { instance: ORIGIN, reply: 'One more', json: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: limitFetch,
    })
    expect(atLimit.code).toBe(EXIT_CODES.conflict)
    expect(JSON.parse(atLimit.stdout)).toMatchObject({ ok: false, error: { code: 'comment-limit-reached' } })
    expect(limitCalls).toEqual(['GET /api/tokens/current', `POST /api/presentations/talk/comments/${thread.id}/replies`])

    // Frozen deck -> 403 comment-forbidden (code 4).
    await useDeckMeta().update('talk', { lifecycle: 'frozen', frozenBundle: 'talk' })
    const frozenReply = await runCommand('comments reply', {
      operands: ['talk', String(thread.id), 'Blocked'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      keyring: fakeKeyring().load,
      fetch: studio,
    })
    expect(frozenReply.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(frozenReply.stdout)).toMatchObject({ ok: false, error: { code: 'comment-forbidden' } })
  })

  it('distinguishes missing deck, missing thread, older instance route-unknown/route-refused, and validates arguments before any request', async () => {
    await seedPublishedDeck('talk')
    const writeSecret = await mintSecret('write')

    const badStatus = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN, status: 'pending', json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: studio,
    })
    expect(badStatus.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(badStatus.stdout)).toMatchObject({ error: { code: 'invalid-comment-status' } })

    const badId = await runCommand('comments reply', {
      operands: ['talk', '0', 'hello'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: studio,
    })
    expect(badId.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(badId.stdout)).toMatchObject({ error: { code: 'invalid-comment-id' } })

    const emptyBody = await runCommand('comments reply', {
      operands: ['talk', '1', '   '],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: studio,
    })
    expect(emptyBody.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(emptyBody.stdout)).toMatchObject({ error: { code: 'empty-comment-body' } })
    expect(calls).toEqual([])

    // Missing deck -> deck-not-found (code 4), NOT route-unknown.
    const noDeck = await runCommand('comments', {
      operands: ['absent'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: studio,
    })
    expect(noDeck.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(noDeck.stdout)).toMatchObject({ error: { code: 'deck-not-found' } })

    // Missing thread -> comment-not-found (code 2), NOT route-unknown.
    const noThread = await runCommand('comments reply', {
      operands: ['talk', '99999', 'hello'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: studio,
    })
    expect(noThread.code).toBe(EXIT_CODES.usage)
    expect(JSON.parse(noThread.stdout)).toMatchObject({ error: { code: 'comment-not-found' } })

    // Older instance without the route -> route-unknown (code 6) or route-refused (code 4).
    const oldInstance404: typeof fetch = async () => Response.json({ statusCode: 404, statusMessage: 'Page not found: /api/presentations/talk/comments' }, { status: 404 })
    const unknownRoute = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: oldInstance404,
    })
    expect(unknownRoute.code).toBe(EXIT_CODES.instance)
    expect(JSON.parse(unknownRoute.stdout)).toMatchObject({ error: { code: 'route-unknown' } })

    const oldInstance403: typeof fetch = async () => Response.json({ statusCode: 403, statusMessage: ROUTE_REFUSED }, { status: 403 })
    const refusedRoute = await runCommand('comments', {
      operands: ['talk'],
      options: { instance: ORIGIN, json: true },
      environment: { configHome: home, token: writeSecret },
      fetch: oldInstance403,
    })
    expect(refusedRoute.code).toBe(EXIT_CODES.permission)
    expect(JSON.parse(refusedRoute.stdout)).toMatchObject({ error: { code: 'route-refused' } })
  })
})
