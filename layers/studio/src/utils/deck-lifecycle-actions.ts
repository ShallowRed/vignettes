import type { PresentationListItem } from '#shared/presentations'
import type { Translate } from '@vignettes/editor/editor-reference'
import { SPACE_PRIVATE_REFUSAL } from '#shared/presentations'
import { weightLabel } from '#shared/spaces'
import { DECK_LIMIT_REFUSAL, FOLDER_LIMIT_REFUSAL, TEXT_LIMIT_REFUSAL, TEXT_VOLUME_REFUSAL } from '@vignettes/core/deck'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'
import { refusalData, requestErrorMessage } from './request-error'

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
  const reason = refusalData(error)?.reason
  if ((LIFECYCLE_REFUSALS as readonly unknown[]).includes(reason))
    return t(`catalog.lifecycle.refusals.${reason}`)
  return requestErrorMessage(error, fallback)
}

/** The message of the settings of a deck that the server refuses to save: the sentence of its reason, or its own message. */
export function settingsRefusalMessage(error: unknown, fallback: string, t: Translate): string {
  return refusalData(error)?.reason === SPACE_PRIVATE_REFUSAL
    ? t('deck.meta.spacePrivate')
    : lifecycleRefusalMessage(error, fallback, t)
}

/** The message of a deck or a folder that the server refuses to add: the limit of the space, or its own message. */
export function creationRefusalMessage(error: unknown, fallback: string, t: Translate, locale: string): string {
  const refusal = refusalData(error)
  if (refusal?.reason === DECK_LIMIT_REFUSAL)
    return t('catalog.form.deckLimit', { limit: refusal.limit })
  if (refusal?.reason === FOLDER_LIMIT_REFUSAL)
    return t('catalog.form.folderLimit', { limit: refusal.limit })
  return textLimitMessage(error, t, locale) ?? requestErrorMessage(error, fallback)
}

/** The message of a space whose texts reach their limit; undefined for another refusal. */
function textLimitMessage(error: unknown, t: Translate, locale: string): string | undefined {
  const refusal = refusalData(error)
  return refusal?.reason === TEXT_LIMIT_REFUSAL ? t('catalog.form.textLimit', { limit: weightLabel(Number(refusal.limit), locale) }) : undefined
}

/** The message of a text that the server refuses to write: the volume the account wrote, the limit of the space, or its own message. `unsaved` when this page alone holds the text. */
export function textRefusalMessage(error: unknown, fallback: string, t: Translate, locale: string, { unsaved = false } = {}): string {
  return refusalData(error)?.reason === TEXT_VOLUME_REFUSAL
    ? t(unsaved ? 'editor.save.tooMuchTextUnsaved' : 'editor.save.tooMuchText')
    : textLimitMessage(error, t, locale) ?? requestErrorMessage(error, fallback)
}
