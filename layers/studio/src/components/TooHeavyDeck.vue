<script setup lang="ts">
/** The page of a deck that the server could not read, with the way to its editor for whoever may edit it. */
const props = defineProps<{ slug?: string }>()

const { t } = useI18n()
const { data: viewer } = useDeckViewer(props.slug)
</script>

<template>
  <ErrorState
    icon="i-lucide-file-warning"
    :title="t('auth.deckError.tooHeavyTitle')"
    :description="t('auth.deckError.tooHeavyMessage')"
    :actions="viewer.canEdit ? [{ label: t('auth.viewer.openEditor'), icon: 'i-lucide-pencil', to: `/edit/${slug}` }] : []"
    :back="{ to: '/' }"
  />
</template>
