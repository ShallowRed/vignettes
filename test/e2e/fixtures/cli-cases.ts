// The cases of test/e2e/cli.e2e.ts, each with its own token so that the relay
// counts the requests of one case, and the account the token belongs to:
// `collaborator`, of the role viewer with an editor grant on the folder `cli`,
// or `owner`, which plays someone else on the same decks. Read by the seed
// script and by the test; loading it writes nothing.

export type CliAccount = 'owner' | 'collaborator'

export const CLI_CASES = {
  'create': 'collaborator',
  'check-error': 'collaborator',
  'dry-run': 'collaborator',
  'resume': 'collaborator',
  'digest-unchecked': 'collaborator',
  'upload-resume': 'collaborator',
  'same-image': 'collaborator',
  'force': 'collaborator',
  'conflict': 'collaborator',
  'live-session': 'collaborator',
  'identical': 'collaborator',
  'pull': 'collaborator',
  'state': 'collaborator',
  'images': 'collaborator',
  'list': 'collaborator',
  'stories': 'collaborator',
  'folders': 'collaborator',
  'create-folder': 'owner',
  'freeze': 'owner',
  'set': 'owner',
  'set-forbidden': 'collaborator',
  'spaces': 'owner',
  'owner': 'owner',
} as const satisfies Record<string, CliAccount>

export type CliCase = keyof typeof CLI_CASES

/** The folder of the decks the collaborator creates. */
export const CLI_FOLDER = 'cli'

/** The accounts of the seed, by their fixed id. */
export const CLI_ACCOUNTS: Record<CliAccount, { id: number, login: string, role: 'owner' | 'viewer' }> = {
  owner: { id: 920_000_001, login: 'cli-owner', role: 'owner' },
  collaborator: { id: 920_000_002, login: 'cli-collaborator', role: 'viewer' },
}

/** Two accounts the seed creates in no space, for `spaces.e2e.ts`: the owner of a suspended space, and a suspended account. */
export const SUSPENSIONS = {
  reason: 'Une présentation imitait une page de connexion.',
  spaceOwner: { id: 920_000_003, login: 'owner-of-suspended' },
  account: { id: 920_000_004, login: 'suspended-account' },
} as const

/** The accounts the seed creates in no space, with a verified address, for `spaces.e2e.ts`: one for each attempt of the test that creates a space. */
export const CREATORS = [
  { id: 920_000_005, login: 'first-creator' },
  { id: 920_000_006, login: 'second-creator' },
] as const

/** The accounts the seed creates in no space, for the test of `spaces.e2e.ts` that invites a person: one for each attempt. */
export const GUESTS = [
  { id: 920_000_007, login: 'first-guest' },
  { id: 920_000_008, login: 'second-guest' },
] as const

/** The accounts the seed creates in no space, with a verified address, for the test of `spaces.e2e.ts` that closes a space and an account: one for each attempt. */
export const LEAVERS = [
  { id: 920_000_009, login: 'first-leaver' },
  { id: 920_000_010, login: 'second-leaver' },
] as const

/** The account the seed creates in no space, for the same test: it joins the team of the person, then leaves it. */
export const TEAMMATE = { id: 920_000_011, login: 'teammate' }

/** The file the seed writes the secrets in, beside the database. */
export const tokensFile = (database: string) => `${database}.cli-tokens.json`

/** What the seed writes in the file of the tokens, for each case. */
export interface SeededToken {
  account: CliAccount
  secret: string
}
