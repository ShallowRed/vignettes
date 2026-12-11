<script setup lang="ts">
import type { Project } from '#shared/projects'
import { projectColorStyle } from '../utils/project-colors'

// A folder named in a line of text: a badge with its icon in its color, then its title.
defineProps<{ folder: Pick<Project, 'slug' | 'title' | 'icon' | 'color'> }>()
</script>

<template>
  <UBadge
    color="neutral"
    variant="soft"
    size="lg"
    :label="folder.title ?? folder.slug"
    class="max-w-full font-medium"
  >
    <template #leading>
      <UIcon
        :name="`i-lucide-${folder.icon || 'folder'}`"
        class="size-4 shrink-0 project-tint"
        :style="projectColorStyle(folder.color)"
      />
    </template>
  </UBadge>
</template>
