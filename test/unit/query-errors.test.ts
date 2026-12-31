import { inspect } from 'node:util'
import { describe, expect, it } from 'vitest'
import { withoutValues } from '../../layers/studio/server/db/postgres/query-errors'
import { ADAPTERS, seedUser, useAdapter } from './helpers/adapters'

const SECRET = 'a private sentence'

describe('the error of a query (PostgreSQL)', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
  const failure = async (work: Promise<unknown>) => await work.then(() => null, error => error) as Error

  it('is a 400 for a null character, and carries no value of the query', async () => {
    const error = await failure(db.stores.deckMeta.update('deck', { title: `${SECRET}\0` }))
    expect(error).toMatchObject({ name: 'NullCharacterError', statusCode: 400 })
    expect(inspect(error)).not.toContain(SECRET)
  })

  it('names the query and the constraint without the values, for the stores of a space and of the instance', async () => {
    await seedUser(db.rows, 1, 'ann')
    const inSpace = await failure(db.stores.deckGrants.set('deck', 404, 'editor', SECRET as 'unknown'))
    const inInstance = await failure(db.instance.accounts.upsertOnLogin({ id: 2, login: 'ann', name: SECRET }))
    for (const error of [inSpace, inInstance]) {
      expect(error.message).toMatch(/^Failed query: insert into/)
      expect(error.cause).toMatchObject({ code: expect.stringMatching(/^23/), constraint: expect.any(String) })
      expect(inspect(error, { depth: null, showHidden: true })).not.toContain(SECRET)
    }
    expect(inspect(inInstance)).not.toContain('(ann)')
    expect(inInstance.stack).toContain('account-store')
  })

  it('hides the value that the database quotes in its message', async () => {
    const error = await failure(db.stores.versionHistory.load('deck', SECRET as unknown as number))
    expect(error).toMatchObject({ message: expect.stringMatching(/^Failed query: select/), cause: { code: '22P02', message: 'The database refuses a value' } })
    expect(inspect(error, { depth: null, showHidden: true })).not.toContain(SECRET)
  })

  it('leaves any other error as it is', () => {
    const error = new Error(SECRET)
    expect(withoutValues(error)).toBe(error)
    expect(error.message).toBe(SECRET)
  })
})
