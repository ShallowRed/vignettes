# @vignettes/pptx

Turns a deck into a PowerPoint file. Titles, text, lists, tables, code, columns and images can be edited in PowerPoint. Speaker notes are kept.

The studio and the public trial page of the website both use this package, through [`pptx-export.ts`](../nuxt/src/runtime/utils/pptx-export.ts). Options are in `WritePptxOptions`, in [`src/write.ts`](src/write.ts).

This package downloads nothing: the page loads images and font, then hands them over. For the reasons, read [decision 0012, PowerPoint export in the browser](../../docs/decisions/0012-powerpoint-export-in-the-browser.md).

## What differs from the browser

- A diagram, a chart or a Storybook story becomes a box with its name or description, plus a link for a story.
- An image from another website that does not allow it (CORS) becomes a box with its description.
- A WOFF2 font is left out without a message, because PowerPoint cannot read it. TrueType, OpenType and WOFF fonts are included in the file.
