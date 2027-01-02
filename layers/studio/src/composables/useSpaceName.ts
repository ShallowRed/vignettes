import type { Ref } from 'vue'
import { hasSpaceNameForm, isSpaceName } from '#shared/origins/space-address'
import { SPACE_NAME_INVALID, SPACE_NAME_TAKEN } from '#shared/spaces'
import { refusalData } from '../utils/request-error'

/** Checks the name a person types for the address of a space (`SpaceAddressField`), and keeps the names the server refused. */
export function useSpaceName(slug: Readonly<Ref<string>>) {
  const { t } = useI18n()
  const refused = reactive(new Map<string, 'taken' | 'reserved'>())

  const slugError = computed(() => {
    const known = refused.get(slug.value) ?? (slug.value && !isSpaceName(slug.value) ? hasSpaceNameForm(slug.value) ? 'reserved' : 'invalid' : undefined)
    return known && t(`space.new.address.${known}`)
  })
  const blockedReason = computed(() => slug.value ? slugError.value && t('space.new.address.change') : t('catalog.form.missing.address'))

  /** Keeps the name a request sent when the server refused that name; false for another error. */
  function refuse(sent: string, error: unknown): boolean {
    const reason = refusalData(error)?.reason
    if (reason !== SPACE_NAME_TAKEN && reason !== SPACE_NAME_INVALID)
      return false
    refused.set(sent, reason === SPACE_NAME_TAKEN ? 'taken' : 'reserved')
    return true
  }

  return { slugError, blockedReason, refuse }
}
