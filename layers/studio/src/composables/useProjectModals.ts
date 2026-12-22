import type { PresentationListItem } from '#shared/presentations'
import type { Project } from '#shared/projects'
import type { Ref } from 'vue'
import { buildSubfolders, subtreeDeckCount } from '#shared/presentations'

/**
 * The modals that manage a folder, shared by the home page and the page of a
 * folder: one selected folder plus an open flag per action. The folder and the
 * counts its trash modal shows are kept from the opening: a new address or the
 * trash changes the catalog while the modal still waits for the server.
 */
export function useProjectModals(presentations: Ref<PresentationListItem[]>, projects: Ref<Project[]>) {
  const projectTarget = ref(null) as Ref<Project & { title: string } | null>
  const projectDeckCount = ref(0)
  const projectSubfolderCount = ref(0)
  const editProjectOpen = ref(false)
  const accessProjectOpen = ref(false)
  const deleteProjectOpen = ref(false)

  /** A folder without a title goes by its path, as in the lists. */
  function target(project: Project) {
    projectTarget.value = { ...project, title: project.title ?? project.slug }
  }
  function openProjectEdit(project: Project) {
    target(project)
    editProjectOpen.value = true
  }
  function openProjectAccess(project: Project) {
    target(project)
    accessProjectOpen.value = true
  }
  function openProjectDelete(project: Project) {
    target(project)
    projectDeckCount.value = subtreeDeckCount(presentations.value, project.slug)
    projectSubfolderCount.value = buildSubfolders(project.slug, presentations.value, projects.value).length
    deleteProjectOpen.value = true
  }

  return { projectTarget, projectDeckCount, projectSubfolderCount, editProjectOpen, accessProjectOpen, deleteProjectOpen, openProjectEdit, openProjectAccess, openProjectDelete }
}
