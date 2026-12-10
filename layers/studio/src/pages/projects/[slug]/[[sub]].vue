<script setup lang="ts">
import type { PresentationListItem } from '#shared/presentations'
import type { Project } from '#shared/projects'
import { loginHref, mayEdit } from '#shared/access'
import { buildFolderContents, buildSubfolders, subtreeDeckCount, UNGROUPED_FOLDER_SLUG, UNGROUPED_PROJECT } from '#shared/presentations'
import { joinFolderPath } from '@vignettes/core/deck'
import { useAppSession } from '../../../composables/useAppSession'
import { useCatalog } from '../../../composables/useCatalog'
import { useModalTarget } from '../../../composables/useModalTarget'
import { useProjectActions } from '../../../composables/useProjectActions'
import { projectColorStyle } from '../../../utils/project-colors'

definePageMeta({ layout: false })

// A project folder's contents: its subfolders, then the decks filed directly in
// it, reached from the folder grid via the stable /projects/<slug> route; a
// subfolder at /projects/<slug>/<sub>; the decks without a project at the
// reserved slug.
const { t } = useI18n()
const route = useRoute()
const routeSlug = computed(() => route.params.slug as string)
const routeSub = computed(() => (route.params.sub as string | undefined) || undefined)
const folderPath = computed(() => routeSub.value ? joinFolderPath(routeSlug.value, routeSub.value) : routeSlug.value)
const isUngrouped = computed(() => !routeSub.value && routeSlug.value === UNGROUPED_FOLDER_SLUG)
const projectKey = computed(() => isUngrouped.value ? UNGROUPED_PROJECT : folderPath.value)

const { privileged, role, loggedIn, owner: isOwner } = useAppSession()

// Shared catalog state (decks + folders) on Pinia Colada, same cache the home
// reads. Mutating a folder here invalidates those queries, so the home grid
// updates too: no stale folder, no manual refresh threading.
const {
  presentations,
  presentationsStatus: status,
  presentationsError: error,
  projects,
  refreshAll,
} = useCatalog()

const projectTitle = computed(() =>
  isUngrouped.value
    ? t('catalog.project.ungroupedTitle')
    : (projects.value.find(p => p.slug === folderPath.value)?.title ?? routeSub.value ?? routeSlug.value))

// Most recently changed first: the deck someone is working on is at the top.
const decks = computed(() =>
  presentations.value
    .filter(d => (d.project ?? UNGROUPED_PROJECT) === projectKey.value)
    .toSorted((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)))

const contents = computed(() => buildFolderContents(decks.value))
const titleOf = (slug: string) => decks.value.find(d => d.slug === slug)?.title ?? slug

// A top-level folder shows its subfolders above its decks; its count covers both.
const subfolders = computed(() => isUngrouped.value ? [] : buildSubfolders(folderPath.value, presentations.value, projects.value))
const deckCount = computed(() => isUngrouped.value
  ? decks.value.length
  : subtreeDeckCount(presentations.value, folderPath.value))

const parentTitle = computed(() => projects.value.find(p => p.slug === routeSlug.value)?.title ?? routeSlug.value)
const breadcrumb = computed(() => [
  { label: t('common.home'), to: '/' },
  ...(routeSub.value ? [{ label: parentTitle.value, to: `/projects/${routeSlug.value}` }] : []),
  { label: projectTitle.value },
])

useHead(() => ({ title: projectTitle.value }))

// The owner's folder menu, as on the folder cards: edit the folder, manage its
// access (a master-key grant over every deck in it, top-level folders only), or
// trash it whole. The menu of a subfolder card opens the same modals on it.
const accessOpen = ref(false)
const editProjectOpen = ref(false)
const deleteProjectOpen = ref(false)
const currentProject = computed(() => projects.value.find(p => p.slug === projectKey.value))
const currentRef = computed(() => ({ slug: projectKey.value, title: projectTitle.value, color: currentProject.value?.color ?? null, icon: currentProject.value?.icon ?? null }))
const subfolderTarget = ref<Project | null>(null)
const projectRef = computed(() => subfolderTarget.value
  ? { slug: subfolderTarget.value.slug, title: subfolderTarget.value.title ?? subfolderTarget.value.slug, color: subfolderTarget.value.color ?? null, icon: subfolderTarget.value.icon ?? null }
  : currentRef.value)
const targetDeckCount = computed(() => subfolderTarget.value
  ? subtreeDeckCount(presentations.value, subfolderTarget.value.slug)
  : deckCount.value)
const targetSubfolderCount = computed(() => subfolderTarget.value ? 0 : subfolders.value.length)
// Divers and a folder slug left on decks without its project row have nothing to manage.
const canManageProject = computed(() => isOwner.value && Boolean(currentProject.value))
const projectActions = useProjectActions()
function onCurrent(modal: Ref<boolean>) {
  return () => {
    subfolderTarget.value = null
    modal.value = true
  }
}
const folderActions = computed(() => projectActions({
  edit: onCurrent(editProjectOpen),
  ...(!routeSub.value && { manageAccess: onCurrent(accessOpen) }),
  remove: onCurrent(deleteProjectOpen),
}))
function editSubfolder(project: Project) {
  subfolderTarget.value = project
  editProjectOpen.value = true
}
function removeSubfolder(project: Project) {
  subfolderTarget.value = project
  deleteProjectOpen.value = true
}

// A subfolder is created inside a top-level folder, by a privileged account.
const createSubfolderOpen = ref(false)
const canCreateSubfolder = computed(() => privileged.value && !routeSub.value && Boolean(currentProject.value))

// Create a deck straight into this folder with the server's rule (`mayEdit` on
// the folder grant); the ungrouped list has no grant. Pre-selects the project.
const createOpen = ref(false)
const defaultProject = computed(() => currentProject.value?.slug)
const canCreateHere = computed(() =>
  isUngrouped.value ? privileged.value : mayEdit(role.value, currentProject.value?.myGrant))
// A collaborator may only file a new deck under folders they can edit.
const creatableProjects = computed(() =>
  projects.value.filter(p => mayEdit(role.value, p.myGrant)))

function onProjectSaved(project: Project) {
  // The edit mutation invalidated the folders query already; a slug change of
  // the folder shown also moves it to a new URL.
  if (!subfolderTarget.value && project.slug !== folderPath.value)
    navigateTo(`/projects/${project.slug}`)
}
function onProjectDeleted() {
  // The delete mutation optimistically dropped the folder + its subtree and
  // invalidated the caches; leave the (now-gone) folder page for its parent.
  if (!subfolderTarget.value)
    navigateTo(routeSub.value ? `/projects/${routeSlug.value}` : '/')
}

// Management modals (privileged), mirroring the home console.
const { target, metaOpen, metaFocus, deleteOpen, duplicateOpen, duplicateMode, openMeta, openDelete, openDuplicate } = useModalTarget<PresentationListItem>()
</script>

<template>
  <NuxtLayout
    name="default"
    :breadcrumb="breadcrumb"
  >
    <div class="flex flex-col gap-6">
      <!-- Below lg the breadcrumb shows the page alone: the parent folder stays one tap away. -->
      <UButton
        v-if="routeSub"
        :to="`/projects/${routeSlug}`"
        :label="parentTitle"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="link"
        class="lg:hidden -mb-4 -ms-2.5 self-start"
      />
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <UIcon
            :name="`i-lucide-${currentProject?.icon || 'folder'}`"
            class="size-5 shrink-0 project-tint"
            :style="projectColorStyle(currentProject?.color)"
          />
          <h1 class="text-xl font-semibold text-highlighted">
            {{ projectTitle }}
          </h1>
          <span class="text-sm text-muted whitespace-nowrap">{{ t('catalog.deck.count', deckCount) }}</span>
        </div>
        <div class="flex items-center gap-3 ms-auto">
          <UDropdownMenu
            v-if="canManageProject"
            :items="folderActions"
            :content="{ align: 'end' }"
          >
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              :aria-label="t('catalog.folders.actionsLabel', { name: projectTitle })"
            />
          </UDropdownMenu>
          <UButton
            v-if="canCreateSubfolder"
            icon="i-lucide-folder-plus"
            :label="t('common.actions.newSubfolder')"
            :aria-label="t('common.actions.newSubfolder')"
            color="neutral"
            variant="outline"
            class="shrink-0"
            :ui="{ label: 'hidden sm:inline' }"
            @click="createSubfolderOpen = true"
          />
          <UButton
            v-if="canCreateHere"
            icon="i-lucide-file-plus-2"
            :label="t('common.actions.newDeck')"
            class="shrink-0"
            @click="createOpen = true"
          />
        </div>
      </div>

      <CatalogFolders
        v-if="subfolders.length"
        :items="presentations"
        :projects="projects"
        :parent="folderPath"
        :owner="isOwner"
        size="sm"
        @edit-project="editSubfolder"
        @remove-project="removeSubfolder"
      />

      <p
        v-if="decks.length"
        :class="subfolders.length ? 'text-sm text-muted' : '-mt-4 text-sm text-muted'"
      >
        {{ t('catalog.folder.sorted') }}
      </p>

      <AsyncSection
        :status="status"
        :error="error"
        :retry="refreshAll"
        :empty="decks.length === 0 && subfolders.length === 0"
      >
        <template #empty>
          <UEmpty
            icon="i-lucide-folder-open"
            :title="loggedIn ? t('catalog.folder.emptyTitle') : t('catalog.folder.emptyTitleAnonymous')"
            :description="loggedIn
              ? t('catalog.folder.emptyDescription')
              : t('catalog.folder.emptyDescriptionAnonymous')"
            variant="naked"
            :actions="canCreateHere
              ? [{ label: t('common.actions.newDeck'), icon: 'i-lucide-file-plus-2', onClick: () => (createOpen = true) }]
              : !loggedIn
                ? [{ label: t('common.actions.signIn'), icon: 'i-lucide-log-in', to: loginHref(`/projects/${folderPath}`) }]
                : []"
          />
        </template>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <PresentationCard
            v-for="entry in contents.entries"
            :key="entry.family ?? entry.variants[0]!.slug"
            :presentation="entry.variants[0]!"
            :variants="entry.family ? entry.variants : undefined"
            :admin="privileged"
            @edit-meta="deck => openMeta(deck)"
            @share="deck => openMeta(deck, 'sharing')"
            @duplicate="(deck, mode) => openDuplicate(deck, mode)"
            @remove="deck => openDelete(deck)"
          />
        </div>

        <UCollapsible
          v-if="contents.superseded.length"
          class="mt-10"
        >
          <UButton
            :label="t('catalog.folder.supersededEditions', { count: contents.superseded.length })"
            color="neutral"
            variant="ghost"
            trailing-icon="i-lucide-chevron-down"
            :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform' }"
            class="group -ml-2.5"
          />
          <template #content>
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-4">
              <PresentationCard
                v-for="presentation in contents.superseded"
                :key="presentation.slug"
                :presentation="presentation"
                :replaced-by="titleOf(presentation.supersededBy!)"
                :admin="privileged"
                @edit-meta="deck => openMeta(deck)"
                @share="deck => openMeta(deck, 'sharing')"
                @duplicate="(deck, mode) => openDuplicate(deck, mode)"
                @remove="deck => openDelete(deck)"
              />
            </div>
          </template>
        </UCollapsible>
      </AsyncSection>

      <DeckMetaSlideover
        v-if="target"
        v-model:open="metaOpen"
        :item="target"
        :projects="projects"
        :focus="metaFocus"
      />
      <DeckDeleteModal
        v-if="target"
        v-model:open="deleteOpen"
        :item="target"
      />
      <DeckDuplicateModal
        v-if="target"
        v-model:open="duplicateOpen"
        :item="target"
        :mode="duplicateMode"
      />
      <ProjectAccessSlideover
        v-if="canManageProject && !routeSub"
        v-model:open="accessOpen"
        :project="projectRef"
      />
      <ProjectEditModal
        v-if="canManageProject"
        v-model:open="editProjectOpen"
        :project="projectRef"
        @saved="onProjectSaved"
      />
      <ProjectDeleteModal
        v-if="canManageProject"
        v-model:open="deleteProjectOpen"
        :project="projectRef"
        :deck-count="targetDeckCount"
        :subfolder-count="targetSubfolderCount"
        @deleted="onProjectDeleted"
      />
      <ProjectCreateModal
        v-if="canCreateSubfolder"
        v-model:open="createSubfolderOpen"
        :parent="currentProject"
      />
      <DeckCreateModal
        v-model:open="createOpen"
        :projects="creatableProjects"
        :default-project="defaultProject"
      />
    </div>
  </NuxtLayout>
</template>
