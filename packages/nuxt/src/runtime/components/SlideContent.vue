<script setup lang="ts">
import type { MDCRoot } from '@nuxtjs/mdc'
import type { PresentationMetadata, Slide } from '../types/presentation.ts'
import MDCRenderer from '@nuxtjs/mdc/runtime/components/MDCRenderer.vue'
import { isDeckUrl } from '@vignettes/core/deck'
import { behindMedia, resolveSlideMedia } from '@vignettes/core/render'
import { computed, inject } from 'vue'
import { useDeckImageUrl } from '../composables/useDeckImageUrl.ts'
import { useFrameAttributes } from '../composables/useFrameAttributes.ts'
import { DECK_IMAGE_URL, FRAME_STAND_IN, UNKNOWN_COMPONENT_LABEL } from '../config/injection-keys.ts'
import { keepKnownComponents, quicklinkParts } from '../utils/slide-rendering.ts'

const props = defineProps<{
  slide: Slide
  metadata: PresentationMetadata
  mdcComponents: Record<string, any>
}>()

const frameAttributes = useFrameAttributes()
const frameStandIn = inject(FRAME_STAND_IN, undefined)
const imageUrl = useDeckImageUrl()

// The `Slide` of the core carries the parsed trees as `unknown`, so it stays free of the
// renderer's types. This component is the renderer side, and names them once.
const known = computed(() => Object.keys(props.mdcComponents))
const label = inject(UNKNOWN_COMPONENT_LABEL, undefined)
const resolve = inject(DECK_IMAGE_URL, undefined)
const rendered = (tree: unknown) => tree ? keepKnownComponents(tree as MDCRoot, known.value, { label, resolve }) : undefined
const body = computed(() => rendered(props.slide.body) as MDCRoot)
const header = computed(() => rendered(props.slide.header))
const pretitle = computed(() => rendered(props.slide.pretitle))
const subtitle = computed(() => rendered(props.slide.subtitle))

// MDCRenderer reads `component` of its data as the root element of the slide
// and `mdc.components` as a map of tags: a deck's frontmatter gives neither.
const renderData = computed(() => Object.fromEntries(
  Object.entries(props.metadata ?? {}).filter(([key]) => key !== 'component' && key !== 'mdc'),
))

// Reveal draws an image behind the text as the slide background, which has no
// text alternative: the slide carries its description.
const behindDescription = computed(() => behindMedia(props.slide)?.alt)

// null when the slide has no media pane.
const mediaParts = computed(() =>
  resolveSlideMedia(props.slide.layout?.media, props.metadata ?? {}))

const parsedQuicklink = computed(() => {
  if (!props.slide.quicklink || !isDeckUrl(props.slide.quicklink.href))
    return null
  return {
    ...props.slide.quicklink,
    parts: quicklinkParts(props.slide.quicklink.text),
  }
})
</script>

<template>
  <template v-if="slide.fullSlide">
    <MDCRenderer
      :body="body"
      :data="renderData"
      :components="mdcComponents"
    />
  </template>

  <template v-else>
    <div
      v-if="behindDescription"
      role="img"
      class="slide-media-description"
      :aria-label="behindDescription"
    />

    <div class="slide-content-pane">
      <hgroup v-if="header?.children?.length && (pretitle || subtitle)">
        <div
          v-if="pretitle"
          class="slide-pretitle"
        >
          <MDCRenderer
            :body="pretitle"
            :data="renderData"
            :components="mdcComponents"
          />
        </div>
        <div class="slide-heading">
          <MDCRenderer
            :body="header"
            :data="renderData"
            :components="mdcComponents"
          />
        </div>
        <div
          v-if="subtitle"
          class="slide-subtitle"
        >
          <MDCRenderer
            :body="subtitle"
            :data="renderData"
            :components="mdcComponents"
          />
        </div>
      </hgroup>

      <header v-else-if="header?.children?.length">
        <MDCRenderer
          :body="header"
          :data="renderData"
          :components="mdcComponents"
        />
      </header>

      <article v-if="body?.children?.length">
        <MDCRenderer
          :body="body"
          :data="renderData"
          :components="mdcComponents"
        />
      </article>

      <p
        v-if="mediaParts?.hint"
        class="slide-media-hint"
      >
        {{ mediaParts.hint }}
      </p>
    </div>

    <aside
      v-if="mediaParts"
      class="slide-media-pane"
      :class="[
        `fit-${mediaParts.fit}`,
        `position-${mediaParts.position}`,
        { 'has-lightbox': mediaParts.hasLightbox, 'is-scaled': mediaParts.scaled, 'is-interactive': mediaParts.interactive },
      ]"
      :style="mediaParts.scaled ? { '--preview-width': `${mediaParts.viewport}px` } : undefined"
      :data-preview-link="mediaParts.previewLink"
      :data-preview-image="mediaParts.previewImage && imageUrl(mediaParts.previewImage)"
    >
      <component
        :is="frameStandIn"
        v-if="frameStandIn && mediaParts.type === 'iframe'"
        :name="mediaParts.component"
      />
      <iframe
        v-else-if="mediaParts.type === 'iframe'"
        v-bind="frameAttributes(mediaParts.src)"
        :title="mediaParts.alt"
        frameborder="0"
        allowfullscreen
      />
      <img
        v-else
        :src="imageUrl(mediaParts.src)"
        :class="`fit-${mediaParts.fit}`"
        :alt="mediaParts.alt"
      >
    </aside>

    <div
      v-if="parsedQuicklink"
      class="slide-quicklink-wrapper"
    >
      <template v-if="parsedQuicklink.parts">
        <span class="slide-quicklink-prefix">{{ parsedQuicklink.parts.prefix }}</span>
        <a
          :href="parsedQuicklink.href"
          class="slide-quicklink"
        >{{ parsedQuicklink.parts.label }} →</a>
      </template>
      <a
        v-else
        :href="parsedQuicklink.href"
        class="slide-quicklink"
      >{{ parsedQuicklink.text }} →</a>
    </div>
  </template>
</template>

<style scoped>
/* Slide structure lives in themes/shared/_reveal-patches.scss (shared with media-layout rules). */
</style>
