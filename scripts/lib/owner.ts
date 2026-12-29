import type { Database } from '../../layers/studio/server/db/open.ts'
import type { ProviderHandle } from '../../layers/studio/shared/access/handles.ts'
import type { Account } from '../../layers/studio/shared/access/users.ts'
import { ProviderHandleSchema } from '../../layers/studio/shared/access/handles.ts'
import { Refusal } from './database.ts'

/** The person that `github:<username>` or `google:<email>` names; undefined for any other text. */
export function readHandle(text = ''): ProviderHandle | undefined {
  const [provider, ...handle] = text.split(':')
  return ProviderHandleSchema.safeParse({ provider, handle: handle.join(':') }).data
}

/** The account of a person to name owner, invited when it never logged in; refuses a closed one, which would leave a space without an open owner. */
export async function inviteOwner({ instance: { accounts } }: Database, person: ProviderHandle): Promise<Account> {
  const owner = await accounts.invite(person)
  const account = await accounts.getAccount(owner.id)
  if (account?.suspension || account?.closing)
    throw new Refusal(`Le compte ${owner.id} (${owner.login}) est ${account.suspension ? 'suspendu' : 'supprimé'} : il ne peut pas ouvrir l'espace.`)
  return owner
}
