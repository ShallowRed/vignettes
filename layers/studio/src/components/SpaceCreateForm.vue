<script setup lang="ts">
import type { SpaceKind } from '#shared/spaces'
import { hasSpaceNameForm, isSpaceName } from '#shared/origins/space-address'
import { limitsOf, SPACE_KINDS, SPACE_NAME_INVALID, SPACE_NAME_TAKEN, weightLabel } from '#shared/spaces'
import { proposedSpaceName, SPACE_TITLE_LENGTH } from '#shared/spaces/creation'
import { useMutation } from '@pinia/colada'
import { spacesApi } from '../api'
import { useDerivedSlug } from '../composables/useDerivedSlug'
import { refusalData, requestErrorMessage } from '../utils/request-error'
import { longDate } from '../utils/short-date'

/**
 * The kind, the name and the address of a new space, which opens once created.
 * Each kind keeps what was typed for it.
 */
const props = defineProps<{
  /** The account has its personal space, and creates team spaces alone. */
  hasPersonal: boolean
  /** Until when it may reopen its closed personal space. */
  personalClosingUntil: string | null
  /** The name of the person, which a personal space takes at first. */
  person: string
}>()
const emit = defineEmits<{ cancel: [], refused: [] }>()

const { t, locale } = useI18n()
const legal = useLegalPages()
const { openSpace } = useSpaceAddress()
const { host } = useRequestURL()

const kind = ref<SpaceKind>(props.hasPersonal ? 'team' : 'personal')
function draft(title: string) {
  const state = reactive({ title, slug: '' })
  const { slug } = useDerivedSlug(state, () => state.title, proposedSpaceName)
  return { state, slug }
}
const drafts = { personal: draft(props.person.slice(0, SPACE_TITLE_LENGTH)), team: draft('') }
const title = computed({
  get: () => drafts[kind.value].state.title,
  set: (value) => { drafts[kind.value].state.title = value },
})
const slug = computed({
  get: () => drafts[kind.value].slug.value,
  set: (value) => { drafts[kind.value].slug.value = value.trim().toLowerCase() },
})

const hadPersonal = computed(() => props.personalClosingUntil === null ? t('space.new.hasPersonal') : t('space.new.closedPersonal', { date: longDate(props.personalClosingUntil, locale.value) }))
const kinds = computed(() => SPACE_KINDS.map((value) => {
  const had = value === 'personal' && props.hasPersonal
  return { value, label: t(`space.kind.${value}`), description: had ? hadPersonal.value : t(`space.new.kind.${value}`), disabled: had }
}))

const limits = computed(() => {
  const { deckLimit, textLimitBytes, mediaLimitBytes } = limitsOf(kind.value)
  return { decks: deckLimit, texts: weightLabel(textLimitBytes, locale.value), images: weightLabel(mediaLimitBytes, locale.value) }
})

/** The names the server refused, with its reason. */
const refused = reactive(new Map<string, 'taken' | 'reserved'>())
const slugError = computed(() => {
  const known = refused.get(slug.value) ?? (slug.value && !isSpaceName(slug.value) ? hasSpaceNameForm(slug.value) ? 'reserved' : 'invalid' : undefined)
  return known && t(`space.new.address.${known}`)
})
const blockedReason = computed(() => {
  if (kind.value === 'personal' && props.hasPersonal)
    return hadPersonal.value
  if (!title.value.trim())
    return t('catalog.form.missing.name')
  if (!slug.value)
    return t('catalog.form.missing.address')
  return slugError.value && t('space.new.address.change')
})

const errorMessage = ref('')
const { mutate: create, isLoading: pending, status } = useMutation({
  mutation: () => spacesApi.create($fetch, { kind: kind.value, slug: slug.value, title: title.value.trim() }),
  onSuccess: space => openSpace(space.slug),
  onError(error: any) {
    const reason = refusalData(error)?.reason
    if (reason === SPACE_NAME_TAKEN || reason === SPACE_NAME_INVALID)
      refused.set(slug.value, reason === SPACE_NAME_TAKEN ? 'taken' : 'reserved')
    // The account changed since the page opened, for instance in another tab: the page reads why again.
    else if (reason)
      emit('refused')
    else if (error?.statusCode === 401)
      errorMessage.value = t('space.new.signedOut')
    else
      errorMessage.value = error?.statusCode === 429 ? t('common.tooManyAttempts') : requestErrorMessage(error, t('space.new.failed'))
  },
})
// The page stays until the browser has loaded the new space.
const sending = computed(() => pending.value || status.value === 'success')

function submit() {
  if (blockedReason.value || sending.value)
    return
  errorMessage.value = ''
  create()
}
</script>

<template>
  <form
    class="flex flex-col gap-6"
    @submit.prevent="submit"
  >
    <URadioGroup
      v-model="kind"
      :legend="t('space.new.kind.label')"
      variant="card"
      :items="kinds"
      :disabled="sending"
      :ui="{ fieldset: 'gap-2' }"
    />
    <UFormField
      :label="t('common.fields.name')"
      required
    >
      <UInput
        v-model="title"
        :placeholder="kind === 'team' ? t('space.new.teamPlaceholder') : undefined"
        :maxlength="SPACE_TITLE_LENGTH"
        :disabled="sending"
        class="w-full"
      />
    </UFormField>
    <UFormField
      :label="t('common.fields.address')"
      required
      :error="slugError"
      :help="t('space.new.address.help')"
    >
      <UFieldGroup class="w-full">
        <UBadge
          color="neutral"
          variant="outline"
          class="font-mono text-muted max-w-1/2"
          :label="`${host}/`"
          :ui="{ label: 'truncate' }"
        />
        <UInput
          v-model="slug"
          :maxlength="63"
          :disabled="sending"
          autocapitalize="none"
          spellcheck="false"
          class="flex-1 min-w-0 font-mono"
        />
      </UFieldGroup>
    </UFormField>
    <p class="text-sm text-muted text-pretty">
      {{ t(`space.new.privacy.${kind}`) }} {{ t('space.new.limits', limits) }}
    </p>
    <i18n-t
      v-if="legal"
      keypath="space.new.terms"
      tag="p"
      class="text-sm text-muted text-pretty"
      scope="global"
    >
      <template #terms>
        <LegalLink :to="legal.terms">
          {{ t('space.new.termsLink') }}
        </LegalLink>
      </template>
    </i18n-t>
    <FormError :message="errorMessage" />
    <FormModalFooter
      type="submit"
      :label="t('space.new.submit')"
      :loading="sending"
      :held="sending"
      :blocked-reason="blockedReason"
      @cancel="emit('cancel')"
    />
  </form>
</template>
