<script setup lang="ts">
import type { CreateDeckInput } from '#shared/presentations'
import type { Project } from '#shared/projects'
import type { ArchiveProblem, DeckFileIssue } from '@vignettes/core/deck'
import type { ArchiveImport, ImageNotSent } from '../composables/useDeckArchiveImport'
import { folderChoices } from '#shared/projects'
import { useMutation, useQuery } from '@pinia/colada'
import { isArchiveFileName, isArchiveProblem, isDeckSlug, onlyTitleMissing, readDeckFile, slugifyDeck } from '@vignettes/core/deck'
import { getDefaultTheme, knownThemes } from '@vignettes/core/theme'
import { archiveRefusal } from '@vignettes/editor/archive-refusal'
import { deckApi } from '../api'
import { useCatalogCache } from '../composables/useCatalog'
import { useDeckArchiveImport } from '../composables/useDeckArchiveImport'
import { useDerivedSlug } from '../composables/useDerivedSlug'
import { useFormModal } from '../composables/useFormModal'
import { templatesQuery } from '../queries'
import { creationRefusalMessage } from '../utils/deck-lifecycle-actions'
import { imageUploadFailure } from '../utils/image-upload-failure'

// Create-deck modal: the deck is born in the database (draft status) and opens
// in the editor. It starts from a template, with the title and theme typed here,
// or from a Markdown file, whose frontmatter gives them, or from the archive of
// a deck and its images (`useDeckArchiveImport`), whose images go once the deck
// exists. The slug follows the title until the user types one (`useDerivedSlug`). `defaultProject`
// pre-selects a folder (folder-page create).
const props = defineProps<{ projects?: Project[], defaultProject?: string }>()

const open = defineModel<boolean>('open', { required: true })

const { t, te, locale } = useI18n()
const toast = useToast()
const { invalidatePresentations } = useCatalogCache()

const archiveImport = useDeckArchiveImport()

// A non-empty sentinel marks "none" in the project select (reka-ui forbids an
// empty-string SelectItem value); dropped at POST time.
const NONE = '__none__'
// The starting point that reads a Markdown file.
const FILE = '__file__'

const { data: templates } = useQuery({ ...templatesQuery($fetch), enabled: () => open.value })

const file = ref<File | null>(null)
const fileRaw = ref('')
const fileIssues = ref<DeckFileIssue[]>([])
const fileTitle = ref('')
const fileTheme = ref<string | undefined>(undefined)
// The archive the file holds, or the problem that refuses it.
const archive = ref<ArchiveImport | null>(null)
const archiveProblem = ref<ArchiveProblem | null>(null)
// The deck created from an archive, while some of its images are not sent.
const createdSlug = ref('')
const createdTitle = ref('')
const notSent = ref<ImageNotSent[]>([])
/** The sendings that left an image: a new one shows its alert again, which a screen reader announces. */
const sendings = ref(0)
const sending = ref(false)
useFocusAfterWait(() => sending.value)
// The slug the server refused as taken, shown on its field until it changes.
const takenSlug = ref('')

const { state, errorMessage, runIfValid, onReset, openSinceSent, showRefusal } = useFormModal(
  open,
  () => ({ start: templates.value?.[0] ?? '', title: '', slug: '', project: props.defaultProject ?? NONE, theme: getDefaultTheme() }),
)
onReset(() => {
  file.value = null
  takenSlug.value = ''
  createdSlug.value = ''
  createdTitle.value = ''
  sending.value = false
  notSent.value = []
})

watch(templates, (ids) => {
  const first = ids?.[0]
  if (!state.start && first)
    state.start = first
})

const fromFile = computed(() => state.start === FILE)
// The archive of the chosen file, while the file is the starting point.
const startArchive = computed(() => fromFile.value ? archive.value : null)
// A file whose frontmatter lacks the title alone takes the title typed here.
const fileTitleMissing = computed(() => onlyTitleMissing(fileIssues.value))
const title = computed(() => (fromFile.value && !fileTitleMissing.value ? fileTitle.value : state.title).trim())
const { slug, fill: fillSlug } = useDerivedSlug(state, () => title.value, slugifyDeck)
onReset(fillSlug)

function startLabel(id: string, part: 'label' | 'description') {
  const key = `catalog.deckCreate.start.${id}.${part}`
  return te(key) ? t(key) : part === 'label' ? id : undefined
}

const startItems = computed(() => [
  ...(templates.value ?? []).map(id => ({ value: id, label: startLabel(id, 'label'), description: startLabel(id, 'description') })),
  { value: FILE, label: t('catalog.deckCreate.start.file.label'), description: t('catalog.deckCreate.start.file.description') },
])

// The file is read here with the reading the server applies, so a refused
// frontmatter shows before the submit and the slug has a title to follow.
watch(file, async (chosen) => {
  fileRaw.value = ''
  fileIssues.value = []
  fileTitle.value = ''
  fileTheme.value = undefined
  archive.value = null
  archiveProblem.value = null
  if (!chosen)
    return
  if (isArchiveFileName(chosen.name)) {
    const read = await archiveImport.read(chosen)
    if (file.value !== chosen)
      return
    if (isArchiveProblem(read)) {
      archiveProblem.value = read
      return
    }
    archive.value = read
    fileRaw.value = read.text
    // The slug of an archive is the name of its deck file, whatever its front matter holds.
    slug.value = read.slug
  }
  else {
    fileRaw.value = await chosen.text()
  }
  const reading = readDeckFile(fileRaw.value)
  if (!reading.valid) {
    fileIssues.value = reading.issues
    return
  }
  fileTitle.value = reading.meta.title
  fileTheme.value = reading.meta.theme
})

function issuesMessage(issues: DeckFileIssue[]): string {
  const yaml = issues.find(issue => issue.key === '')
  if (yaml)
    return t('catalog.deckCreate.import.yamlInvalid')
  if (onlyTitleMissing(issues))
    return t('catalog.deckCreate.import.titleMissing')
  const keys = issues.map(issue => issue.key)
  return t('catalog.deckCreate.import.keysInvalid', { keys: keys.join(', ') }, keys.length)
}

const fileError = computed(() => {
  if (archiveProblem.value)
    return archiveRefusal(archiveProblem.value, t)
  return fileIssues.value.length && !fileTitleMissing.value ? issuesMessage(fileIssues.value) : ''
})

const slugValid = computed(() => state.slug === '' || isDeckSlug(state.slug))
const slugError = computed(() => {
  if (!slugValid.value)
    return t('catalog.form.slugInvalid')
  return state.slug && state.slug === takenSlug.value ? t('catalog.form.addressTaken', { slug: state.slug }) : undefined
})

const addressHelp = computed(() => startArchive.value && state.slug === startArchive.value.slug
  ? t('catalog.form.archiveAddressHelp', { slug: state.slug })
  : `/slides/${state.slug || '…'}`)

const projectItems = computed(() => [
  { label: t('catalog.project.none'), value: NONE },
  ...folderChoices(props.projects ?? []),
])

const themeItems = knownThemes().map(name => ({ label: name, value: name }))

function close() {
  open.value = false
}

const project = computed(() => state.project !== NONE ? { project: state.project } : {})

const { track } = useStudioEvent()
/** What the form sent: the deck to create, its title, where it starts from, and the images of its archive. */
interface SentDeck {
  body: CreateDeckInput
  title: string
  source: 'archive' | 'file' | 'template'
  images: ImageNotSent['image'][]
}

// The mutation receives the deck it sends: the window may close and open
// again on another form before the server answers.
const { mutate: runCreate, isLoading: pending } = useMutation({
  mutation: (sent: SentDeck) => deckApi.create($fetch, sent.body),
  async onSuccess(_data, sent) {
    track('deck-created', { source: sent.source })
    await invalidatePresentations()
    if (sent.images.length)
      await sendImages(sent.body.slug, sent.images, sent.title)
    else
      await openCreated(sent.body.slug, sent.title)
  },
  onError(e: any, sent) {
    if (e?.statusCode === 409) {
      takenSlug.value = sent.body.slug
      if (!openSinceSent())
        showRefusal(t('catalog.form.addressTaken', { slug: sent.body.slug }), sent.title)
      return
    }
    const issues = e?.data?.data?.issues as DeckFileIssue[] | undefined
    showRefusal(issues?.length
      ? issuesMessage(issues)
      : creationRefusalMessage(e, t('catalog.form.createFailed'), t, locale.value), sent.title)
  },
})

// The deck exists. The editor opens if the window stayed open since the form was sent.
async function openCreated(slug: string, title: string) {
  toast.add({ title: t('catalog.deckCreate.created'), description: title, icon: 'i-lucide-file-plus-2', color: 'success' })
  if (!openSinceSent())
    return
  open.value = false
  await navigateTo(`/edit/${slug}`)
}

// The images of an archive go once its deck exists; the window stays open on
// those the instance did not store, which can be sent again. Once it has closed,
// a notice that stays gives their number.
async function sendImages(slug: string, images: ImageNotSent['image'][], title: string) {
  sending.value = true
  let failed: ImageNotSent[]
  try {
    failed = await archiveImport.upload(slug, images)
  }
  finally {
    sending.value = false
  }
  if (!failed.length)
    return openCreated(slug, title)
  if (!openSinceSent()) {
    toast.add({
      title: t('catalog.deckCreate.archive.notSent', { count: failed.length }, failed.length),
      description: t('catalog.deckCreate.archive.description', { title }),
      icon: 'i-lucide-image-off',
      color: 'warning',
      duration: 0,
      actions: [{ label: t('catalog.deckCreate.archive.openDeck'), color: 'neutral', variant: 'outline', to: `/edit/${slug}` }],
    })
    return
  }
  createdSlug.value = slug
  createdTitle.value = title
  notSent.value = failed
  sendings.value++
}

// Each image not sent shows by its bytes, which the window still holds.
const notSentPreviews = ref<string[]>([])
watch(notSent, (items, _before, onCleanup) => {
  const previews = items.map(item => URL.createObjectURL(item.file))
  notSentPreviews.value = previews
  onCleanup(() => previews.forEach(preview => URL.revokeObjectURL(preview)))
})

function notSentPlace({ image }: ImageNotSent) {
  if (image.slide === undefined)
    return undefined
  return image.slide ? t('catalog.deckCreate.archive.slide', { number: image.slide }) : t('catalog.deckCreate.archive.frontmatter')
}

function notSentReason({ file, error }: ImageNotSent) {
  if (error === undefined)
    return t('catalog.deckCreate.archive.nameDiffers')
  return imageUploadFailure(error, file, t, locale.value).description ?? t('catalog.deckCreate.archive.noAnswer')
}

// What the form still needs before it can be sent; the fields that hold an
// error show it.
const blockedReason = computed(() => {
  if (fromFile.value && archiveProblem.value)
    return t('catalog.form.missing.fileInvalid')
  if (fromFile.value && !fileRaw.value)
    return t('catalog.form.missing.file')
  if (fromFile.value && fileIssues.value.length > 0 && !fileTitleMissing.value)
    return t('catalog.form.missing.fileInvalid')
  if (!state.start)
    return t('catalog.form.missing.start')
  if (!title.value)
    return t('catalog.form.missing.title')
  if (!state.slug)
    return t('catalog.form.missing.address')
  if (!isDeckSlug(state.slug) || slugError.value)
    return t('catalog.form.missing.addressInvalid')
  return undefined
})

function submit() {
  runIfValid(!blockedReason.value && !pending.value, () => runCreate({
    body: fromFile.value
      ? { slug: state.slug, raw: fileRaw.value, ...(fileTitleMissing.value ? { title: title.value } : {}), ...project.value }
      : { slug: state.slug, title: title.value, template: state.start, ...project.value, ...(state.theme ? { theme: state.theme } : {}) },
    title: title.value,
    source: startArchive.value ? 'archive' : fromFile.value ? 'file' : 'template',
    images: startArchive.value?.images ?? [],
  }))
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('common.actions.newDeck')"
    :description="createdSlug ? t('catalog.deckCreate.archive.description', { title: createdTitle }) : t('catalog.deckCreate.description')"
  >
    <template #body>
      <div
        v-if="createdSlug"
        class="flex flex-col gap-3"
      >
        <UAlert
          :key="sendings"
          role="alert"
          color="warning"
          variant="subtle"
          icon="i-lucide-image-off"
          :title="t('catalog.deckCreate.archive.notSent', { count: notSent.length }, notSent.length)"
        />
        <ul class="flex flex-col gap-3 text-sm">
          <li
            v-for="(item, index) in notSent"
            :key="item.image.name"
            class="flex items-center gap-3"
          >
            <img
              :src="notSentPreviews[index]"
              alt=""
              class="size-12 shrink-0 rounded-sm bg-elevated object-contain"
            >
            <div class="min-w-0">
              <p
                v-if="notSentPlace(item)"
                class="font-medium text-highlighted"
              >
                {{ notSentPlace(item) }}
              </p>
              <p class="text-muted">
                {{ notSentReason(item) }}
              </p>
            </div>
          </li>
        </ul>
      </div>
      <form
        v-else
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField :label="t('catalog.deckCreate.start.label')">
          <URadioGroup
            v-model="state.start"
            :items="startItems"
            variant="card"
            :ui="{ fieldset: 'gap-2' }"
            :aria-label="t('catalog.deckCreate.start.label')"
          />
        </UFormField>

        <UFormField
          v-if="fromFile"
          :error="fileError || undefined"
        >
          <UFileUpload
            v-model="file"
            accept=".md,.markdown,.zip"
            layout="list"
            position="inside"
            icon="i-lucide-file-text"
            :label="t('catalog.deckCreate.import.dropLabel')"
            :description="t('catalog.deckCreate.import.dropDescription')"
            :file-image="false"
            class="w-full"
            :ui="{ base: 'data-[dragging=true]:border-primary data-[dragging=true]:bg-primary/5' }"
          />
        </UFormField>

        <UFormField
          :label="t('common.fields.title')"
          :help="fromFile ? t(fileTitleMissing ? 'catalog.deckCreate.import.titleTyped' : 'catalog.deckCreate.import.fromFile') : undefined"
          required
        >
          <UInput
            v-if="fromFile && !fileTitleMissing"
            :model-value="fileTitle"
            disabled
            class="w-full"
          />
          <UInput
            v-else
            v-model="state.title"
            :placeholder="t('catalog.deckCreate.titlePlaceholder')"
            autofocus
            class="w-full"
          />
        </UFormField>

        <AddressField
          v-model="slug"
          :error="slugError"
          :help="addressHelp"
          :placeholder="t('common.fields.slugPlaceholder')"
          :fill-label="t('common.actions.fillFromTitle')"
          :can-fill="Boolean(title)"
          required
          @fill="fillSlug"
        />

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <UFormField :label="t('catalog.fields.project')">
            <USelect
              v-model="state.project"
              :items="projectItems"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('catalog.fields.theme')">
            <UInput
              v-if="fromFile"
              :model-value="fileTheme ?? t('catalog.deckCreate.import.defaultTheme', { theme: getDefaultTheme() })"
              disabled
              class="w-full"
            />
            <USelect
              v-else
              v-model="state.theme"
              :items="themeItems"
              class="w-full"
            />
          </UFormField>
        </div>

        <FormError :message="errorMessage" />
      </form>
    </template>

    <template #footer>
      <div
        v-if="createdSlug"
        class="flex flex-wrap justify-end gap-2 w-full"
      >
        <UButton
          :label="t('catalog.deckCreate.archive.openDeck')"
          color="neutral"
          variant="ghost"
          :disabled="sending"
          @click="openCreated(createdSlug, createdTitle)"
        />
        <UButton
          :label="t('catalog.deckCreate.archive.sendAgain', notSent.length)"
          icon="i-lucide-refresh-cw"
          :loading="sending"
          @click="sendImages(createdSlug, notSent.map(item => item.image), createdTitle)"
        />
      </div>
      <FormModalFooter
        v-else
        :label="t('catalog.deckCreate.submit')"
        icon="i-lucide-file-plus-2"
        :loading="pending || sending"
        :blocked-reason="blockedReason"
        @cancel="close"
        @submit="submit"
      />
    </template>
  </UModal>
</template>
