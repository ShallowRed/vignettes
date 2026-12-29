# @vignettes/editor

The deck editor: Markdown source, toolbar, side panels and preview. A deck is a set of slides written in Markdown.

This package is a Nuxt layer used by two pages, and a change here changes both:

- `layers/studio/src/pages/edit/[slug].vue`, the editor of the studio
- `site/app/pages/sandbox/index.vue`, the public trial page of the website

Start from `src/components/DeckEditor.vue`, which documents its props, events and slots.

## No server calls

The editor calls no server. The page that uses it passes data through props and listens to its events: see [decision 0035](../../docs/decisions/0035-the-editor-reaches-no-route-of-its-host.md). For example, without a listener for `upload-images`, there is no button to upload an image.

## Effects outside the editor

`src/app.config.ts` changes how disabled buttons, alerts and tooltips look in the whole application that uses the layer.

## Texts

The texts of the editor are in `i18n/locales`, in French and English.
