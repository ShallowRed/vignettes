<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import type { ComponentAttribute } from '@vignettes/core/deck'
import { useCursorReading } from '../composables/useCursorReading'
import { directiveEntry } from '../config/editor-reference'
import { attributeChange, attributeGroups, attributeValue, componentAt } from '../utils/editor-properties'
import { interfaceText } from '../utils/interface-text'
import { labelFromXl, menuWidth } from '../utils/toolbar-buttons'

// The attributes of the component under the cursor. Each choice rewrites its
// `{…}` block, so the preview shows it at once.
const props = defineProps<{
  view?: EditorView
  disabled?: boolean
}>()

const { t, locale } = useI18n()

const { open, current, refresh } = useCursorReading(() => props.view, componentAt)

const entry = computed(() => {
  const component = current.value
  if (!component)
    return undefined
  const colons = /^:+/.exec(component.syntax)![0]
  return directiveEntry(colons, component.syntax.slice(colons.length), locale.value)
})

const showOthers = ref(false)
const pinned = ref<ReadonlySet<string>>(new Set())

function set(attribute: ComponentAttribute, value: string) {
  const view = props.view
  if (!view || view.state.readOnly)
    return
  pinned.value = new Set([...pinned.value, attribute.name])
  view.dispatch(attributeChange(view.state, attribute, value))
  refresh()
}

const value = (attribute: ComponentAttribute) => current.value ? attributeValue(current.value, attribute) : ''

const groups = computed(() => current.value ? attributeGroups(current.value, pinned.value) : undefined)
const listed = computed(() => groups.value?.editable.filter(attribute => showOthers.value || groups.value!.shown.includes(attribute)) ?? [])
const folded = computed(() => (groups.value?.editable.length ?? 0) - (groups.value?.shown.length ?? 0))

// An attribute the panel changed stays in place, emptied or set back to its
// default, until the panel closes or moves to another component.
watch(() => open.value && current.value ? `${current.value.syntax}:${current.value.line}` : undefined, () => {
  showOthers.value = false
  pinned.value = new Set()
})
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ align: 'start', collisionPadding: 8 }"
  >
    <BarButton
      icon="i-lucide-sliders-horizontal"
      color="neutral"
      variant="ghost"
      size="sm"
      :label="t('editor.properties.open')"
      :ui="labelFromXl"
      :disabled="disabled || !view"
    />

    <template #content>
      <div
        class="max-h-(--reka-popover-content-available-height) overflow-y-auto p-3 space-y-3 text-sm"
        :class="menuWidth"
      >
        <p
          v-if="!current"
          class="text-muted"
        >
          {{ t('editor.properties.none') }}
        </p>
        <template v-else>
          <p class="flex items-center gap-2">
            <span class="font-medium text-highlighted">{{ entry?.label }}</span>
            <code class="text-xs text-muted">{{ current.syntax }}</code>
          </p>

          <section
            v-for="attribute in listed"
            :key="attribute.name"
            class="space-y-1.5"
          >
            <div class="flex items-center justify-between gap-2">
              <code class="text-xs font-medium text-highlighted">{{ attribute.name }}</code>
              <USwitch
                v-if="attribute.boolean"
                size="sm"
                :model-value="value(attribute) === 'true'"
                :aria-label="attribute.name"
                @update:model-value="set(attribute, $event ? 'true' : 'false')"
              />
            </div>
            <CodeText
              :text="interfaceText(attribute.description, locale)"
              :title="interfaceText(attribute.description, locale)"
              class="text-xs text-muted line-clamp-2 [&_code]:text-default"
            />
            <ChoiceRow
              v-if="attribute.values"
              :choices="attribute.values.map(choice => ({ value: choice, label: choice, active: value(attribute) === choice }))"
              @choose="set(attribute, value(attribute) === $event && attribute.default === undefined ? '' : $event)"
            />
            <UInput
              v-else-if="!attribute.boolean"
              size="sm"
              class="w-full"
              :model-value="value(attribute)"
              :placeholder="attribute.default"
              @update:model-value="set(attribute, String($event ?? ''))"
            />
          </section>
          <UButton
            v-if="folded"
            :label="t(showOthers ? 'editor.properties.fewer' : 'editor.properties.others', { count: folded })"
            :aria-expanded="showOthers"
            :icon="showOthers ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
            color="neutral"
            variant="link"
            size="xs"
            class="px-0"
            @click="() => { showOthers = !showOthers }"
          />
          <p
            v-if="groups?.inText.length"
            class="text-xs text-muted"
          >
            {{ t('editor.properties.inTextList') }}
            <template
              v-for="(attribute, index) in groups.inText"
              :key="attribute.name"
            >
              <code
                class="text-default"
                :title="interfaceText(attribute.description, locale)"
              >{{ attribute.name }}</code>{{ index < groups.inText.length - 1 ? ', ' : '.' }}
            </template>
          </p>
        </template>
      </div>
    </template>
  </UPopover>
</template>
