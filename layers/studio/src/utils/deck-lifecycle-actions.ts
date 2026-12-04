import type { PresentationListItem } from '#shared/presentations'

export type LifecycleAction = 'freeze' | 'archive' | 'unfreeze'

export const LIFECYCLE_ICONS: Record<LifecycleAction, string> = {
  freeze: 'i-lucide-snowflake',
  archive: 'i-lucide-archive',
  unfreeze: 'i-lucide-pencil-line',
}

/**
 * The lifecycle actions the menu of a deck shows to an account that manages
 * the catalog (`admin`, the privileged roles): freezing needs an alias, since `/p/<alias>` is the address that serves the
 * bundle. The server checks the bundle itself and refuses with its reason.
 */
export function lifecycleActions(deck: Pick<PresentationListItem, 'lifecycle' | 'alias'>, admin: boolean): LifecycleAction[] {
  if (!admin)
    return []
  switch (deck.lifecycle ?? 'live') {
    case 'live':
      return deck.alias ? ['freeze', 'archive'] : []
    case 'frozen':
      return ['archive', 'unfreeze']
    case 'archived':
      return ['unfreeze']
  }
}
