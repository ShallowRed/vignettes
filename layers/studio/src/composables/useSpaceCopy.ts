import type { AccountSpace } from '#shared/access'
import type { PresentationListItem } from '#shared/presentations'
import type { Project } from '#shared/projects'
import { isPrivileged } from '#shared/access'
import SpaceCopyModal from '../components/SpaceCopyModal.vue'

/** What a person copies to another space: a deck, or a folder with its subfolders and its decks. */
export interface SpaceCopySource {
  slug: string
  title: string
  /** The number of decks of a folder. */
  decks?: number
}

/** Copy a deck or a folder to another open space where the person creates decks; `targets` is empty without one. */
export function useSpaceCopy() {
  const { space, spaces } = useAppSession()
  const overlay = useOverlay()

  const targets = computed<AccountSpace[]>(() => spaces.value.filter(target =>
    target.id !== space.value?.id && !target.invited && !target.suspended && !target.closingUntil && isPrivileged(target.role)))

  function open(source: SpaceCopySource) {
    overlay.create(SpaceCopyModal, { destroyOnClose: true }).open({ source, targets: targets.value })
  }

  return {
    targets,
    copyDeck: (item: PresentationListItem) => open({ slug: item.slug, title: item.title }),
    copyFolder: (project: Project, decks: number) => open({ slug: project.slug, title: project.title ?? project.slug, decks }),
  }
}
