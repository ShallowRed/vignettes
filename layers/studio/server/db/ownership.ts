/** Who a table belongs to: the instance, or each space its rows name. */
export type TableOwner = 'instance' | 'space'

/**
 * Every table of both schemas, by its name in the schema modules, with its
 * owner, each after the tables its foreign keys name.
 */
export const TABLE_OWNERS = [
  { table: 'spaces', owner: 'instance' },
  { table: 'spaceNames', owner: 'instance' },
  { table: 'users', owner: 'instance' },
  { table: 'spaceMembers', owner: 'space' },
  { table: 'projects', owner: 'space' },
  { table: 'decks', owner: 'space' },
  { table: 'deckVersions', owner: 'space' },
  { table: 'commentThreads', owner: 'space' },
  { table: 'commentMessages', owner: 'space' },
  { table: 'deckDraftSnapshots', owner: 'space' },
  { table: 'deckDrafts', owner: 'space' },
  { table: 'deckAliases', owner: 'space' },
  { table: 'deckPermissions', owner: 'space' },
  { table: 'projectPermissions', owner: 'space' },
  { table: 'deckMedia', owner: 'space' },
  { table: 'spaceMedia', owner: 'space' },
  { table: 'personalTokens', owner: 'instance' },
  { table: 'dataMigrations', owner: 'space' },
] as const satisfies readonly { table: string, owner: TableOwner }[]
