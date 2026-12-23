# @vignettes/editor

The editor of a deck, as a Nuxt layer: the CodeMirror source with its toolbar, its completion and its outline, the panels « Propriétés », « Mise en page », symbols and help, the list of problems and the preview. The application of a host extends the layer, and a page of that host mounts `DeckEditor`: the edit page of the studio (`layers/studio/src/pages/edit/[slug].vue`) and the sandbox of the documentation site (`site/app/pages/sandbox/index.vue`).

```ts
export default defineNuxtConfig({
  extends: ['../../packages/editor'],
  modules: ['@nuxtjs/i18n', '@nuxt/ui', '@vignettes/nuxt'],
})
```

`DeckEditor` reaches no route of its host ([0035](../../docs/decisions/0035-the-editor-reaches-no-route-of-its-host.md)). The host gives it the text through `v-model` and what it reads from a server through its props, such as the list of the pictograms or the folders of the completion, and receives the images a person picks, or drops on the slide, through `upload-images`: without this listener, the toolbar offers no upload. `useImageInput` of `@vignettes/editor/image-input` inserts the images that a person picks, drops or pastes: the host gives it the function that keeps a file and returns its address, and `imageRefusal` of `@vignettes/editor/image-refusal` words the refusals that every host shares. A file dropped elsewhere on the page leaves the page in place. `documentSync` says who holds the CodeMirror document: the `v-model`, or an extension of the host such as a Yjs binding, passed in `documentExtensions`. The props and the slots are documented in `src/components/DeckEditor.vue`.

The editor reports each of its events to its `track` prop. `@vignettes/editor/events` declares them with their schemas, without Vue or Nuxt, so that a host checks an event before it sends it:

```ts
import { editorInsertedSchema, LayoutAppliedSchema, panelOpenedSchema } from '@vignettes/editor/events'

const events = {
  'editor-inserted': editorInsertedSchema({ imageSources: ['file'], imageVia: ['drop', 'paste'] }),
  'layout-applied': LayoutAppliedSchema,
  'panel-opened': panelOpenedSchema([]),
}
```

The `app.config.ts` of the layer sets, on every page of the host, the opacity of a disabled button and the width of a tooltip of Nuxt UI.

The layer adds its messages, in French and English, to the locales of the host through `@nuxtjs/i18n`. A page that carries `globalThis.__vignettesMissingMessages` before it loads writes each key a locale lacks to the console, for the end-to-end tests.
