# @vignettes/pptx

Writes a deck as a PowerPoint file. The titles, the text, the lists, the tables, the code, the columns and the images become PowerPoint elements that stay editable. Each slide takes a layout of the master, named after its role, Title, Section or Content, and after the placement and the size of its media, and writes its title in the title placeholder of that layout. The speaker notes become the notes of the slide.

```ts
import { writePptx } from '@vignettes/pptx'

const bytes = await writePptx({ slides, meta }, {
  resolveUrl: url => new URL(url, location.href).href,
  loadImage: async (url, { maxWidth }) => loadAsPng(url, maxWidth),
  transformText: frenchTypography,
  style: measuredStyle,
  font: { family: 'Quicksand', data: fontBytes },
})
```

`slides` and `meta` are the slides and the frontmatter a deck parser gives. The package runs in a browser and in Node, and reaches no resource itself: the host loads each image (`loadImage` returns a `data:` URL of a PNG, a JPEG or a GIF and its size, or nothing) and resolves each address. A host that keeps the images of the deck at other addresses gives them with `resolveImageUrl`; the links of the deck take `resolveUrl`.

`style` is the look of the deck as the host measured it on the rendered slides (`PptxStyle`): the size of a slide, the font, the colors, and the place of each element. The text boxes then take the places measured. Without `style`, the slides have a white surface and dark text, and the body goes in the placeholder of the layout. `font` is the font file of the theme, a TrueType, OpenType or WOFF file, which the file embeds: PowerPoint shows it on a computer that lacks the font.

A component the writer writes natively is listed in `NATIVE_COMPONENTS`; any other component of the deck contract, a story or a web page becomes a frame with its label and a link to its page, a `StoryFrame` that shows an image becomes that image with its caption, and an image the host cannot load becomes a frame with its text alternative.
