import { beforeEach, describe, expect, it } from 'vitest'
import { currentDraftText, useSnapshotStore } from '../../layers/studio/server/utils/collab'
import { hitRateLimit, resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDbContent, useVersionHistory } from '../../layers/studio/server/utils/sources'
import { countText, MAX_TEXT_BYTES, MIN_TEXT_BYTES, TEXT_WINDOW_MS } from '../../layers/studio/server/utils/text-volume'
import { asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

stubH3Globals()
setupServerDb()

const { default: saveDraft } = await import('../../layers/studio/server/api/presentations/[slug].put')
const { default: publish } = await import('../../layers/studio/server/api/presentations/[slug]/publish.post')
const { default: keepSnapshot } = await import('../../layers/studio/server/api/presentations/[slug]/snapshots.post')
const { default: restoreVersion } = await import('../../layers/studio/server/api/presentations/[slug]/versions/[id]/restore.post')
const { default: pushContent } = await import('../../layers/studio/server/api/content/push.post')

const deck = (title: string) => `---\ntitle: ${title}\n---\n\n# ${title}\n`
const editor = (over: Record<string, unknown> = {}) => asUser(3, 'ed', { params: { slug: 'deck' }, ...over })
const save = (raw: string) => saveDraft(editor({ body: { raw } }))
const fill = () => hitRateLimit('text:3', MAX_TEXT_BYTES, TEXT_WINDOW_MS, Date.now(), MAX_TEXT_BYTES)
const push = (raw: string, apply: boolean) => pushContent(editor({ body: { stubs: [{ slug: 'deck', raw, registry: null }], apply } }))

beforeEach(async () => {
  resetRateLimits()
  await seedAccount(3, 'ed', 'editor')
  await seedAccount(4, 'eve', 'editor')
  await useDbContent().writer.save({ slug: 'deck', raw: deck('Published'), actor: 'unknown', accessFromText: true })
  await save(deck('Draft'))
})

describe('the volume of text an account writes', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['a save', () => save(deck('Another'))],
    ['a publication', () => publish(editor({ body: {} }))],
    ['a named snapshot', () => keepSnapshot(editor({ body: { label: 'Relu' } }))],
    ['a restored version', async () => {
      const [version] = await useVersionHistory().list('deck')
      return restoreVersion(editor({ params: { slug: 'deck', id: String(version!.id) } }))
    }],
    ['content:push', () => push(deck('Pushed'), true)],
  ])('refuses %s past the limit (429), and leaves the draft, the snapshots and the versions as they are', async (_, write) => {
    const held = async () => [await currentDraftText('deck'), await useSnapshotStore().list('deck'), await useVersionHistory().list('deck')]
    const before = await held()
    fill()
    await expect(write()).rejects.toMatchObject({ statusCode: 429, data: { reason: 'text-volume' } })
    expect(await held()).toEqual(before)
    resetRateLimits()
    await expect(write()).resolves.toBeDefined()
  })

  it('counts each account apart, and lets a plan of content:push through', async () => {
    fill()
    await expect(saveDraft(asUser(4, 'eve', { params: { slug: 'deck' }, body: { raw: deck('Eve') } }))).resolves.toMatchObject({ ok: true })
    await expect(push(deck('Planned'), false)).resolves.toHaveLength(1)
  })

  it('counts a short text for a minimum, and gives the content token no limit', () => {
    const token = { login: 'content-token', role: 'editor' as const }
    for (let i = 0; i < MAX_TEXT_BYTES / MIN_TEXT_BYTES; i++) {
      countText({ id: 9, role: 'editor' }, 'x')
      countText(token, 'x')
    }
    expect(() => countText({ id: 9, role: 'editor' }, 'x')).toThrow()
    expect(() => countText(token, 'x')).not.toThrow()
  })
})
