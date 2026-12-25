<script setup lang="ts">
import type { TokenRequest, TokenScope } from '#shared/access'
import { DEFAULT_TOKEN_DAYS, TOKEN_DURATIONS, TOKEN_NAME_MAX_LENGTH } from '#shared/access'
import { useMutation, useQueryCache } from '@pinia/colada'
import { tokensApi } from '../api'
import { useFormModal } from '../composables/useFormModal'
import { tokenKeys } from '../queries/keys'
import { refetchAfterWrite } from '../queries/refetch'
import { requestErrorMessage } from '../utils/request-error'

/**
 * Create a personal access token: a name, a scope and a duration. Once created,
 * the modal shows the secret with a copy button; the server keeps its hash only.
 * The secret lives in a local ref, emptied when the modal closes, and stays out
 * of the mutation's cached result. The modal and its page stay from the sending to
 * the "Done" button, since this is the only place that shows the secret.
 */
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const queryCache = useQueryCache()

const secret = ref<string | null>(null)
const { state, errorMessage, runIfValid, onReset, showRefusal } = useFormModal(
  open,
  () => ({ name: '', scope: 'write' as TokenScope, days: DEFAULT_TOKEN_DAYS }),
)
onReset(() => {
  secret.value = null
})
watch(open, (now) => {
  if (!now)
    secret.value = null
})

const scopeItems = computed(() => (['read', 'write'] as const).map(scope => ({
  value: scope,
  label: t(`account.tokens.scope.${scope}`),
  description: t(`account.tokens.scope.${scope}Description`),
})))
const durationItems = computed(() => TOKEN_DURATIONS.map(days => ({ value: days, label: t('account.tokens.form.days', { n: days }) })))

const { mutate: runCreate, isLoading: pending } = useMutation({
  async mutation(token: TokenRequest) {
    const created = await tokensApi.create($fetch, token)
    secret.value = created.secret
    return created.token
  },
  async onSuccess() {
    await refetchAfterWrite(queryCache, tokenKeys.all)
  },
  onError(error: any, token) {
    showRefusal(error?.statusCode === 429
      ? t('account.tokens.form.tooMany')
      : requestErrorMessage(error, t('account.tokens.form.failed')), token.name)
  },
})

const held = computed(() => pending.value || secret.value !== null)
onBeforeRouteLeave(() => !held.value)
function beforeUnload(event: BeforeUnloadEvent) {
  if (held.value)
    event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

const blockedReason = computed(() => state.name.trim() ? undefined : t('catalog.form.missing.name'))

function submit() {
  runIfValid(!blockedReason.value && !pending.value, () => runCreate({ name: state.name.trim(), scope: state.scope, days: state.days }))
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="secret ? t('account.tokens.created.title') : t('account.tokens.create')"
    :dismissible="!held"
    :close="!held"
  >
    <template #body>
      <div
        v-if="secret"
        class="flex flex-col gap-4"
      >
        <ActionNotice :title="t('account.tokens.created.notice')" />
        <CopyField
          :label="t('account.tokens.created.secret')"
          :value="secret"
          :copy-label="t('account.tokens.created.copy')"
          :copied-message="t('account.tokens.created.copied')"
          :failed-message="t('account.tokens.created.copyFailed')"
        />
        <div class="flex flex-col gap-1">
          <p class="text-sm text-muted">
            {{ t('account.tokens.created.usage') }}
          </p>
          <code class="rounded-md bg-elevated px-2 py-1 text-xs font-mono break-all">Authorization: Bearer {{ secret.slice(0, 12) }}…</code>
        </div>
      </div>

      <form
        v-else
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField
          :label="t('account.tokens.form.name')"
          required
        >
          <UInput
            v-model="state.name"
            :placeholder="t('account.tokens.form.namePlaceholder')"
            :maxlength="TOKEN_NAME_MAX_LENGTH"
            autofocus
            class="w-full"
          />
        </UFormField>

        <UFormField :label="t('account.tokens.form.scope')">
          <URadioGroup
            v-model="state.scope"
            :items="scopeItems"
          />
        </UFormField>

        <UFormField :label="t('account.tokens.form.duration')">
          <USelect
            v-model="state.days"
            :items="durationItems"
            class="w-full"
          />
        </UFormField>

        <FormError :message="errorMessage" />
      </form>
    </template>

    <template #footer>
      <div
        v-if="secret"
        class="flex justify-end w-full"
      >
        <UButton
          :label="t('account.tokens.created.done')"
          @click="() => { open = false }"
        />
      </div>
      <FormModalFooter
        v-else
        :label="t('account.tokens.form.submit')"
        icon="i-lucide-key-round"
        :loading="pending"
        :held="pending"
        :blocked-reason="blockedReason"
        @cancel="() => { open = false }"
        @submit="submit"
      />
    </template>
  </UModal>
</template>
