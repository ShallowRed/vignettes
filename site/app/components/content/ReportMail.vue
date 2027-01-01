<script setup lang="ts">
import { contactEmail } from '../../../contact'

// `::report-mail` opens a message to the operator with the parts of a report.
// The deck a reader comes from is in the fragment of the page, which stays in
// the browser.
const { t } = useI18n()
const route = useRoute()
const mounted = ref(false)
onMounted(() => mounted.value = true)

// The generated page has no fragment, which the route reads in the browser. The
// router decodes it.
const deck = computed(() => {
  const address = mounted.value ? route.hash.slice(1) : ''
  return /^https?:\/\/\S+$/.test(address) && URL.canParse(address) ? address : ''
})

const mail = computed(() => {
  const body = t('site.report.body', { deck: deck.value })
  return `mailto:${contactEmail}?subject=${encodeURIComponent(t('site.report.subject'))}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`
})
</script>

<template>
  <div class="my-6 flex flex-col items-start gap-3">
    <p
      v-if="deck"
      class="text-sm text-muted break-all"
    >
      {{ t('site.report.deck') }} <span class="text-default">{{ deck }}</span>
    </p>
    <UButton
      :to="mail"
      icon="i-lucide-mail"
      :label="t('site.report.write')"
    />
  </div>
</template>
