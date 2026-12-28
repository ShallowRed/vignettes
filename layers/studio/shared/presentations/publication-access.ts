import { ACCESS_KEYS, resolveDeckStatus, splitFrontmatter } from '@vignettes/core/deck'

/** The access of a deck that an owner or an editor opens: private, without a password. */
export const PRIVATE_ACCESS = { status: 'private', accessPasswordHash: null } as const

/** The access axes of a deck row, as its columns hold them: who opens the deck and its folder. */
export interface AccessAxes {
  status: string
  accessPasswordHash: string | null
  project: string | null
}

/** The deck row a publication reads before it writes. */
export interface PublicationRow extends AccessAxes {
  managed: boolean
  publishedVersionId: number | null
}

export interface PublicationAccessOptions {
  /** The publisher may set the access of a row that is not managed from its text: a global role or the content token. */
  accessFromText: boolean
  /** The text of the published version of the row, when {@link readsPublishedText} asks for it. */
  publishedRaw?: string | null
  /** Whether the space of the deck publishes (`Space.publishes`). */
  publishes: boolean
}

/**
 * Whether {@link publicationAccess} needs the text of the published version:
 * for a row that is not managed, has a published version, and whose publisher
 * may not set its access from the text.
 */
export function readsPublishedText(current: PublicationRow | undefined, { accessFromText }: Pick<PublicationAccessOptions, 'accessFromText'>): current is PublicationRow & { publishedVersionId: number } {
  return !accessFromText && current !== undefined && !current.managed && current.publishedVersionId !== null
}

/**
 * The access axes a publication of `raw` gives a deck row. A managed row is the
 * truth for its access, so a stale `status` or `project` in the text neither
 * reopens a closed deck nor undoes a move of its folder. A row that is not
 * managed takes the axes of the text when its publisher may set them. For any
 * other publisher the text sets none: the deck keeps the status and the password
 * that `gateOptionsOf` serves before the publication, those of its published
 * text, and the folder of its row; a deck without a published
 * version, or without a row, turns private. In a space that does not publish,
 * every publication leaves its deck private.
 */
export function publicationAccess(current: PublicationRow | undefined, raw: string, options: PublicationAccessOptions): AccessAxes {
  const axes = axesOf(current, raw, options)
  return options.publishes ? axes : { ...axes, ...PRIVATE_ACCESS }
}

/** The axes of {@link publicationAccess} in a space that publishes. */
function axesOf(current: PublicationRow | undefined, raw: string, { accessFromText, publishedRaw }: PublicationAccessOptions): AccessAxes {
  if (current?.managed)
    return { status: current.status, accessPasswordHash: current.accessPasswordHash, project: current.project }
  if (accessFromText) {
    const meta = splitFrontmatter(raw).data as Record<string, unknown>
    return {
      status: resolveDeckStatus(raw),
      accessPasswordHash: (meta[ACCESS_KEYS.password] as string) ?? null,
      project: (meta.project as string) ?? null,
    }
  }
  if (readsPublishedText(current, { accessFromText })) {
    const published = publishedRaw ?? ''
    return {
      status: resolveDeckStatus(published),
      accessPasswordHash: (splitFrontmatter(published).data[ACCESS_KEYS.password] as string) ?? null,
      project: current.project,
    }
  }
  return { ...PRIVATE_ACCESS, project: current?.project ?? null }
}

/**
 * Whether a publication of `raw` keeps private a deck whose text asks for
 * another status, because its space does not publish.
 */
export function keptPrivate(raw: string, publishes: boolean): boolean {
  return !publishes && resolveDeckStatus(raw) !== 'private'
}

/**
 * The access of a copy of `source`: the access of the source for an account
 * of a global role, and a private copy without a password for another, as a
 * deck it publishes first (decision 0023).
 */
export function copyAccess<Status extends string>(source: Omit<AccessAxes, 'project' | 'status'> & { status: Status }, keepsSourceAccess: boolean): Omit<AccessAxes, 'project' | 'status'> & { status: Status | 'private' } {
  return keepsSourceAccess
    ? { status: source.status, accessPasswordHash: source.accessPasswordHash }
    : { ...PRIVATE_ACCESS }
}
