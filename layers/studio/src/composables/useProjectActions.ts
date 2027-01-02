import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * The owner's menu of a folder: edit it, manage its access, delete it. The folder
 * cards of the home page and the folder page show it. A subfolder has no access of
 * its own: its grants are those of its top-level folder, so it passes no `manageAccess`.
 */
export function useProjectActions() {
  const { t } = useI18n()

  return (on: { edit: () => void, manageAccess?: () => void, copy?: () => void, remove: () => void }): DropdownMenuItem[][] => [
    [
      { label: t('catalog.folders.edit'), icon: 'i-lucide-pencil', onSelect: on.edit },
      ...(on.manageAccess ? [{ label: t('catalog.folders.manageAccess'), icon: 'i-lucide-users', onSelect: on.manageAccess }] : []),
    ],
    ...(on.copy ? [[{ label: t('space.copy.menu'), icon: 'i-lucide-copy', onSelect: on.copy }]] : []),
    [
      { label: t('catalog.folders.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: on.remove },
    ],
  ]
}
