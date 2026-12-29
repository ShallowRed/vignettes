import { beforeAll, describe, expect, it } from 'vitest'
import { ADAPTERS, useAdapter } from './helpers/adapters'

// The `decks` table of a deployed database holds the column `unlisted` until a
// migration drops it. The adapters name no such column, so they read and write
// a table without it, as the instances do once the migration has run.
describe.each(ADAPTERS)('the decks of a table without the column unlisted ($name)', (adapter) => {
  const db = useAdapter(adapter)
  beforeAll(() => db.execute('ALTER TABLE decks DROP COLUMN unlisted'), adapter.setupTimeout)

  it('creates, reads and lists decks through the adapters', async () => {
    const { stores } = db
    await stores.content.writer.save({ slug: 'talk', raw: '---\ntitle: Talk\nstatus: public\nunlisted: true\n---\n\n# Talk\n', actor: 'unknown', accessFromText: true })
    await stores.deckMeta.update('notes', { title: 'Notes', status: 'private', alias: 'notes' })
    await stores.archive.apply([{ kind: 'deck', slug: 'pulled', axes: { title: 'Pulled', status: 'public' } }], { by: 'unknown', at: new Date() })

    expect(await stores.deckMeta.get('talk')).toMatchObject({ title: 'Talk', status: 'public', managed: true, published: true })
    expect((await stores.deckMeta.listManaged()).map(deck => deck.slug).sort()).toEqual(['notes', 'pulled', 'talk'])
    expect((await stores.archive.decks()).map(deck => deck.slug).sort()).toEqual(['notes', 'pulled', 'talk'])
    expect((await stores.deckDirectory.list()).map(deck => deck.slug)).toEqual(['notes'])
    expect(await stores.content.source.load('talk')).toMatchObject({ raw: expect.stringContaining('# Talk') })
  })
})
