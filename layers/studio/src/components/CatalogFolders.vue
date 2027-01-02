<script setup lang="ts">
import type { PresentationListItem } from '#shared/presentations'
import type { Project } from '#shared/projects'
import type { Fact } from './FactList.vue'
import { buildCatalogFolders, buildSubfolders, subtreeDeckCount } from '#shared/presentations'
import { useProjectActions } from '../composables/useProjectActions'
import { projectColorStyle } from '../utils/project-colors'

// Projects rendered as folders: the catalog's primary entry point. The folder
// set is derived (pure view-model) from the access-filtered decks plus the
// visible projects — the server already decides which projects an actor may see,
// so an empty folder only reaches privileged actors (e.g. a project just created,
// before it has any deck). Each links to its stable /projects/<slug> route.
// `owner` adds the folder management menu, mirroring the presentation cards.
// With `parent`, the grid shows the subfolders of that folder; `size="sm"` draws
// compact cards, as the folder page shows its subfolders above its decks.
const props = withDefaults(defineProps<{
  items: PresentationListItem[]
  projects?: Project[]
  owner?: boolean
  parent?: string
  size?: 'md' | 'sm'
}>(), { size: 'md' })

const emit = defineEmits<{
  editProject: [Project]
  manageAccess: [Project]
  removeProject: [Project]
}>()

const { t } = useI18n()
const compact = computed(() => props.size === 'sm')

const folders = computed(() => props.parent
  ? buildSubfolders(props.parent, props.items, props.projects ?? [])
  : buildCatalogFolders(props.items, props.projects ?? []))

// Folder master keys (privileged payloads only), for the "shared" hint. A
// subfolder has no grant of its own.
const sharedBySlug = computed(() =>
  new Map((props.projects ?? []).filter(p => !p.parent).map(p => [p.slug, p.sharedCount ?? 0])))

function folderFacts(slug: string, count: number): Fact[] {
  const shared = sharedBySlug.value.get(slug)
  return [
    { key: 'count', text: t('catalog.deck.count', count) },
    ...(shared ? [{ key: 'shared', text: String(shared), icon: 'i-lucide-users', title: t('catalog.folders.sharedAccess', { n: shared }) }] : []),
  ]
}

// Only real project rows are manageable (Divers and orphan buckets have none).
const projectBySlug = computed(() =>
  new Map((props.projects ?? []).map(p => [p.slug, p])))

const projectActions = useProjectActions()
const { targets: copyTargets, copyFolder } = useSpaceCopy()
function folderActions(project: Project) {
  return projectActions({
    edit: () => emit('editProject', project),
    ...(!project.parent && { manageAccess: () => emit('manageAccess', project) }),
    ...(copyTargets.value.length > 0 && { copy: () => copyFolder(project, subtreeDeckCount(props.items, project.slug)) }),
    remove: () => emit('removeProject', project),
  })
}
</script>

<template>
  <div
    class="grid"
    :class="compact ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'"
  >
    <UPageCard
      v-for="folder in folders"
      :key="folder.routeSlug"
      :to="`/projects/${folder.routeSlug}`"
      :aria-label="folder.ungrouped ? t('catalog.project.ungroupedTitle') : folder.title"
      variant="outline"
      :ui="{
        root: 'ring-0 border-0 shadow-sm hover:shadow-md hover:bg-accented transition-all duration-200',
        container: compact ? 'px-4 py-3 sm:px-4 sm:py-3' : 'p-4 sm:p-5',
      }"
    >
      <template #body>
        <!-- Owner actions pinned top-right (z-10 clears the stretched-link overlay). -->
        <div
          v-if="owner && projectBySlug.get(folder.routeSlug)"
          class="absolute z-10"
          :class="compact ? 'top-1.5 right-1.5' : 'top-2 right-2'"
          @click.stop.prevent
        >
          <UDropdownMenu
            :items="folderActions(projectBySlug.get(folder.routeSlug)!)"
            :content="{ align: 'end' }"
          >
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              size="xs"
              :aria-label="t('catalog.folders.actionsLabel', { name: folder.title })"
            />
          </UDropdownMenu>
        </div>

        <div
          class="flex items-start"
          :class="compact ? ['gap-2.5', owner && 'pe-6'] : 'gap-3'"
        >
          <UIcon
            :name="`i-lucide-${folder.icon || 'folder'}`"
            class="shrink-0 mt-0.5 project-tint"
            :class="compact ? 'size-5' : 'size-6'"
            :style="projectColorStyle(folder.color)"
          />
          <div class="min-w-0">
            <h2
              class="font-semibold text-highlighted leading-snug"
              :class="compact && 'text-sm truncate'"
            >
              {{ folder.ungrouped ? t('catalog.project.ungroupedTitle') : folder.title }}
            </h2>
            <FactList
              class="mt-1"
              :facts="folderFacts(folder.routeSlug, folder.count)"
            />
          </div>
        </div>
      </template>
    </UPageCard>
  </div>
</template>
