/**
 * Who published a version, edited a draft or shared a deck. The database keeps
 * the login, which the history shows, beside the id of the account, which finds
 * the rows of a person again whatever login it had when it wrote them.
 */

/** The names written for a script or a token, which no account answers for, even one that has such a login. */
export const TECHNICAL_AUTHORS = ['content-import', 'content-pull', 'content-push', 'content-token', 'freeze', 'recette', 'unknown'] as const
export type TechnicalAuthor = typeof TECHNICAL_AUTHORS[number]

export interface AccountAuthor {
  id: number
  login: string
}

export type Author = TechnicalAuthor | AccountAuthor

export function isTechnicalAuthor(name: string | undefined): name is TechnicalAuthor {
  return TECHNICAL_AUTHORS.includes(name as TechnicalAuthor)
}

/** The author a request writes as: its account, or the token that has none. */
export function authorOf({ id, login }: { id?: number, login?: string }): Author {
  if (id !== undefined && login !== undefined)
    return { id, login }
  return isTechnicalAuthor(login) ? login : 'unknown'
}

/** The author as two columns keep it. */
export function storedAuthor(author: Author): { login: string, id: number | null } {
  return typeof author === 'string' ? { login: author, id: null } : author
}

/** The login a column kept; null once the account is removed, which empties it. */
export function readAuthor(login: string): string | null {
  return login === '' ? null : login
}

/** The authors as a snapshot keeps them, empty for an account outside `accounts`, the ones that still exist. */
export function storedAuthors(authors: Author[], accounts: { id: number }[]): { authors: string[], authorIds: (number | null)[] } {
  const known = new Set(accounts.map(account => account.id))
  const stored = authors.map(storedAuthor).map(author => author.id === null || known.has(author.id) ? author : { login: '', id: null })
  return { authors: stored.map(author => author.login), authorIds: stored.map(author => author.id) }
}

/**
 * The authors of a snapshot once an account is removed: its entries stay, empty,
 * so the history still tells that someone else edited. An entry without an id
 * comes from a server before the ids: its login tells whose it is.
 */
export function withoutAuthor({ authors, authorIds }: { authors: string[], authorIds: (number | null)[] | null }, account: AccountAuthor): { authors: string[], authorIds: (number | null)[] } {
  const ids = authors.map((_, i) => authorIds?.[i] ?? null)
  const removed = authors.map((login, i) => ids[i] === null ? login === account.login && !isTechnicalAuthor(login) : ids[i] === account.id)
  return {
    authors: authors.map((login, i) => removed[i] ? '' : login),
    authorIds: ids.map((id, i) => removed[i] ? null : id),
  }
}
