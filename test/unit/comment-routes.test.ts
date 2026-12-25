import process from 'node:process'
import { MAX_MESSAGES_PER_THREAD, MAX_THREADS_PER_DECK } from '#shared/comments'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { decideMediaAccess } from '../../layers/studio/server/utils/access'
import { keepSessionActive } from '../../layers/studio/server/utils/actor'
import { COMMENT_WRITES_PER_WINDOW, useCommentStore } from '../../layers/studio/server/utils/comments'
import { mintDeckTicket, redeemDeckTicket } from '../../layers/studio/server/utils/deck-pass'
import { ROUTE_NOT_FOR_TOKENS } from '../../layers/studio/server/utils/personal-token'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDbContent, useDeckMeta, useMediaIndex, usePermissionStore, useProjectPermissionStore, useProjectStore } from '../../layers/studio/server/utils/sources'
import { useAccountStore } from '../../layers/studio/server/utils/users'
import { anon, asUser, bearer, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

stubH3Globals()
setupServerDb()
vi.stubGlobal('getRequestURL', (e: any) => new URL(`${e.headers?.['x-forwarded-proto'] ?? 'https'}://${e.headers?.host ?? 'app.example'}${e.path ?? '/'}`))
vi.stubGlobal('useRuntimeConfig', () => ({ public: {}, session: { maxAge: 8 * 60 * 60, seal: { ttl: 2 * 60 * 60 * 1000 } } }))

beforeAll(() => {
  process.env.NUXT_PUBLIC_DECKS_URL = 'https://decks.example'
  process.env.NUXT_STUDIO_URL = 'https://app.example'
  process.env.NUXT_SESSION_PASSWORD = 'comment-routes-password-with-32-chars'
  process.env.NUXT_CONTENT_TOKEN = 'comment-routes-content-token'
})

afterAll(() => {
  delete process.env.NUXT_PUBLIC_DECKS_URL
  delete process.env.NUXT_STUDIO_URL
  delete process.env.NUXT_SESSION_PASSWORD
  delete process.env.NUXT_CONTENT_TOKEN
})

const { default: sameOrigin } = await import('../../layers/studio/server/middleware/same-origin')
const { default: createToken } = await import('../../layers/studio/server/api/tokens/index.post')
const { default: getViewer } = await import('../../layers/studio/server/api/presentations/[slug]/viewer.get')
const { default: listComments } = await import('../../layers/studio/server/api/presentations/[slug]/comments/index.get')
const { default: createComment } = await import('../../layers/studio/server/api/presentations/[slug]/comments/index.post')
const { default: patchComment } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id].patch')
const { default: replyComment } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id]/replies.post')
const { default: editReply } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id]/replies/[messageId].patch')
const { default: deleteReply } = await import('../../layers/studio/server/api/presentations/[slug]/comments/[id]/replies/[messageId].delete')

const STUDIO = { 'host': 'app.example', 'x-forwarded-proto': 'https' }
const DECKS = { 'host': 'decks.example', 'x-forwarded-proto': 'https' }

const OWNER = { id: 1, login: 'boss' }
const EDITOR = { id: 2, login: 'eve' }
const VIEWER_IN = { id: 3, login: 'ana' }
const VIEWER_PEER = { id: 4, login: 'bob' }
const VIEWER_OUT = { id: 5, login: 'stranger' }

function studioAs(user: { id: number, login: string }, over: Record<string, any> = {}) {
  return asUser(user.id, user.login, { headers: STUDIO, ...over })
}

async function deckWithPass(user: { id: number, login: string }, slug: string, over: Record<string, any> = {}) {
  const redeem = anon({ headers: DECKS })
  const ticket = await mintDeckTicket({ id: user.id, login: user.login, sessionVersion: 0 }, slug, Date.now() + 8 * 60 * 60 * 1000)
  await redeemDeckTicket(redeem, ticket, slug)
  return anon({ headers: DECKS, params: { slug }, ...over, cookies: redeem.setCookies })
}

async function publishDeck(slug: string, status: 'public' | 'private' | 'semi-private' = 'private', body = '# Slide 1\n', project?: string) {
  await useDbContent().writer.save({
    slug,
    raw: `---\ntitle: ${slug}\nstatus: ${status}\n---\n\n${body}`,
    actor: OWNER.login,
    accessFromText: true,
  })
  await useDeckMeta().update(slug, { title: slug, status, published: true, ...(project ? { project } : {}) })
}

async function mintPersonalToken(user: { id: number, login: string }, scope: 'read' | 'write'): Promise<string> {
  const created = await createToken(studioAs(user, {
    method: 'POST',
    path: '/api/tokens',
    body: { name: `cli-${scope}`, scope, days: 30 },
  }))
  return created.secret
}

beforeEach(async () => {
  resetRateLimits()
  await seedAccount(OWNER.id, OWNER.login, 'owner')
  await seedAccount(EDITOR.id, EDITOR.login, 'editor')
  await seedAccount(VIEWER_IN.id, VIEWER_IN.login, 'viewer')
  await seedAccount(VIEWER_PEER.id, VIEWER_PEER.login, 'viewer')
  await seedAccount(VIEWER_OUT.id, VIEWER_OUT.login, 'viewer')
  await publishDeck('talk', 'private')
  await publishDeck('public-talk', 'public')
  await publishDeck('semi-talk', 'semi-private')
  await usePermissionStore().set('talk', VIEWER_IN.id, 'viewer', OWNER.login)
  await usePermissionStore().set('talk', VIEWER_PEER.id, 'viewer', OWNER.login)
})

describe('anti-oracle access control and viewer metadata', () => {
  it('returns 401 to anonymous callers and 404 to signed-in callers outside the deck circle regardless of deck status', async () => {
    for (const slug of ['talk', 'public-talk', 'semi-talk', 'absent']) {
      await expect(listComments(anon({ headers: STUDIO, params: { slug } }))).rejects.toMatchObject({ statusCode: 401 })
      await expect(listComments(studioAs(VIEWER_OUT, { params: { slug } }))).rejects.toMatchObject({ statusCode: 404 })
    }
  })

  it('returns 404 on unpublished drafts and trashed decks even for an owner', async () => {
    await useDeckMeta().update('draft-only', { title: 'Draft', status: 'private', published: false })
    await expect(listComments(studioAs(OWNER, { params: { slug: 'draft-only' } }))).rejects.toMatchObject({ statusCode: 404 })

    await useDeckMeta().softDelete('talk')
    await expect(listComments(studioAs(OWNER, { params: { slug: 'talk' } }))).rejects.toMatchObject({ statusCode: 404 })
    await expect(createComment(studioAs(OWNER, { params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Hi' } }))).rejects.toMatchObject({ statusCode: 404 })
  })

  it('opens the deck circle through a top-level folder grant', async () => {
    await useProjectStore().create({ title: 'Design', slug: 'design' })
    await publishDeck('folder-talk', 'private', '# One\n', 'design')
    await useProjectPermissionStore().set('design', VIEWER_OUT.id, 'viewer', OWNER.login)

    const listed = await listComments(studioAs(VIEWER_OUT, { params: { slug: 'folder-talk' } }))
    expect(listed.threads).toEqual([])
    const created = await createComment(studioAs(VIEWER_OUT, {
      params: { slug: 'folder-talk' },
      body: { slideIndexH: 0, body: 'Folder grant comment' },
    }))
    expect(created.authorLogin).toBe(VIEWER_OUT.login)
  })

  it('computes comment rights and guards versionId in viewer.get.ts', async () => {
    const versionId = await useDbContent().publishedVersion('talk')
    expect(versionId).toBeGreaterThan(0)

    // Viewer with explicit grant gets comment access and versionId even though canEdit is false.
    await expect(getViewer(studioAs(VIEWER_IN, { params: { slug: 'talk' } }))).resolves.toMatchObject({
      canEdit: false,
      signedIn: true,
      canReadComments: true,
      canComment: true,
      currentUserId: VIEWER_IN.id,
      versionId,
    })

    // Anonymous and signed-in outsider on private deck receive versionId: null and identical answers to an absent slug.
    const anonPrivate = await getViewer(anon({ headers: STUDIO, params: { slug: 'talk' } }))
    const anonAbsent = await getViewer(anon({ headers: STUDIO, params: { slug: 'absent' } }))
    expect(anonPrivate).toEqual(anonAbsent)
    expect(anonPrivate).toMatchObject({ canReadComments: false, canComment: false, currentUserId: null, versionId: null })

    const outPrivate = await getViewer(studioAs(VIEWER_OUT, { params: { slug: 'talk' } }))
    const outAbsent = await getViewer(studioAs(VIEWER_OUT, { params: { slug: 'absent' } }))
    expect(outPrivate).toEqual(outAbsent)
    expect(outPrivate).toMatchObject({ canReadComments: false, canComment: false, currentUserId: VIEWER_OUT.id, versionId: null })

    // Frozen deck: member of circle can read comments and versionId, but cannot comment or edit.
    await useDeckMeta().update('talk', { lifecycle: 'frozen' })
    await expect(getViewer(studioAs(VIEWER_IN, { params: { slug: 'talk' } }))).resolves.toMatchObject({
      canEdit: false,
      canReadComments: true,
      canComment: false,
      versionId,
    })
  })
})

describe('comment CRUD, permissions, validation and limits', () => {
  it('creates, lists, replies, edits, resolves and deletes threads with server-computed flags', async () => {
    const postEvent = studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: {
        slideIndexH: 1,
        slideIndexV: 2,
        slideSlug: 'detail',
        slideTitle: 'Detail',
        frameIndex: 0,
        frameKind: 'image',
        frameSrc: '/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
        frameLabel: 'Capture',
        xRatio: 0.25,
        yRatio: 0.75,
        body: 'Check <img src=x onerror=alert(1)>',
      },
    })
    const created = await createComment(postEvent)
    expect(postEvent.status).toBe(201)
    expect(created).toMatchObject({
      deckSlug: 'talk',
      versionNumber: 1,
      slideIndexH: 1,
      slideIndexV: 2,
      frameKind: 'image',
      xRatio: 0.25,
      yRatio: 0.75,
      status: 'open',
      canResolve: true,
    })
    expect(created.messages[0]).toMatchObject({
      body: 'Check <img src=x onerror=alert(1)>',
      authorLogin: VIEWER_IN.login,
      canEdit: true,
      canDelete: true,
    })

    // Peer viewer sees canResolve: false, canEdit: false, canDelete: false, and cannot resolve or edit.
    const peerListEvent = studioAs(VIEWER_PEER, { params: { slug: 'talk' } })
    const peerList = await listComments(peerListEvent)
    expect(peerListEvent.responseHeaders?.['cache-control']).toBe('private, no-store')
    expect(peerList.currentVersionNumber).toBe(1)
    expect(peerList.threads[0]).toMatchObject({ canResolve: false })
    expect(peerList.threads[0]?.messages[0]).toMatchObject({ canEdit: false, canDelete: false })
    await expect(patchComment(studioAs(VIEWER_PEER, {
      params: { slug: 'talk', id: String(created.id) },
      body: { status: 'resolved' },
    }))).rejects.toMatchObject({ statusCode: 403 })

    // Peer replies (201) and edits own reply; owner cannot edit peer's reply (403) but can moderate-delete it.
    const replyEvent = studioAs(VIEWER_PEER, {
      params: { slug: 'talk', id: String(created.id) },
      body: { body: 'First reply' },
    })
    const reply = await replyComment(replyEvent)
    expect(replyEvent.status).toBe(201)

    const edited = await editReply(studioAs(VIEWER_PEER, {
      params: { slug: 'talk', id: String(created.id), messageId: String(reply.id) },
      body: { body: 'Edited reply' },
    }))
    expect(edited.body).toBe('Edited reply')
    expect(edited.editedAt).toEqual(expect.any(String))

    await expect(editReply(studioAs(OWNER, {
      params: { slug: 'talk', id: String(created.id), messageId: String(reply.id) },
      body: { body: 'Owner edit attempt' },
    }))).rejects.toMatchObject({ statusCode: 403 })

    // The author of the first message deletes it: the reply stays, and nobody edits or deletes what is left.
    const rootId = created.messages[0]!.id
    const deletion = await deleteReply(studioAs(VIEWER_IN, {
      params: { slug: 'talk', id: String(created.id), messageId: String(rootId) },
    }))
    expect(deletion).toMatchObject({ deletedThread: false, message: { id: rootId, body: '', authorLogin: null, deletedAt: expect.any(String), canEdit: false, canDelete: false } })
    const [kept] = (await listComments(studioAs(OWNER, { params: { slug: 'talk' } }))).threads
    expect(kept?.messages).toEqual([
      expect.objectContaining({ id: rootId, body: '', canEdit: false, canDelete: false }),
      expect.objectContaining({ id: reply.id, body: 'Edited reply', deletedAt: null, canDelete: true }),
    ])
    for (const actor of [VIEWER_IN, OWNER]) {
      await expect(deleteReply(studioAs(actor, {
        params: { slug: 'talk', id: String(created.id), messageId: String(rootId) },
      }))).rejects.toMatchObject({ statusCode: 404 })
      await expect(editReply(studioAs(actor, {
        params: { slug: 'talk', id: String(created.id), messageId: String(rootId) },
        body: { body: 'Back' },
      }))).rejects.toMatchObject({ statusCode: 404 })
    }

    // Editor cannot delete peer's reply (403).
    await expect(deleteReply(studioAs(EDITOR, {
      params: { slug: 'talk', id: String(created.id), messageId: String(reply.id) },
    }))).rejects.toMatchObject({ statusCode: 403 })
    // Thread author resolves and filters by status.
    const resolved = await patchComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk', id: String(created.id) },
      body: { status: 'resolved' },
    }))
    expect(resolved.status).toBe('resolved')
    expect(resolved.resolvedByLogin).toBe(VIEWER_IN.login)

    expect((await listComments(studioAs(VIEWER_IN, { params: { slug: 'talk' }, query: { status: 'open' } }))).threads).toHaveLength(0)
    expect((await listComments(studioAs(VIEWER_IN, { params: { slug: 'talk' }, query: { status: 'resolved' } }))).threads).toHaveLength(1)
    await expect(listComments(studioAs(VIEWER_IN, { params: { slug: 'talk' }, query: { status: 'bogus' } }))).rejects.toMatchObject({ statusCode: 400 })

    // The last message takes the thread with it.
    await expect(deleteReply(studioAs(OWNER, {
      params: { slug: 'talk', id: String(created.id), messageId: String(reply.id) },
    }))).resolves.toEqual({ deleted: true, deletedThread: true, message: null })
    expect((await listComments(studioAs(VIEWER_IN, { params: { slug: 'talk' } }))).threads).toHaveLength(0)
  })

  it('refuses iframe coordinates, cross-deck versionId and out-of-range ids with 400', async () => {
    const otherVersionId = await useDbContent().publishedVersion('public-talk')

    // Live iframe without coordinates is accepted; with coordinates is refused (400).
    const iframeOk = await createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, frameIndex: 0, frameKind: 'iframe', frameSrc: 'story:button--primary', body: 'Whole frame note' },
    }))
    expect(iframeOk.xRatio).toBeNull()
    expect(iframeOk.yRatio).toBeNull()

    await expect(createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, frameIndex: 0, frameKind: 'iframe', frameSrc: 'story:button--primary', xRatio: 0.5, yRatio: 0.5, body: 'Pin on iframe' },
    }))).rejects.toMatchObject({ statusCode: 400 })

    await expect(createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { versionId: otherVersionId, slideIndexH: 0, body: 'Wrong deck version' },
    }))).rejects.toMatchObject({ statusCode: 400 })

    await expect(patchComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk', id: '2147483648' },
      body: { status: 'resolved' },
    }))).rejects.toMatchObject({ statusCode: 400 })
  })

  it('allows reads and refuses all mutations on frozen and archived decks (403)', async () => {
    const thread = await createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, body: 'Before freeze' },
    }))
    const rootId = thread.messages[0]!.id

    for (const lifecycle of ['frozen', 'archived'] as const) {
      await useDeckMeta().update('talk', { lifecycle })

      const listed = await listComments(studioAs(OWNER, { params: { slug: 'talk' } }))
      expect(listed.threads).toHaveLength(1)
      expect(listed.threads[0]).toMatchObject({ canResolve: false })
      expect(listed.threads[0]?.messages[0]).toMatchObject({ canEdit: false, canDelete: false })

      await expect(createComment(studioAs(OWNER, { params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Blocked' } }))).rejects.toMatchObject({ statusCode: 403 })
      await expect(patchComment(studioAs(OWNER, { params: { slug: 'talk', id: String(thread.id) }, body: { status: 'resolved' } }))).rejects.toMatchObject({ statusCode: 403 })
      await expect(replyComment(studioAs(OWNER, { params: { slug: 'talk', id: String(thread.id) }, body: { body: 'Blocked' } }))).rejects.toMatchObject({ statusCode: 403 })
      await expect(editReply(studioAs(VIEWER_IN, { params: { slug: 'talk', id: String(thread.id), messageId: String(rootId) }, body: { body: 'Blocked' } }))).rejects.toMatchObject({ statusCode: 403 })
      await expect(deleteReply(studioAs(OWNER, { params: { slug: 'talk', id: String(thread.id), messageId: String(rootId) } }))).rejects.toMatchObject({ statusCode: 403 })
    }
  })

  it('enforces the fixed-window write rate limit (429) and atomic thread/message caps (409)', async () => {
    const versionId = (await useDbContent().publishedVersion('talk'))!
    const store = useCommentStore()
    const now = new Date()

    // Fill replies up to MAX_MESSAGES_PER_THREAD via the store, then verify route returns 409.
    const first = await createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, body: 'Root' },
    }))
    for (let i = 1; i < MAX_MESSAGES_PER_THREAD; i++) {
      const res = await store.addMessage('talk', first.id, { body: `r${i}`, authorUserId: VIEWER_IN.id, authorLogin: VIEWER_IN.login, at: now }, MAX_MESSAGES_PER_THREAD)
      expect(res.ok).toBe(true)
    }
    await expect(replyComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk', id: String(first.id) },
      body: { body: 'Over cap' },
    }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'limit-reached' } })

    // Fill threads up to MAX_THREADS_PER_DECK via the store, then verify route returns 409.
    for (let i = 1; i < MAX_THREADS_PER_DECK; i++) {
      const res = await store.createThread({
        deckSlug: 'talk',
        versionId,
        versionNumber: 1,
        slideIndexH: 0,
        slideIndexV: 0,
        slideSlug: null,
        slideTitle: null,
        frameIndex: null,
        frameKind: null,
        frameSrc: null,
        frameLabel: null,
        xRatio: null,
        yRatio: null,
        body: `t${i}`,
        authorUserId: VIEWER_IN.id,
        authorLogin: VIEWER_IN.login,
        at: now,
      }, MAX_THREADS_PER_DECK)
      expect(res.ok).toBe(true)
    }
    await expect(createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, body: 'Over thread cap' },
    }))).rejects.toMatchObject({ statusCode: 409, data: { reason: 'limit-reached' } })

    // Rate limit: 60 writes allowed per account per window, and each write past them returns 429.
    resetRateLimits()
    for (let i = 0; i < COMMENT_WRITES_PER_WINDOW; i++) {
      await patchComment(studioAs(EDITOR, {
        params: { slug: 'talk', id: String(first.id) },
        body: { status: i % 2 === 0 ? 'resolved' : 'open' },
      }))
    }
    const message = { slug: 'talk', id: String(first.id), messageId: String(first.messages[0]!.id) }
    for (const write of [
      () => createComment(studioAs(EDITOR, { params: { slug: 'talk' }, body: { slideIndexH: 0, body: 'Over limit' } })),
      () => patchComment(studioAs(EDITOR, { params: message, body: { status: 'resolved' } })),
      () => replyComment(studioAs(EDITOR, { params: message, body: { body: 'Over limit' } })),
      () => editReply(studioAs(EDITOR, { params: message, body: { body: 'Over limit' } })),
      () => deleteReply(studioAs(EDITOR, { params: message })),
    ])
      await expect(write()).rejects.toMatchObject({ statusCode: 429 })
  })
})

describe('deck origin isolation, same-origin guard and keepSessionActive', () => {
  it('authenticates comments on decks.example through __Host-view_pass only, including server-computed owner moderation', async () => {
    // Session cookie alone on decks.example stays anonymous (401).
    await expect(listComments(asUser(OWNER.id, OWNER.login, { headers: DECKS, params: { slug: 'talk' } }))).rejects.toMatchObject({ statusCode: 401 })

    // Viewer posts via view pass on decks.example.
    const created = await createComment(await deckWithPass(VIEWER_IN, 'talk', {
      body: { slideIndexH: 0, body: 'From deck origin' },
    }))
    expect(created.authorLogin).toBe(VIEWER_IN.login)

    // Owner on decks.example via view pass receives canDelete: true on viewer's message and can delete it.
    const ownerList = await listComments(await deckWithPass(OWNER, 'talk'))
    expect(ownerList.threads[0]).toMatchObject({ canResolve: true })
    expect(ownerList.threads[0]?.messages[0]).toMatchObject({ canEdit: false, canDelete: true })

    await expect(deleteReply(await deckWithPass(OWNER, 'talk', {
      params: { slug: 'talk', id: String(created.id), messageId: String(created.messages[0]!.id) },
    }))).resolves.toEqual({ deleted: true, deletedThread: true, message: null })

    // Ending sessions invalidates the view pass immediately.
    const passEvent = await deckWithPass(VIEWER_IN, 'talk')
    await useAccountStore().endSessions(VIEWER_IN.id)
    await expect(listComments(passEvent)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('refuses cross-origin mutations on decks.example even with a content token or personal token', async () => {
    const secret = await mintPersonalToken(EDITOR, 'write')
    const crossFromOther = (auth?: string) => anon({
      method: 'POST',
      path: '/api/presentations/talk/comments',
      headers: {
        ...DECKS,
        origin: 'https://other.example',
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
      },
    })

    // On decks.example, neither content token nor personal token bypasses same-origin.
    await expect(sameOrigin(crossFromOther('comment-routes-content-token'))).rejects.toMatchObject({ statusCode: 403 })
    await expect(sameOrigin(crossFromOther(secret))).rejects.toMatchObject({ statusCode: 403 })
    await expect(sameOrigin(anon({
      method: 'POST',
      path: '/api/presentations/talk/comments',
      headers: { ...DECKS, origin: 'https://app.example' },
    }))).rejects.toMatchObject({ statusCode: 403 })

    // Same-origin POST from decks.example passes.
    await expect(sameOrigin(anon({
      method: 'POST',
      path: '/api/presentations/talk/comments',
      headers: { ...DECKS, origin: 'https://decks.example' },
    }))).resolves.toBeUndefined()
  })

  it('ignores personal token headers on decks.example in keepSessionActive and on comment routes', async () => {
    const secret = await mintPersonalToken(EDITOR, 'write')

    // keepSessionActive returns immediately on decks.example without reading, touching or rejecting tokens.
    await expect(keepSessionActive(bearer('vgt_not-a-real-token', {
      method: 'GET',
      path: '/api/presentations/talk/comments',
      headers: { ...DECKS, authorization: 'Bearer vgt_not-a-real-token' },
    }))).resolves.toBeUndefined()

    await expect(keepSessionActive(bearer(secret, {
      method: 'GET',
      path: '/api/presentations/talk/comments',
      headers: { ...DECKS, authorization: `Bearer ${secret}` },
    }))).resolves.toBeUndefined()

    const [tokenRow] = await testRows().select('personalTokens', { userId: EDITOR.id })
    expect(tokenRow?.lastUsedAt).toBeNull()

    // Comment route on decks.example ignores the personal token and treats the caller as anonymous (401).
    await expect(listComments(bearer(secret, {
      method: 'GET',
      path: '/api/presentations/talk/comments',
      params: { slug: 'talk' },
      headers: { ...DECKS, authorization: `Bearer ${secret}` },
    }))).rejects.toMatchObject({ statusCode: 401 })
  })
})

describe('personal tokens and retained media after republication', () => {
  it('enforces read/write token scopes and keeps browser-only routes out of reach', async () => {
    const thread = await createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, body: 'Initial' },
    }))
    const rootId = thread.messages[0]!.id

    const readSecret = await mintPersonalToken(VIEWER_IN, 'read')
    const writeViewerSecret = await mintPersonalToken(VIEWER_IN, 'write')
    const writePeerSecret = await mintPersonalToken(VIEWER_PEER, 'write')
    const writeEditorSecret = await mintPersonalToken(EDITOR, 'write')

    const withToken = (secret: string, method: string, path: string, over: Record<string, any> = {}) =>
      bearer(secret, {
        method,
        path,
        headers: { ...STUDIO, authorization: `Bearer ${secret}` },
        context: {},
        ...over,
      })

    // Read token reads comments, gets 403 on replies and status patch.
    const listed = await listComments(withToken(readSecret, 'GET', '/api/presentations/talk/comments', { params: { slug: 'talk' } }))
    expect(listed.threads).toHaveLength(1)

    await expect(replyComment(withToken(readSecret, 'POST', `/api/presentations/talk/comments/${thread.id}/replies`, {
      params: { slug: 'talk', id: String(thread.id) },
      body: { body: 'No write' },
    }))).rejects.toMatchObject({ statusCode: 403 })

    await expect(patchComment(withToken(readSecret, 'PATCH', `/api/presentations/talk/comments/${thread.id}`, {
      params: { slug: 'talk', id: String(thread.id) },
      body: { status: 'resolved' },
    }))).rejects.toMatchObject({ statusCode: 403 })

    // Write token replies and resolves within holder's rights.
    const reply = await replyComment(withToken(writeViewerSecret, 'POST', `/api/presentations/talk/comments/${thread.id}/replies`, {
      params: { slug: 'talk', id: String(thread.id) },
      body: { body: 'Reply from CLI' },
    }))
    expect(reply.body).toBe('Reply from CLI')

    await expect(patchComment(withToken(writePeerSecret, 'PATCH', `/api/presentations/talk/comments/${thread.id}`, {
      params: { slug: 'talk', id: String(thread.id) },
      body: { status: 'resolved' },
    }))).rejects.toMatchObject({ statusCode: 403 })

    const resolved = await patchComment(withToken(writeEditorSecret, 'PATCH', `/api/presentations/talk/comments/${thread.id}`, {
      params: { slug: 'talk', id: String(thread.id) },
      body: { status: 'resolved' },
    }))
    expect(resolved.status).toBe('resolved')

    await expect(patchComment(withToken(writeEditorSecret, 'PATCH', `/api/presentations/talk/comments/${thread.id}`, {
      params: { slug: 'talk', id: String(thread.id) },
      body: { anchor: { slideIndexH: 0, xRatio: 0.5, yRatio: 0.5 } },
    }))).rejects.toMatchObject({ statusCode: 403 })

    // Browser-only comment routes refuse even a write token with ROUTE_NOT_FOR_TOKENS.
    await expect(createComment(withToken(writeEditorSecret, 'POST', '/api/presentations/talk/comments', {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, body: 'Blocked' },
    }))).rejects.toMatchObject({ statusCode: 403, statusMessage: ROUTE_NOT_FOR_TOKENS })

    await expect(editReply(withToken(writeViewerSecret, 'PATCH', `/api/presentations/talk/comments/${thread.id}/replies/${rootId}`, {
      params: { slug: 'talk', id: String(thread.id), messageId: String(rootId) },
      body: { body: 'Blocked' },
    }))).rejects.toMatchObject({ statusCode: 403, statusMessage: ROUTE_NOT_FOR_TOKENS })

    await expect(deleteReply(withToken(writeViewerSecret, 'DELETE', `/api/presentations/talk/comments/${thread.id}/replies/${rootId}`, {
      params: { slug: 'talk', id: String(thread.id), messageId: String(rootId) },
    }))).rejects.toMatchObject({ statusCode: 403, statusMessage: ROUTE_NOT_FOR_TOKENS })
  })

  it('keeps access to uploaded captures from earlier published versions after republication', async () => {
    const oldImage = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png'
    await useMediaIndex().record('talk', [oldImage])

    // Republish a v2 without oldImage.
    await publishDeck('talk', 'private', '# Slide 1 updated\n\nNew content without capture\n')
    const currentVersionId = await useDbContent().publishedVersion('talk')
    expect(await useCommentStore().versionNumberOf('talk', currentVersionId!)).toBe(2)

    // Deck-circle viewer still has access to the v1 capture through deck_media.
    const allowed = await decideMediaAccess(studioAs(VIEWER_IN, { path: `/media/${oldImage}` }), oldImage)
    expect(allowed.allowed).toBe(true)

    const denied = await decideMediaAccess(studioAs(VIEWER_OUT, { path: `/media/${oldImage}` }), oldImage)
    expect(denied.allowed).toBe(false)
  })

  it('repositions a thread anchor for author and editor on both origins and refuses peer viewer or invalid anchor', async () => {
    const created = await createComment(studioAs(VIEWER_IN, {
      params: { slug: 'talk' },
      body: { slideIndexH: 0, xRatio: 0.2, yRatio: 0.3, body: 'Repositionable pin' },
    }))

    // Peer viewer cannot move another user's thread.
    await expect(patchComment(studioAs(VIEWER_PEER, {
      params: { slug: 'talk', id: String(created.id) },
      body: { anchor: { slideIndexH: 0, xRatio: 0.5, yRatio: 0.5 } },
    }))).rejects.toMatchObject({ statusCode: 403 })

    // Author moves their pin on the decks origin via view pass.
    const movedByAuthor = await patchComment(await deckWithPass(VIEWER_IN, 'talk', {
      params: { slug: 'talk', id: String(created.id) },
      body: {
        anchor: {
          slideIndexH: 0,
          slideIndexV: 0,
          frameIndex: 0,
          frameKind: 'image',
          frameSrc: '/images/placeholder.svg',
          frameLabel: 'Capture',
          xRatio: 0.65,
          yRatio: 0.42,
        },
      },
    }))
    expect(movedByAuthor).toMatchObject({
      id: created.id,
      frameIndex: 0,
      frameKind: 'image',
      frameSrc: '/images/placeholder.svg',
      xRatio: 0.65,
      yRatio: 0.42,
    })

    // Editor moves the thread back onto the slide canvas.
    const movedByEditor = await patchComment(studioAs(EDITOR, {
      params: { slug: 'talk', id: String(created.id) },
      body: {
        anchor: {
          slideIndexH: 0,
          slideIndexV: 0,
          slideSlug: 'slide-1',
          slideTitle: 'Slide 1',
          frameIndex: null,
          frameKind: null,
          frameSrc: null,
          frameLabel: null,
          xRatio: 0.8,
          yRatio: 0.2,
        },
      },
    }))
    expect(movedByEditor).toMatchObject({
      id: created.id,
      frameIndex: null,
      frameKind: null,
      frameSrc: null,
      xRatio: 0.8,
      yRatio: 0.2,
    })

    // A version of another deck is refused with 400.
    await expect(patchComment(studioAs(EDITOR, {
      params: { slug: 'talk', id: String(created.id) },
      body: { versionId: await useDbContent().publishedVersion('public-talk'), anchor: { slideIndexH: 0, xRatio: 0.5, yRatio: 0.5 } },
    }))).rejects.toMatchObject({ statusCode: 400, statusMessage: 'Unknown published version for this deck' })

    // Invalid anchor (iframe with coords) is refused with 400.
    await expect(patchComment(studioAs(EDITOR, {
      params: { slug: 'talk', id: String(created.id) },
      body: {
        anchor: {
          slideIndexH: 0,
          frameIndex: 0,
          frameKind: 'iframe',
          frameSrc: 'story:btn--default',
          xRatio: 0.5,
          yRatio: 0.5,
        },
      },
    }))).rejects.toMatchObject({ statusCode: 400 })
  })
})
