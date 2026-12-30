<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'

/**
 * What the edit page says above the editor: the shared draft stopped, the editor
 * does not answer, or its last load left changes behind. Each notice offers the
 * way out, and the text that would be lost.
 */
const props = defineProps<{
  slug: string
  stopped: { cause: 'refused' | 'tooLong' | 'closed', text: string } | null
  failure: 'silent' | 'version' | null
  /** The texts that the server may not hold, from an editor that has loaded again. */
  keptTexts: string[]
  /** The text of a solo draft with changes that are not saved. */
  unsavedText: string
}>()

const emit = defineEmits<{ reloadEditor: [], dismissKept: [index: number] }>()

const { t } = useI18n()
const toast = useToast()
const { pageAddress } = useSpaceAddress()

async function copy(text: string, failed: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: t('editor.collab.copied'), icon: 'i-lucide-check', color: 'success' })
  }
  catch {
    toast.add({ title: failed, icon: 'i-lucide-triangle-alert', color: 'error' })
  }
}

const RELOAD = { icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline' } as const
const reloadPage = (): ButtonProps => ({ ...RELOAD, label: t('editor.collab.reload'), onClick: () => window.location.reload() })
const COPY = { icon: 'i-lucide-copy', color: 'neutral', variant: 'ghost' } as const
const copyOf = (text: string): ButtonProps[] => text ? [{ ...COPY, label: t('editor.collab.copyLocal'), onClick: () => copy(text, t('editor.collab.copyFailed')) }] : []
// The editor shows another text by now, where the person could not select this one.
const copyKept = (text: string): ButtonProps[] => [{ ...COPY, label: t('editor.frame.copyKept'), onClick: () => copy(text, t('editor.frame.copyFailed')) }]

// The text of the tab can be copied when the draft stopped after it arrived. A
// deck past the limit opens in solo, where a shorter text can be saved.
const stoppedActions = computed(() => props.stopped
  ? [
      props.stopped.cause === 'tooLong'
        ? { label: t('editor.collab.switchToSolo'), icon: 'i-lucide-pencil', color: 'neutral', variant: 'outline', to: pageAddress(`/edit/${props.slug}?solo`), external: true } satisfies ButtonProps
        : reloadPage(),
      ...copyOf(props.stopped.text),
    ]
  : [])
const failureActions = computed(() => [
  props.failure === 'version' ? reloadPage() : { ...RELOAD, label: t('editor.frame.reload'), onClick: () => emit('reloadEditor') },
  ...copyOf(props.unsavedText),
])
</script>

<template>
  <UAlert
    v-if="stopped"
    role="alert"
    color="warning"
    variant="subtle"
    icon="i-lucide-cloud-off"
    :title="t(`editor.collab.ended.${stopped.cause}`)"
    :actions="stoppedActions"
    class="shrink-0 rounded-none border-b border-default"
  />
  <UAlert
    v-if="failure"
    role="alert"
    color="warning"
    variant="subtle"
    icon="i-lucide-triangle-alert"
    :title="t(`editor.frame.${failure}`)"
    :actions="failureActions"
    class="shrink-0 rounded-none border-b border-default"
  />
  <UAlert
    v-for="(text, index) in keptTexts"
    :key="text"
    role="alert"
    color="warning"
    variant="subtle"
    icon="i-lucide-triangle-alert"
    :title="t('editor.frame.kept')"
    :actions="copyKept(text)"
    close
    class="shrink-0 rounded-none border-b border-default"
    @update:open="emit('dismissKept', index)"
  />
</template>
