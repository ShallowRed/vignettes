import type { PublicationStatus } from '../access/status'

/**
 * Trash (corbeille) wire contracts, shared by `GET /api/admin/trash` and the
 * client. A trashed folder carries its subtree: the decks and subfolders trashed
 * with it are restored and purged with it, so `decks` here lists only the trashed
 * decks whose folder is live, and `projects` only the folders whose parent is.
 */

/** A trashed folder whose parent, if any, is live, with what it restores and purges. */
export interface TrashedProjectSummary {
  slug: string
  title: string
  color?: string | null
  /** The trashed decks of its subtree. */
  deckCount: number
  /** The trashed subfolders of a top-level folder, each with its own trashed decks. */
  subfolders?: { slug: string, title: string, deckCount: number }[]
}

/** A trashed deck whose folder is live, or that has no folder. */
export interface TrashedDeckSummary {
  slug: string
  title: string
  project?: string
  status: PublicationStatus
}

/** The full corbeille listing. */
export interface TrashListing {
  projects: TrashedProjectSummary[]
  decks: TrashedDeckSummary[]
}

/** What a restore/purge acts on. */
export interface TrashTarget {
  kind: 'project' | 'deck'
  slug: string
}
