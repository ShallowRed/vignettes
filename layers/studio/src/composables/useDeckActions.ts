import type { PresentationListItem } from '#shared/presentations'
import type { DropdownMenuItem } from '@nuxt/ui'
import { isFrozen } from '#shared/presentations'
import { FIRST_SPACE } from '#shared/spaces'
import DeckLifecycleModal from '../components/DeckLifecycleModal.vue'
import { LIFECYCLE_ICONS, lifecycleActions } from '../utils/deck-lifecycle-actions'
import { useAppSession } from './useAppSession'
import { useDeckDownload } from './useDeckDownload'
import { useSpaceCopy } from './useSpaceCopy'

/** The events of a deck's menu, which the catalog page handles. */
export interface DeckActionEvents {
  (event: 'editMeta', deck: PresentationListItem): void
  (event: 'share', deck: PresentationListItem): void
  (event: 'duplicate', deck: PresentationListItem, mode: 'variant' | 'edition'): void
  (event: 'remove', deck: PresentationListItem): void
}

/**
 * The entries of a deck's menu, in groups that the catalog card and the
 * management table arrange. `admin` adds the management entries (privileged
 * roles); editing a frozen deck, copying it and moving it to the trash wait for
 * its unfreeze. The share entry follows the deck's own `canShare`, and the draft
 * download its `canEdit`. `lifecycle` holds the freeze, the archiving and the
 * unfreeze, which `lifecycleActions` chooses and a confirmation opens; it is
 * empty outside the first space, where the server freezes no deck.
 */
export function useDeckActions(emit: DeckActionEvents) {
  const { t } = useI18n()
  const overlay = useOverlay()
  const { space } = useAppSession()
  const freezes = computed(() => !space.value || space.value.id === FIRST_SPACE)

  const { targets: copyTargets, copyDeck } = useSpaceCopy()
  const { downloadPublished, downloadDraft } = useDeckDownload()

  function deckActions(item: PresentationListItem, admin: boolean) {
    const manages = admin && !isFrozen(item)
    return {
      manage: [
        ...(manages
          ? [{ label: t('common.actions.edit'), icon: 'i-lucide-pencil', to: `/edit/${item.slug}` }]
          : []),
        ...(admin
          ? [{ label: t('catalog.deck.metadata'), icon: 'i-lucide-settings-2', onSelect: () => emit('editMeta', item) }]
          : []),
        ...(item.canShare
          ? [{ label: t('catalog.deck.share'), icon: 'i-lucide-users', onSelect: () => emit('share', item) }]
          : []),
      ] satisfies DropdownMenuItem[],
      downloads: [
        ...(item.published !== false
          ? [{ label: t('catalog.deck.downloadPublished'), icon: 'i-lucide-file-down', onSelect: () => downloadPublished(item.slug) }]
          : []),
        ...(item.canEdit
          ? [{ label: t('catalog.deck.downloadDraft'), icon: 'i-lucide-file-pen-line', onSelect: () => downloadDraft(item.slug) }]
          : []),
      ] satisfies DropdownMenuItem[],
      family: [
        ...(manages
          ? [
              { label: t('catalog.deck.createVariant'), icon: 'i-lucide-languages', onSelect: () => emit('duplicate', item, 'variant') },
              { label: t('catalog.deck.newEdition'), icon: 'i-lucide-copy-plus', onSelect: () => emit('duplicate', item, 'edition') },
            ]
          : []),
        ...(admin && copyTargets.value.length > 0
          ? [{ label: t('space.copy.menu'), icon: 'i-lucide-copy', onSelect: () => copyDeck(item) }]
          : []),
      ] satisfies DropdownMenuItem[],
      lifecycle: lifecycleActions(item, admin && freezes.value).map(action => ({
        label: t(`catalog.lifecycle.${action}.menu`),
        icon: LIFECYCLE_ICONS[action],
        onSelect: () => overlay.create(DeckLifecycleModal, { destroyOnClose: true }).open({ item, action }),
      })) satisfies DropdownMenuItem[],
      trash: manages
        ? [{ label: t('catalog.deck.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => emit('remove', item) }]
        : [],
    } satisfies Record<string, DropdownMenuItem[]>
  }

  return { deckActions }
}
