import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const ADAPTERS = ['postgres', 'sqlite']

/** The files of an adapter that open, describe or copy the whole database. */
const NOT_STORES = ['index.ts', 'schema.ts', 'copy-from-sqlite.ts', 'pglite-lock.ts']

/** The stores of the instance (`InstanceStores`): the spaces, the accounts, their tokens and the end of the closed ones. */
const INSTANCE_STORES = ['space-store.ts', 'account-store.ts', 'token-store.ts', 'purge-store.ts']

/** The files that read the accounts a row of the space names. */
const JOIN_ACCOUNTS = ['member-store.ts', 'owners.ts', 'permission-store.ts', 'project-permission-store.ts', 'comment-store.ts', 'shown-login.ts', 'snapshot-store.ts']

const SCHEMA_IMPORT = /import\s*(?:type\s*)?(\*\s*as\s+\w+|\{[^}]*\})\s*from\s*'\.\/schema(?:\.ts)?'/g

/** The local name of each table a file imports from the schema of its adapter, by table. */
function schemaImports(source: string): { names: Map<string, string>, namespace: boolean } {
  const names = new Map<string, string>()
  let namespace = false
  for (const [, clause] of source.matchAll(SCHEMA_IMPORT)) {
    if (clause!.startsWith('*')) {
      namespace = true
      continue
    }
    for (const specifier of clause!.slice(1, -1).split(',').map(part => part.trim()).filter(Boolean)) {
      const [imported, local = imported] = specifier.replace(/^type\s+/, '').split(/\s+as\s+/)
      names.set(imported!, local!)
    }
  }
  return { names, namespace }
}

const adapterDir = (adapter: string) => new URL(`../../layers/studio/server/db/${adapter}/`, import.meta.url)

it.each(ADAPTERS)('lists the stores of the instance that the %s adapter holds', (adapter) => {
  expect(readdirSync(adapterDir(adapter))).toEqual(expect.arrayContaining(INSTANCE_STORES))
})

const stores = ADAPTERS.flatMap((adapter) => {
  const dir = adapterDir(adapter)
  return readdirSync(dir)
    .filter(file => file.endsWith('.ts') && !NOT_STORES.includes(file) && !INSTANCE_STORES.includes(file))
    .map(file => ({ path: `${adapter}/${file}`, file, source: readFileSync(new URL(file, dir), 'utf8') }))
})

describe.each(stores)('the store of a space $path', ({ file, source }) => {
  const { names, namespace } = schemaImports(source)

  it('imports the tables it reads by name', () => {
    expect(namespace).toBe(false)
  })

  it('reaches no personal token', () => {
    expect(names.has('personalTokens')).toBe(false)
  })

  it('reaches no account or token through the relational queries', () => {
    expect(source).not.toMatch(/\.query\.(?:users|personalTokens)\b/)
  })

  it('writes no account', () => {
    const accounts = names.get('users') ?? 'users'
    expect(source).not.toMatch(new RegExp(`\\.(?:insert|update|delete)\\(\\s*${accounts}\\s*\\)`))
  })

  if (!JOIN_ACCOUNTS.includes(file)) {
    it('reads no account', () => {
      expect(names.has('users')).toBe(false)
    })
  }
})
