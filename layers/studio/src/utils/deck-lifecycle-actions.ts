import type { PresentationListItem } from '#shared/presentations'
import type { Translate } from '@vignettes/editor/editor-reference'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'
import { requestErrorMessage } from './request-error'

export type LifecycleAction = 'freeze' | 'archive' | 'unfreeze'

export const LIFECYCLE_ICONS: Record<LifecycleAction, string> = {
  freeze: 'i-lucide-snowflake',
  archive: 'i-lucide-archive',
  unfreeze: 'i-lucide-pencil-line',
}

/**
 * The lifecycle actions the menu of a deck shows to an account that manages
 * the catalog (`admin`, the privileged roles): freezing needs an alias, since
 * `/p/<alias>` is the address that serves the bundle. The server checks the
 * bundle itself and refuses with its reason.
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

/**
 * The message of a failed lifecycle request: a refusal whose `data.reason` is a
 * code of `LIFECYCLE_REFUSALS` reads as its sentence in the interface language,
 * any other failure as the server's own message.
 */
export function lifecycleRefusalMessage(error: unknown, fallback: string, t: Translate): string {
  const reason = (error as { data?: { data?: { reason?: unknown } } } | null)?.data?.data?.reason
  if ((LIFECYCLE_REFUSALS as readonly unknown[]).includes(reason))
    return t(`catalog.lifecycle.refusals.${reason}`)
  return requestErrorMessage(error, fallback)
}
