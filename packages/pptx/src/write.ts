import type { Slide } from '@vignettes/core/deck'
import type { SlideBrand } from '@vignettes/core/render'
import type { Block, Frame, Paragraph, ParagraphKind, Run, SlidePlan } from './blocks.ts'
import type { PptxFont } from './font.ts'
import type { Box, LayoutPlan } from './layout.ts'
import type { PptxMaster, PptxRoleStyle, PptxSlideBrand, PptxSlideStyle, PptxStyle } from './theme.ts'
import { deckBrand, deckMessages } from '@vignettes/core/render'
import { deckThemeName } from '@vignettes/core/theme'
import PptxGenJS from 'pptxgenjs'
import { cleanText, readSlide, runsText, shownSlides } from './blocks.ts'
import { conformPptx } from './conform.ts'
import { embedFont } from './font.ts'
import { blockSpace, columnBoxes, flow, layoutFor, paragraphSize, paragraphSpace } from './layout.ts'
import { pptxMaster, slideMaster } from './theme.ts'

/** An image the host loaded: a `data:` URL of a PNG, a JPEG or a GIF, and its size in pixels. */
export interface PptxImage {
  data: string
  width: number
  height: number
}

export interface WritePptxOptions {
  /** Loads the image at a resolved address, at most `maxWidth` pixels wide; none when it cannot. */
  loadImage: (url: string, options: { maxWidth: number }) => Promise<PptxImage | undefined>
  /** The absolute address of an address of the deck. */
  resolveUrl: (url: string) => string
  /** The absolute address an image source of the deck is loaded from, `resolveUrl` without it. */
  resolveImageUrl?: (src: string) => string
  /** The French orthotypography, for a French deck. */
  transformText?: (text: string) => string
  /** The look of the deck, measured on its rendered slides; a fixed master without it. */
  style?: PptxStyle
  /** The font of the theme, embedded in the file: the slides name its family. */
  font?: PptxFont
}

/** The deck to write: its slides and its frontmatter, read without trusting its values. */
export interface PptxDeck {
  slides: readonly Slide[]
  meta: Readonly<Record<string, unknown>>
}

// A PowerPoint slide is 13.333 inches wide at 16:9; the deck keeps its own ratio.
const SLIDE_INCHES = 13.333

interface Writer {
  pptx: PptxGenJS
  master: PptxMaster
  /** Slide pixels to inches, and to points. */
  inch: (px: number) => number
  point: (px: number) => number
  /** The images of the deck by their address as written: the resolved address, and the image when the host loaded it. */
  images: Map<string, { url?: string, image?: PptxImage }>
  /** The bloc marque of the deck, its title in capitals as the DSFR writes it. */
  brand?: SlideBrand
}

function boxInches(writer: Writer, box: Box): { x: number, y: number, w: number, h: number } {
  return { x: writer.inch(box.x), y: writer.inch(box.y), w: writer.inch(box.w), h: writer.inch(box.h) }
}

function textProps(runs: readonly Run[], writer: Writer, base: Partial<PptxGenJS.TextPropsOptions> = {}): PptxGenJS.TextProps[] {
  const props: PptxGenJS.TextProps[] = runs.map(run => ({
    text: run.text,
    options: {
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.code ? { fontFace: writer.master.mono } : {}),
      ...(run.href ? { hyperlink: { url: run.href }, color: writer.master.link } : {}),
    },
  }))
  // A line break inside a paragraph: pptxgenjs writes it before the next run, in the same paragraph.
  runs.forEach((run, index) => {
    if (run.newline && props[index + 1])
      props[index + 1]!.options = { ...props[index + 1]!.options, softBreakBefore: true }
  })
  if (!props.length)
    props.push({ text: '', options: {} })
  // Paragraph options go on the first run: on a later run, pptxgenjs opens a new paragraph.
  props[0]!.options = { ...base, ...props[0]!.options }
  return props
}

// A quote and its author, or a run of list items, read as one group; a change of kind opens a new group, apart by the block space.
function opensGroup(previous: ParagraphKind | undefined, kind: ParagraphKind): boolean {
  if (previous === undefined || previous === kind)
    return false
  return !(previous === 'quote' && kind === 'caption') && !((previous === 'text' || previous === 'lead') && kind === 'item')
}

/**
 * The runs of the paragraphs of a text block. On a surface with its own text
 * color, a dark section or a veil, every paragraph takes that color.
 */
function paragraphProps(paragraphs: readonly Paragraph[], writer: Writer, color: string, base: number): PptxGenJS.TextProps[] {
  const { master } = writer
  const ownSurface = color !== master.text
  return paragraphs.flatMap((paragraph, index) => {
    const size = paragraphSize(paragraph, master, base)
    const kindColor = ownSurface
      ? color
      : paragraph.kind === 'highlight' ? master.accent : paragraph.kind === 'quote' ? master.quote.color : paragraph.kind === 'caption' ? master.mention : color
    const options: Partial<PptxGenJS.TextPropsOptions> = {
      fontSize: writer.point(size),
      color: kindColor,
      paraSpaceAfter: writer.point(paragraphSpace(size)),
      ...(opensGroup(paragraphs[index - 1]?.kind, paragraph.kind) ? { paraSpaceBefore: writer.point(blockSpace(base)) } : {}),
      ...(paragraph.kind === 'item' ? { bullet: paragraph.ordered ? { type: 'number' } : true, indentLevel: paragraph.level ?? 0 } : {}),
      ...(paragraph.kind === 'heading' || paragraph.kind === 'highlight' || (paragraph.kind === 'quote' && master.quote.bold) ? { bold: true } : {}),
      ...((paragraph.kind === 'quote' && master.quote.italic) || paragraph.kind === 'caption' ? { italic: true } : {}),
    }
    const runs = textProps(paragraph.runs, writer, options)
    for (const run of runs.slice(1))
      run.options = { fontSize: options.fontSize, color: kindColor, ...run.options }
    runs.at(-1)!.options = { ...runs.at(-1)!.options, breakLine: true }
    return runs
  })
}

/** The box of the slide number, at the bottom right. */
function slideNumberBox({ width, height, padding }: PptxMaster): Box {
  return { x: width - padding.x - width * 0.04, y: height * 0.93, w: width * 0.04, h: height * 0.05 }
}

// The number of a slide also becomes that of the master in pptxgenjs, and a number without margins takes those of the master: each one names its own, in points.
function slideNumber(writer: Writer, color: string, box = slideNumberBox(writer.master)): PptxGenJS.SlideNumberProps {
  return { ...boxInches(writer, box), fontFace: writer.master.font, fontSize: writer.point(writer.master.sizes.small), color, align: 'right', valign: 'top', margin: [3.6, 7.2, 3.6, 7.2] }
}

/** The slide number over an image: white under a veil, or in the color of its layout on a plate of the surface of the slide. */
function writeNumberOnImage(writer: Writer, slide: PptxGenJS.Slide, { background, text }: PptxRoleStyle, veiled: boolean): void {
  const { master } = writer
  if (veiled) {
    slide.slideNumber = slideNumber(writer, master.onVeil)
    return
  }
  const { x, y, w, h } = slideNumberBox(master)
  const size = master.sizes.small
  const plate = { x: x + w - size * 2.4, y: y + (h - size * 1.8) / 2, w: size * 2.4, h: size * 1.8 }
  slide.addShape('rect', { ...boxInches(writer, plate), fill: { color: background }, line: { type: 'none' } })
  slide.slideNumber = { ...slideNumber(writer, text, plate), align: 'center', valign: 'middle', margin: 0 }
}

function defineLayout(writer: Writer, layout: LayoutPlan): void {
  const { master } = writer
  const role = master.roles[layout.role]
  const image = role.backgroundImage ? writer.images.get(role.backgroundImage)?.image : undefined
  writer.pptx.defineSlideMaster({
    title: layout.name,
    background: image ? { data: image.data } : { color: role.background },
    ...(master.slideNumber ? { slideNumber: slideNumber(writer, role.text) } : {}),
    objects: [
      { placeholder: { options: { name: 'title', type: 'title', ...boxInches(writer, layout.title), fontFace: master.font, fontSize: writer.point(role.titleSize), bold: role.titleBold, color: role.title, align: 'left', valign: 'bottom', margin: 0 }, text: '' } },
      { placeholder: { options: { name: 'body', type: 'body', ...boxInches(writer, layout.body), fontFace: master.font, fontSize: writer.point(master.sizes.body), color: role.text, align: 'left', valign: 'top', margin: 0 }, text: '' } },
    ],
  })
}

function writeFrame(writer: Writer, slide: PptxGenJS.Slide, box: Box, frame: Frame): void {
  const { master } = writer
  slide.addShape('rect', { ...boxInches(writer, box), fill: { color: master.frame.surface }, line: { color: master.frame.line, width: 1 } })
  const runs: PptxGenJS.TextProps[] = [{ text: frame.label, options: { bold: true, breakLine: Boolean(frame.href) } }]
  if (frame.href)
    runs.push({ text: frame.href, options: { hyperlink: { url: frame.href }, color: master.accent, fontSize: writer.point(master.sizes.small) } })
  slide.addText(runs, { ...boxInches(writer, box), align: 'center', valign: 'middle', fontFace: master.font, fontSize: writer.point(master.sizes.body * 0.8), color: master.frame.text, margin: writer.point(12) })
}

function writeImage(writer: Writer, slide: PptxGenJS.Slide, box: Box, src: string, alt: string, fit: 'cover' | 'contain' = 'contain'): void {
  const { url, image } = writer.images.get(src) ?? {}
  if (!image) {
    writeFrame(writer, slide, box, { label: alt || src.split('/').pop() || 'Image', href: url && /^https?:/i.test(url) ? url : undefined })
    return
  }
  const ratio = image.width / image.height
  if (fit === 'cover') {
    // The image covers the box, cropped around its center: pptxgenjs reads the
    // ratio of the image from `w` and `h`, and the box from `sizing`.
    slide.addImage({ data: image.data, ...boxInches(writer, box), h: writer.inch(box.w / ratio), altText: alt, sizing: { type: 'cover', w: writer.inch(box.w), h: writer.inch(box.h) } })
    return
  }
  let { x, y, w, h } = box
  if (w / h > ratio) {
    const width = h * ratio
    x += (w - width) / 2
    w = width
  }
  else {
    const height = w / ratio
    y += (h - height) / 2
    h = height
  }
  slide.addImage({ data: image.data, ...boxInches(writer, { x, y, w, h }), altText: alt })
}

function writeBlocks(writer: Writer, slide: PptxGenJS.Slide, blocks: readonly Block[], box: Box, color: string, base: number, bodyPlaceholder: boolean): void {
  const { master } = writer
  const boxes = flow(blocks, box, master, base)
  blocks.forEach((block, index) => {
    const placed = boxes[index]!
    switch (block.kind) {
      case 'text': {
        const text = paragraphProps(block.paragraphs, writer, color, base)
        if (bodyPlaceholder && index === 0)
          slide.addText(text, { placeholder: 'body' })
        else
          slide.addText(text, { ...boxInches(writer, placed), fontFace: master.font, valign: 'top', margin: 0 })
        break
      }
      case 'code':
        slide.addText(block.text, { ...boxInches(writer, placed), fontFace: master.mono, fontSize: writer.point(master.sizes.code), color: master.code.text, fill: { color: master.code.surface }, valign: 'top', margin: writer.point(master.sizes.code * 0.6) })
        break
      case 'table': {
        const columns = Math.max(1, ...block.rows.map(row => row.length))
        const { headSurface, headText, line } = master.table
        // The first row is the head of the table, in the colors of the theme when it has them.
        const head: PptxGenJS.TableCellProps = headSurface ? { fill: { color: headSurface }, color: headText, bold: true } : { bold: true }
        const rows = block.rows.map((row, at) => Array.from({ length: columns }, (_, cell) => ({ text: textProps(row[cell] ?? [], writer), ...(at === 0 ? { options: head } : {}) })))
        slide.addTable(rows, { ...boxInches(writer, placed), h: undefined, fontFace: master.font, fontSize: writer.point(base * 0.85), color, border: { type: 'solid', pt: 0.75, color: line }, margin: writer.point(base * 0.4), autoPage: false })
        break
      }
      case 'image': {
        const captionHeight = block.caption.length ? base * 2 : 0
        writeImage(writer, slide, { ...placed, h: placed.h - captionHeight }, block.src, block.alt)
        if (captionHeight)
          slide.addText(paragraphProps(block.caption, writer, color, base), { ...boxInches(writer, { ...placed, y: placed.y + placed.h - captionHeight, h: captionHeight }), fontFace: master.font, align: 'center', margin: 0 })
        break
      }
      case 'columns': {
        const boxes = columnBoxes({ ...placed, h: Math.max(placed.h, box.y + box.h - placed.y) }, block.columns.length)
        block.columns.forEach((column, at) => {
          writeBlocks(writer, slide, column, boxes[at]!, color, base, false)
        })
        break
      }
      case 'frame':
        writeFrame(writer, slide, placed, block.frame)
        break
    }
  })
}

/** The bloc marque where the slide shows it: its plate, its images, its title and the logo of the operator. */
function writeBrand(writer: Writer, slide: PptxGenJS.Slide, shown: PptxSlideBrand): void {
  const { master, brand } = writer
  if (!brand)
    return
  if (shown.plate)
    slide.addShape('rect', { ...boxInches(writer, shown.plate.box), fill: { color: shown.plate.color }, line: { type: 'none' } })
  for (const { src, alt, box } of shown.images) {
    if (writer.images.get(src)?.image)
      writeImage(writer, slide, box, src, alt)
  }
  // The box is a little wider than the measured title, whose lines another renderer may set a few pixels longer.
  const box = { ...shown.title.box, w: shown.title.box.w * 1.05 }
  const lines = brand.lines.map((text, index) => ({ text, options: { breakLine: index < brand.lines.length - 1 } }))
  slide.addText(lines, { ...boxInches(writer, box), fontFace: master.font, fontSize: writer.point(master.sizes.brand), bold: true, color: shown.title.color ?? master.text, ...(shown.title.lineHeight ? { lineSpacing: writer.point(shown.title.lineHeight) } : {}), valign: 'top', margin: 0 })
  if (brand.operator && shown.operator)
    writeImage(writer, slide, shown.operator, brand.operator.src, brand.operator.alt)
}

/** The link pinned at the bottom, after the question that introduces it, with the arrow the page writes. On a plate, it stands in the middle of it. */
function writeQuicklink(writer: Writer, slide: PptxGenJS.Slide, quicklink: NonNullable<SlidePlan['quicklink']>, box: Box, { text, link, halo, plate }: NonNullable<PptxSlideStyle['quicklink']>): void {
  const runs: PptxGenJS.TextProps[] = [
    ...(quicklink.prefix ? [{ text: `${quicklink.prefix} `, options: { color: text } }] : []),
    { text: `${quicklink.label}\u00A0→`, options: { color: link, ...(quicklink.href ? { hyperlink: { url: quicklink.href } } : {}) } },
  ]
  if (plate)
    slide.addShape('rect', { ...boxInches(writer, plate.box), fill: { color: plate.color }, line: { type: 'none' } })
  slide.addText(runs, {
    ...boxInches(writer, plate?.box ?? box),
    fontFace: writer.master.font,
    fontSize: writer.point(writer.master.sizes.quicklink),
    margin: 0,
    ...(plate ? { align: 'center', valign: 'middle', wrap: false } : { valign: 'bottom' }),
    ...(halo ? { glow: { size: 4, color: writer.master.veil, opacity: 0.6 } } : {}),
  })
}

function writeSlide(writer: Writer, plan: SlidePlan, layout: LayoutPlan, boxes: PptxSlideStyle | undefined, sectionTitle?: string): void {
  const { master } = writer
  const slide = writer.pptx.addSlide({ masterName: layout.name, ...(sectionTitle ? { sectionTitle } : {}) })
  const role = master.roles[plan.role]
  const veiled = plan.background?.veil !== undefined
  const color = veiled ? master.onVeil : role.text

  if (plan.background) {
    const image = writer.images.get(plan.background.src)?.image
    const full = { x: 0, y: 0, w: master.width, h: master.height }
    // The image is the first shape of the slide, cropped to cover it as Reveal does.
    if (image)
      writeImage(writer, slide, full, plan.background.src, '', 'cover')
    if (plan.background.veil !== undefined)
      slide.addShape('rect', { ...boxInches(writer, full), fill: { color: master.veil, transparency: Math.round((1 - plan.background.veil) * 100) }, line: { type: 'none' } })
    else if (plan.media === undefined && image && plan.role === 'content')
      slide.addShape('rect', { ...boxInches(writer, { x: layout.body.x - 24, y: layout.title.y - 12, w: layout.body.w + 48, h: layout.body.y + layout.body.h - layout.title.y + 24 }), fill: { color: role.background, transparency: 12 }, line: { type: 'none' } })
  }

  if (!plan.titleHidden && plan.title.length) {
    const title = textProps(plan.title, writer)
    title.forEach(run => run.options = { fontSize: writer.point(role.titleSize), ...(veiled ? { color: master.onVeil } : {}), ...run.options })
    slide.addText(title, { placeholder: 'title' })
  }
  if (plan.pretitle.length) {
    // The title sits at the bottom of its box, so the top of the box holds the pretitle.
    const box = boxes?.pretitle ? atLeastAsWide(boxes.pretitle, layout.title) : { x: layout.title.x, y: layout.title.y, w: layout.title.w, h: master.sizes.pretitle * 1.6 }
    slide.addText(textProps(plan.pretitle, writer), { ...boxInches(writer, box), fontFace: master.font, fontSize: writer.point(master.sizes.pretitle), color: veiled ? color : master.pretitle, margin: 0 })
  }

  if (plan.subtitle.length && boxes?.subtitle) {
    const { box, color: own, italic } = boxes.subtitle
    slide.addText(textProps(plan.subtitle, writer), { ...boxInches(writer, atLeastAsWide(box, layout.title)), fontFace: master.font, fontSize: writer.point(master.sizes.subtitle), color: own ?? color, italic, valign: 'middle', margin: 0 })
  }

  if (plan.media && layout.media) {
    if (plan.media.image)
      writeImage(writer, slide, layout.media, plan.media.image.src, plan.media.image.alt, plan.media.image.fit)
    else if (plan.media.frame)
      writeFrame(writer, slide, layout.media, plan.media.frame)
  }

  // A body the host measured keeps its place on the rendered slide, in text boxes; the body placeholder holds an estimated one.
  // An image or a frame takes the height left in the body box: its body keeps the box of the layout.
  const blocks = boxes?.subtitle ? plan.body : withSubtitle(plan)
  const body = (blocks.some(sharesHeight) ? undefined : boxes?.body) ?? below(layout.body, boxes?.subtitle?.box ?? boxes?.title, master)
  writeBlocks(writer, slide, blocks, body, color, master.sizes.body, body === layout.body && blocks[0]?.kind === 'text')

  if (plan.quicklink) {
    // In the column of the text, up to the slide number; its lines go up from the line of that number.
    const { x, w } = layout.title
    const right = Math.min(x + w + master.padding.x, slideNumberBox(master).x)
    const box = { ...slideNumberBox(master), x, w: right - x }
    writeQuicklink(writer, slide, plan.quicklink, box, { ...boxes?.quicklink, text: boxes?.quicklink?.text ?? color, link: boxes?.quicklink?.link ?? master.link })
  }
  if (boxes?.brand)
    writeBrand(writer, slide, boxes.brand)
  if (master.slideNumber && plan.numberOnImage)
    writeNumberOnImage(writer, slide, role, veiled)
  if (plan.notes)
    slide.addNotes(plan.notes)
}

/**
 * The part of a box under another one: under the bloc marque, the title of a
 * slide reaches into the box of the body. It keeps a tenth of the slide, past
 * the bottom of the box when the title leaves less.
 */
function below(box: Box, above: Box | undefined, { height }: PptxMaster): Box {
  const y = above ? above.y + above.h : 0
  return y > box.y ? { ...box, y, h: Math.max(height * 0.1, box.y + box.h - y) } : box
}

/**
 * A measured box as wide as the column of the text: on a title or a section
 * slide, a heading is as wide as its text, and another renderer would wrap it.
 */
function atLeastAsWide(box: Box, column: Box): Box {
  return { ...box, w: Math.max(box.w, column.w) }
}

/** The body opened by the subtitle, whose place the host did not measure. */
function withSubtitle(plan: SlidePlan): Block[] {
  if (!plan.subtitle.length)
    return plan.body
  const subtitle: Paragraph = { kind: 'subtitle', runs: plan.subtitle }
  const [first, ...others] = plan.body
  return first?.kind === 'text'
    ? [{ ...first, paragraphs: [subtitle, ...first.paragraphs] }, ...others]
    : [{ kind: 'text', paragraphs: [subtitle] }, ...plan.body]
}

/** Whether a block takes a share of the height left in its box: an image or a frame, in the body or in a column. */
function sharesHeight(block: Block): boolean {
  return block.kind === 'image' || block.kind === 'frame' || (block.kind === 'columns' && block.columns.some(column => column.some(sharesHeight)))
}

/**
 * A layout with the boxes of a measured slide. The title box keeps the bottom
 * of the measured title and grows upward, as a heading of two lines does.
 */
function measuredLayout(layout: LayoutPlan, boxes: PptxSlideStyle | undefined): LayoutPlan {
  const title = boxes?.title
  const bottom = title ? title.y + title.h : 0
  const top = title ? Math.max(0, Math.min(title.y, bottom - layout.title.h)) : 0
  return {
    ...layout,
    ...(title ? { title: atLeastAsWide({ ...title, y: top, h: bottom - top }, layout.title) } : {}),
    ...(boxes?.media && layout.media ? { media: boxes.media } : {}),
  }
}

/** A name the set does not hold yet, numbered after its first use; the set keeps it. */
function uniqueName(name: string, taken: Set<string>): string {
  let unique = name
  for (let count = 2; taken.has(unique); count++)
    unique = `${name} (${count})`
  taken.add(unique)
  return unique
}

/** The image addresses a slide shows: its body images, its media and its background. */
function imageSources(plan: SlidePlan): string[] {
  const sources: string[] = []
  const visit = (blocks: readonly Block[]) => {
    for (const block of blocks) {
      if (block.kind === 'image')
        sources.push(block.src)
      else if (block.kind === 'columns')
        block.columns.forEach(visit)
    }
  }
  visit(plan.body)
  if (plan.media?.image)
    sources.push(plan.media.image.src)
  if (plan.background)
    sources.push(plan.background.src)
  return sources
}

/**
 * Writes a deck as a PowerPoint file: a slide per slide shown, its title and
 * body in the placeholders of its layout, its notes as speaker notes.
 */
export async function writePptx(deck: PptxDeck, options: WritePptxOptions): Promise<ArrayBuffer> {
  const meta = deck.meta
  const master = pptxMaster(meta, options.style, options.font)
  const lang = typeof meta.lang === 'string' && meta.lang ? meta.lang : 'fr'
  const transformText = options.transformText ?? ((text: string) => text)
  const plans = shownSlides(deck.slides).map(slide => readSlide(slide, { meta, lang, resolveUrl: options.resolveUrl, transformText }))

  const pptx = new PptxGenJS()
  const scale = SLIDE_INCHES / master.width
  const brand = deckBrand({ ...meta, theme: deckThemeName(meta) })
  const writer: Writer = {
    pptx,
    master,
    inch: px => px * scale,
    point: px => Math.round(px * scale * 72 * 10) / 10,
    images: new Map(),
    brand: brand && { ...brand, lines: brand.lines.map(line => cleanText(line).toUpperCase()) },
  }
  pptx.defineLayout({ name: 'DECK', width: SLIDE_INCHES, height: master.height * scale })
  pptx.layout = 'DECK'
  pptx.theme = { headFontFace: master.font, bodyFontFace: master.font }
  const title = typeof meta.title === 'string' ? cleanText(meta.title.trim()) : ''
  if (title)
    pptx.title = title

  const roleImages = Object.values(master.roles).flatMap(role => role.backgroundImage ? [role.backgroundImage] : [])
  const measured = options.style?.slides?.length === plans.length ? options.style.slides : undefined
  const brandImages = (measured ?? []).flatMap(slide => slide?.brand ? [...slide.brand.images.map(image => image.src), ...(brand?.operator ? [brand.operator.src] : [])] : [])
  for (const src of new Set([...roleImages, ...brandImages, ...plans.flatMap(imageSources)])) {
    let url: string | undefined
    try {
      url = (options.resolveImageUrl ?? options.resolveUrl)(src)
      writer.images.set(src, { url, image: await options.loadImage(url, { maxWidth: master.width * 2 }) })
    }
    catch {
      writer.images.set(src, { url })
    }
  }

  const layouts = plans.map((plan, index) => measuredLayout(layoutFor(plan.role, plan.media, master), measured?.[index]))
  const writers = plans.map((plan, index) => {
    // Without a measure, a link takes the color of the text on a surface that has its own.
    const text = plan.background?.veil === undefined ? master.roles[plan.role].text : master.onVeil
    const link = measured?.[index]?.link ?? (text === master.text ? undefined : text)
    return { ...writer, master: slideMaster(master, plan.role, { sizes: measured?.[index]?.sizes, link }) }
  })
  // A layout of the file takes the boxes and the text sizes of its first slide.
  const defined = new Set<string>()
  layouts.forEach((layout, index) => {
    if (!defined.has(layout.name))
      defineLayout(writers[index]!, layout)
    defined.add(layout.name)
  })

  // Every slide names its section: pptxgenjs gives a slide without one a section of its own.
  const sectioned = plans.some(plan => plan.section)
  const sectionTitles = new Set<string>()
  let sectionTitle: string | undefined
  plans.forEach((plan, index) => {
    if (sectioned && (index === 0 || plan.section)) {
      const name = (index === 0 && !plan.section ? title || runsText(plan.title) : runsText(plan.title)) || deckMessages(lang).untitled
      sectionTitle = uniqueName(name, sectionTitles)
      pptx.addSection({ title: sectionTitle })
    }
    writeSlide(writers[index]!, plan, layouts[index]!, measured?.[index], sectionTitle)
  })

  const bytes = await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer
  return await conformPptx(options.font ? await embedFont(bytes, options.font) : bytes, layouts.map(layout => boxInches(writer, layout.title)))
}
