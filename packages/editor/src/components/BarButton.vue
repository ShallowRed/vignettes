<script setup lang="ts">
// A button that the classes of its bar reduce to its icon when the bar is
// narrow: a tooltip names it then. The tooltip follows the label the class
// shows or hides, so the width is written in the classes alone. The other
// attributes are those of a `UButton`.
defineOptions({ inheritAttrs: false })

defineProps<{ label: string }>()

const button = useTemplateRef<{ $el: HTMLElement }>('button')
const labelHidden = ref(true)
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!button.value)
    return
  const element = button.value.$el
  observer = new ResizeObserver(() => {
    labelHidden.value = !element.querySelector('[data-slot="label"]')?.checkVisibility()
  })
  observer.observe(element)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <UTooltip
    :text="label"
    :disabled="!labelHidden"
  >
    <UButton
      ref="button"
      v-bind="$attrs"
      :label="label"
      :aria-label="label"
    />
  </UTooltip>
</template>
