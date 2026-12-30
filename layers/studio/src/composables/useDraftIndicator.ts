import type { Ref } from 'vue'

// The server acknowledges each keystroke within a moment; the indicator shows
// the pending state only when it lasts, so it stays still while someone types.
const SAVING_DELAY_MS = 1200

/** The connection of the frame of the editor to the shared draft. */
export interface DraftConnection {
  status: 'connecting' | 'connected' | 'disconnected'
  /** The shared text has arrived. */
  arrived: boolean
  /** The server holds every change of this tab. */
  confirmed: boolean
}

/** The state of the shared draft in the header: connection, then acknowledgement of the edits. */
export function useDraftIndicator(connection: Readonly<Ref<DraftConnection>>) {
  const { t } = useI18n()

  const savingShown = ref(false)
  let savingTimer: ReturnType<typeof setTimeout> | undefined
  watch(() => connection.value.confirmed, (confirmed) => {
    clearTimeout(savingTimer)
    if (confirmed)
      savingShown.value = false
    else
      savingTimer = setTimeout(() => savingShown.value = true, SAVING_DELAY_MS)
  })

  onBeforeUnmount(() => clearTimeout(savingTimer))

  return computed(() => {
    if (connection.value.status === 'disconnected')
      return { icon: 'i-lucide-cloud-off', class: 'text-error', labelClass: 'text-error', label: t('editor.collab.offline') }
    if (connection.value.status !== 'connected' || !connection.value.arrived)
      return { icon: 'i-lucide-loader-circle', class: 'text-dimmed animate-spin', labelClass: 'text-muted', label: t('editor.collab.connecting') }
    if (savingShown.value)
      return { icon: 'i-lucide-cloud-upload', class: 'text-warning', labelClass: 'text-muted', label: t('editor.collab.saving') }
    return { icon: 'i-lucide-cloud-check', class: 'text-muted', labelClass: 'text-muted', label: t('editor.collab.synced') }
  })
}
