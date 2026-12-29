import { textDigest } from '@vignettes/core/digest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { answerTo } from '../../layers/studio/server/reading/answer'
import { useCollabServer } from '../../layers/studio/server/utils/collab'
import { useStores } from '../../layers/studio/server/utils/db'
import { readInProcess, readPage } from '../../layers/studio/server/utils/deck-reading'
import { useDbContent } from '../../layers/studio/server/utils/sources'
import { asUser, seedAccount, seedDeckRow, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// Drive the publication handler directly, as deck-write-handlers.test.ts does for the other writes.
stubH3Globals()
setupServerDb()

const { default: saveDraft } = await import('../../layers/studio/server/api/presentations/[slug].put')
const { default: loadDeck } = await import('../../layers/studio/server/api/presentations/[slug].get')
const { default: publishDeck } = await import('../../layers/studio/server/api/presentations/[slug]/publish.post')

// `getActor` keeps the actor in the `context` of a request.
const editor = (over: Record<string, unknown>) => asUser(3, 'ed', { context: {}, ...over })
const RAW = '---\ntitle: Deck\n---\n\n# Hello\n'
const publish = (body?: unknown) => publishDeck(editor({ params: { slug: 'deck' }, ...(body === undefined ? {} : { body }) }))
const published = async () => (await useDbContent().source.load('deck'))?.raw

beforeEach(async () => {
  readInProcess(answerTo)
  await seedAccount(3, 'ed', 'editor')
  await seedDeckRow()
  await saveDraft(editor({ params: { slug: 'deck' }, body: { raw: RAW } }))
})

describe('publishing a draft (POST /api/presentations/:slug/publish)', () => {
  it('publishes the draft without a body, and answers without a digest', async () => {
    const answer = await publish()
    expect(answer).toEqual({ ok: true, key: 'db:deck', bytes: new TextEncoder().encode(RAW).length })
    expect(await published()).toBe(RAW)
  })

  it('publishes the draft whose digest it receives, and answers that digest', async () => {
    const digest = await textDigest(RAW)
    await expect(publish({ digest })).resolves.toMatchObject({ ok: true, digest })
    expect(await published()).toBe(RAW)
  })

  it('refuses a digest that differs from the stored draft (409)', async () => {
    await expect(publish({ digest: await textDigest('# Other') })).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
    expect(await published()).toBeUndefined()
  })

  it('refuses a digest that differs from the text of an open room (409)', async () => {
    const connection = await useCollabServer().openDirectConnection('deck', { deck: 'deck', space: 1 })
    try {
      await connection.transact(document => document.getText('codemirror').insert(RAW.length, 'typed\n'))
      await expect(publish({ digest: await textDigest(RAW) })).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
      expect(await published()).toBeUndefined()
      await expect(publish({ digest: await textDigest(`${RAW}typed\n`) })).resolves.toMatchObject({ ok: true })
    }
    finally {
      await connection.disconnect()
    }
  })

  it('refuses a digest of another form (400) without publishing', async () => {
    const digest = await textDigest(RAW)
    for (const malformed of [42, null, digest.slice(1), digest.toUpperCase()])
      await expect(publish({ digest: malformed })).rejects.toMatchObject({ statusCode: 400, statusMessage: 'digest must be the SHA-256 of the text, in lowercase hexadecimal' })
    expect(await published()).toBeUndefined()
  })
})

describe('the published version a publication expects (expectedPublished)', () => {
  it('publishes over no version when it expects none, and answers null', async () => {
    await expect(publish({ expectedPublished: null })).resolves.toMatchObject({ ok: true, expectedPublished: null })
    expect(await published()).toBe(RAW)
  })

  it('publishes over the version it expects, and answers its digest', async () => {
    await publish()
    const expectedPublished = await textDigest(RAW)
    await saveDraft(editor({ params: { slug: 'deck' }, body: { raw: `${RAW}more\n` } }))
    await expect(publish({ expectedPublished })).resolves.toMatchObject({ ok: true, expectedPublished })
    expect(await published()).toBe(`${RAW}more\n`)
  })

  it('refuses (409) when another version was published, or when it expects one and there is none, without writing', async () => {
    await expect(publish({ expectedPublished: await textDigest(RAW) })).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
    expect(await published()).toBeUndefined()
    await publish()
    const version = await useDbContent().publishedVersion('deck')
    await expect(publish({ expectedPublished: null })).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
    await expect(publish({ expectedPublished: await textDigest('# Other') })).rejects.toMatchObject({ statusCode: 409 })
    expect(await useDbContent().publishedVersion('deck')).toBe(version)
  })

  it('refuses (409) a version published between its comparison and its write, and keeps that version', async () => {
    await publish()
    const { writer } = useStores().content
    const save = writer.save.bind(writer)
    // Another publication lands after the comparison of this one, before its write.
    const spy = vi.spyOn(writer, 'save').mockImplementationOnce(async (input) => {
      await save({ slug: 'deck', raw: '---\ntitle: Deck\n---\n\n# Other\n', actor: 'unknown', accessFromText: true })
      return save(input)
    })
    await expect(publish({ expectedPublished: await textDigest(RAW) })).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
    expect(await published()).toContain('# Other')
    spy.mockRestore()
  })

  it('refuses (409) a version published while the server reads the text, for a client that sends nothing', async () => {
    await publish()
    await saveDraft(editor({ params: { slug: 'deck' }, body: { raw: `${RAW}\nMore\n` } }))
    const other = '---\ntitle: Deck\n---\n\n# Other\n'
    readInProcess(async (request) => {
      await useDbContent().writer.save({ slug: 'deck', raw: other, actor: 'unknown', accessFromText: true })
      return answerTo(request)
    })
    await expect(publish()).rejects.toMatchObject({ statusCode: 409, data: { conflict: true } })
    expect(await published()).toBe(other)
  })

  it('reads a deck once for its publication and its first visits', async () => {
    const readings: string[] = []
    readInProcess((request) => {
      readings.push(request.kind)
      return answerTo(request)
    })
    await publish()
    const event = editor({ params: { slug: 'deck' } })
    const { content } = await loadDeck(event) as { content: string }
    for (let visit = 0; visit < 2; visit++)
      expect((await readPage(event, content, { slug: 'deck', draft: false })).slides).toHaveLength(1)
    expect(readings).toEqual(['check'])
  })

  it('writes with the role the account has after the reading', async () => {
    const save = vi.spyOn(useStores().content.writer, 'save')
    readInProcess(async (request) => {
      await testRows().update('spaceMembers', { role: 'viewer' }, { userId: 3 })
      return answerTo(request)
    })
    await expect(publish()).rejects.toMatchObject({ statusCode: 404 })
    expect(save).not.toHaveBeenCalled()
    save.mockRestore()
  })

  it('refuses a deck frozen while the server reads its text', async () => {
    await publish()
    const version = await useDbContent().publishedVersion('deck')
    await saveDraft(editor({ params: { slug: 'deck' }, body: { raw: `${RAW}\nMore\n` } }))
    readInProcess(async (request) => {
      await testRows().update('decks', { lifecycle: 'frozen' }, { slug: 'deck' })
      return answerTo(request)
    })
    await expect(publish()).rejects.toMatchObject({ statusCode: 403 })
    expect(await useDbContent().publishedVersion('deck')).toBe(version)
  })

  it('refuses a deck sent to the trash while the server reads its text', async () => {
    readInProcess(async (request) => {
      await testRows().update('decks', { deletedAt: new Date() }, { slug: 'deck' })
      return answerTo(request)
    })
    await expect(publish()).rejects.toMatchObject({ statusCode: 404 })
    expect(await testRows().select('deckVersions', { deckSlug: 'deck' })).toEqual([])
  })

  it('refuses a value of another form (400) without publishing', async () => {
    for (const malformed of [42, '', (await textDigest(RAW)).toUpperCase()])
      await expect(publish({ expectedPublished: malformed })).rejects.toMatchObject({ statusCode: 400, statusMessage: 'expectedPublished must be null or the SHA-256 of the published text, in lowercase hexadecimal' })
    expect(await published()).toBeUndefined()
  })
})

describe('a draft that holds an error (docs/decisions/0020)', () => {
  const draft = (raw: string) => saveDraft(editor({ params: { slug: 'deck' }, body: { raw } }))

  it('refuses to publish it (400), lists each error by its code and place, and writes no version', async () => {
    await draft('---\ntitle: Deck\n---\n\n## Slide\n\n::Columns\nText\n')
    await expect(publish()).rejects.toMatchObject({
      statusCode: 400,
      data: { problems: [{ code: 'unclosed', line: 7, column: 0 }] },
    })
    expect(await published()).toBeUndefined()
  })

  it('refuses a deck that the server cannot read (400), and writes no version', async () => {
    await draft(`${RAW}\n${'- a\n'.repeat(20_000)}`)
    await expect(publish()).rejects.toMatchObject({ statusCode: 400, data: { problems: [{ code: 'deck-too-heavy', line: 1, column: 0 }] } })
    expect(await published()).toBeUndefined()
  })

  it('keeps apart a text whose reading fails for another reason', async () => {
    readInProcess(async ({ id }) => ({ id, unreadable: 'an alias', tooHeavy: false }))
    await expect(publish()).rejects.toMatchObject({ statusCode: 400, data: { problems: [{ code: 'malformed', line: 1, column: 0 }] } })
    const page = readPage(editor({}), RAW, { slug: 'deck', draft: false })
    await expect(page).rejects.toMatchObject({ statusCode: 422 })
    await expect(page).rejects.not.toHaveProperty('data')
  })

  it('refuses it after the check of the digest, which answers first', async () => {
    await draft('# no frontmatter\n')
    await expect(publish({ digest: await textDigest('# Other') })).rejects.toMatchObject({ statusCode: 409 })
    await expect(publish()).rejects.toMatchObject({ statusCode: 400, data: { problems: [expect.objectContaining({ code: 'frontmatter' })] } })
  })

  it('publishes a draft that holds warnings and infos alone', async () => {
    const raw = '---\ntitle: Deck\ntheme: elsewhere\n---\n\n::Unknown\nText\n::\n'
    await draft(raw)
    await expect(publish()).resolves.toMatchObject({ ok: true })
    expect(await published()).toBe(raw)
  })
})
