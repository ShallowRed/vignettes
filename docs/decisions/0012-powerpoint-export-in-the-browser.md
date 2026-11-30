---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0012 We export a deck as PowerPoint in the browser

## Context and problem

Where does the export of a deck as an editable PowerPoint file run? The master of the file needs the resolved values of the theme and the size of the text of each slide, which the rendered deck gives and the manifest of the theme does not. An instance runs as one Node process ([0004](0004-one-process-per-instance.md)), and an export on the server would need a headless browser to render the deck.

## Considered options

- `dom-to-pptx`, which turns the HTML elements of the page into PowerPoint shapes from their computed styles. Set aside because each block becomes a free text box with no placeholder, and its text then ignores the master when a person changes the layout of a slide.
- python-pptx, set aside because it needs Python, which no deployment has, and Aspose.Slides, set aside because it is paid and runs on Java.

## Decision

The export runs in the browser of the person who exports, on the rendered deck, as the PDF export does. `packages/pptx` writes the file from the model of the deck with pptxgenjs and reaches no resource itself: it imports `@vignettes/core`, pptxgenjs, jszip and pptx-embed-fonts, and receives the images through a `loadImage` function and the font as bytes. The browser side, `packages/nuxt/src/runtime/utils/pptx-export.ts`, measures the rendered slides, loads the images and the font of the theme, and downloads the file. `RevealPresentation.vue` loads that module by a dynamic import when the person runs the command, so the server bundle leaves the writer out.

We hold the choice of pptxgenjs as a trial, like the export itself, which `TRIAL_FEATURES` lists as `pptx-export`. We revise it if the exported files read badly in PowerPoint, Keynote or Google Slides on real decks, if an organisation asks for its official PowerPoint template, or if pptxgenjs stops being maintained or keeps a vulnerability without a fix; its last version, 4.0.1, dates from June 2025. If the trial shows that nobody exports, as the `deck-exported` events of format `pptx` tell, we retire the feature. We read these signs at each audit.

## Consequences

- No server writes the file, and an instance needs no headless browser.
- The writer runs in Node as well, so its tests read the XML of the file it writes without a browser.
- The export depends on what the browser of the person can load: an image that `loadImage` does not give becomes a frame with its alternative text, and with a link to its address when that address is http or https.
- A theme that imposes an official PowerPoint template would need `pptx-automizer`, which runs in Node only, and would move the writing of the file to the server for that theme.
- When the writer needs a resource, we add a function to `WritePptxOptions` of `packages/pptx/src/write.ts` and implement it in `pptx-export.ts`.

## Confirmation

- The block of `eslint.config.js` on `packages/pptx/src/**` refuses, in error, an import outside `@vignettes/core`, pptxgenjs, jszip and pptx-embed-fonts, and the globals `fetch`, `XMLHttpRequest`, `document`, `window`, `Image` and `navigator`.
- `test/unit/pptx-write.test.ts` writes the decks of `examples/` and its own fixture with `fetch` and `XMLHttpRequest` replaced by functions that throw, in error in the CI.
