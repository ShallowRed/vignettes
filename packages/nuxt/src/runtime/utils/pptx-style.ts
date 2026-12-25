// The look of the rendered deck, read for the PowerPoint export: the computed
// styles of its slides, and of probe elements laid in a slide for the elements
// the deck does not hold. The one module of the export that reads the DOM.

import type { Box, PptxRoleStyle, PptxSlideBrand, PptxSlideStyle, PptxStyle, SlideRole } from '@vignettes/pptx'
import { fontFamilies, fontName, ROLE_LEVELS } from '@vignettes/pptx'

let canvasContext: CanvasRenderingContext2D | null | undefined

/** A CSS color as six hexadecimal digits, through a canvas that reads any syntax; none for a color mostly transparent. */
function hex(color: string | undefined): string | undefined {
  if (!color)
    return undefined
  canvasContext ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!canvasContext)
    return undefined
  canvasContext.clearRect(0, 0, 1, 1)
  canvasContext.fillStyle = 'rgba(0, 0, 0, 0)'
  canvasContext.fillStyle = color
  canvasContext.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, a = 0] = canvasContext.getImageData(0, 0, 1, 1).data
  if (a < 128)
    return undefined
  return [r, g, b].map(channel => channel.toString(16).padStart(2, '0')).join('').toUpperCase()
}

/** A length in pixels; none for a length the browser does not give. */
function px(value: string | undefined): number | undefined {
  const length = Number.parseFloat(value ?? '')
  return Number.isFinite(length) && length > 0 ? length : undefined
}

// The monospace fonts PowerPoint has on Windows and on macOS.
const OFFICE_MONO = ['Consolas', 'Courier New']

/** The first monospace font of a code stack that PowerPoint has; none when the stack names none. */
function officeMono(stack: string): string | undefined {
  const families = fontFamilies(stack).map(family => family.toLowerCase())
  return OFFICE_MONO.find(font => families.includes(font.toLowerCase()))
}

/** The elements of `html` laid, hidden, in `host`; the caller removes them. */
function hiddenIn(host: Element, html: string): HTMLElement {
  const holder = document.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;inset:0;'
  holder.innerHTML = html
  host.append(holder)
  return holder
}

/** The computed styles of the elements of `html` laid, hidden, in `host`: one per selector. */
function probe(host: Element, html: string, selectors: readonly string[]): CSSStyleDeclaration[] {
  const holder = hiddenIn(host, html)
  try {
    return selectors.map((selector) => {
      const element = holder.querySelector(selector)
      // Copy the values: the declaration of an element follows it out of the page.
      const style = getComputedStyle(element ?? holder)
      const copy = document.createElement('div').style
      for (const name of style)
        copy.setProperty(name, style.getPropertyValue(name))
      return copy
    })
  }
  finally {
    holder.remove()
  }
}

function backgroundImage(style: CSSStyleDeclaration): string | undefined {
  return style.backgroundImage.match(/url\((["']?)(.*?)\1\)/)?.[2]
}

/** The title of a slide: a `##` or a `###` opens a content slide. */
function titleOf(section: Element): HTMLElement | undefined {
  return section.querySelector<HTMLElement>(':scope > .slide-content-pane :is(h1, h2, h3)') ?? undefined
}

/** The first slide of this kind, the slide itself or its background layer: a slide under a veil, whose text is white, comes last. */
function firstSlide(root: HTMLElement, kind: string): HTMLElement | undefined {
  return root.querySelector<HTMLElement>(`${kind}:not(.media-veil)`) ?? root.querySelector<HTMLElement>(kind) ?? undefined
}

function roleStyle(root: HTMLElement, role: SlideRole, page: string | undefined): Partial<PptxRoleStyle> | undefined {
  const level = ROLE_LEVELS[role]
  const section = firstSlide(root, `.slides section.slide-${level}`)
  if (!section)
    return undefined
  const sectionStyle = getComputedStyle(section)
  const layer = firstSlide(root, `.backgrounds .slide-background.slide-${level}`)
  const layerStyle = layer ? getComputedStyle(layer) : undefined
  const heading = titleOf(section)
  const headingStyle = heading ? getComputedStyle(heading) : sectionStyle
  const text = hex(sectionStyle.color)
  return {
    background: hex(layerStyle?.backgroundColor) ?? page,
    backgroundImage: layerStyle && backgroundImage(layerStyle),
    title: hex(headingStyle.color) ?? text,
    titleSize: px(headingStyle.fontSize),
    titleBold: Number(headingStyle.fontWeight) >= 600,
    text,
  }
}

/** The elements that hold a box: an element with `display: contents` gives its children. */
function laidOut(element: Element): Element[] {
  return getComputedStyle(element).display === 'contents' ? [...element.children].flatMap(laidOut) : [element]
}

/** The box of the elements, in slide pixels from the top left corner of `section`; none when they take no space. */
function boxOf(elements: readonly Element[], section: DOMRect, scale: number): Box | undefined {
  // An element visually hidden, a heading the slide hides for instance, keeps a box of a pixel.
  const rects = elements.flatMap(laidOut).map(element => element.getBoundingClientRect()).filter(rect => rect.width > 2 && rect.height > 2)
  if (!rects.length)
    return undefined
  const left = Math.min(...rects.map(rect => rect.left))
  const top = Math.min(...rects.map(rect => rect.top))
  const right = Math.max(...rects.map(rect => rect.right))
  const bottom = Math.max(...rects.map(rect => rect.bottom))
  return { x: (left - section.left) * scale, y: (top - section.top) * scale, w: (right - left) * scale, h: (bottom - top) * scale }
}

/** The part of a box inside a slide of this size: a photo runs past its slide to the edge of the screen. */
function onSlide(box: Box, width: number, height: number): Box {
  const x = Math.max(0, box.x)
  const y = Math.max(0, box.y)
  return { x, y, w: Math.min(width, box.x + box.w) - x, h: Math.min(height, box.y + box.h) - y }
}

const IMAGE_DENSITY = 4

/** The background of an element of this size, as the address of an SVG the browser draws: the DSFR draws Marianne and the motto as backgrounds. */
function backgroundAddress(style: CSSStyleDeclaration, { w, h }: Box): string {
  const drawn = ['background-image', 'background-size', 'background-position', 'background-repeat']
    .map(name => `${name}:${style.getPropertyValue(name)}`)
    .join(';')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * IMAGE_DENSITY}" height="${h * IMAGE_DENSITY}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;height:${h}px;${drawn}"></div></foreignObject></svg>`)}`
}

/** The box an image fills inside its element, smaller than it, on the left and in the middle: the theme sets `object-fit: scale-down`. */
function scaledDown(image: HTMLImageElement, box: Box): Box {
  const { naturalWidth, naturalHeight } = image
  if (!naturalWidth || !naturalHeight)
    return box
  const scale = Math.min(1, box.w / naturalWidth, box.h / naturalHeight)
  const h = naturalHeight * scale
  return { x: box.x, y: box.y + (box.h - h) / 2, w: naturalWidth * scale, h }
}

/** The bloc marque of a slide, in the markup of `SlideBrand.vue`; none under a theme that hides it. */
function slideBrand(section: HTMLElement, rect: DOMRect, scale: number): PptxSlideBrand | undefined {
  const header = section.querySelector<HTMLElement>(':scope > .slide-brand')
  const mark = header?.querySelector<HTMLElement>('.slide-brand__mark')
  const box = mark && boxOf([mark], rect, scale)
  if (!header || !mark || !box)
    return undefined
  const [before, after] = ['::before', '::after'].map(part => getComputedStyle(mark, part)) as [CSSStyleDeclaration, CSSStyleDeclaration]
  // Marianne opens the box and the motto closes it, the title between them.
  const marianne = { x: box.x, y: box.y, w: px(before.width) ?? 0, h: px(before.height) ?? 0 }
  const mottoHeight = px(after.paddingTop) ?? 0
  const motto = { x: box.x, y: box.y + box.h - mottoHeight, w: box.w, h: mottoHeight }
  const top = marianne.y + marianne.h + (px(before.marginBottom) ?? 0)
  const images = ([[before, marianne, 'Marianne'], [after, motto, 'Liberté, Égalité, Fraternité']] as const)
    .filter(([style, { w, h }]) => w && h && style.backgroundImage !== 'none')
    .map(([style, place, alt]) => ({ src: backgroundAddress(style, place), alt, box: place }))
  const operator = header.querySelector<HTMLImageElement>('.slide-brand__operator')
  const operatorBox = operator && boxOf([operator], rect, scale)
  const plate = hex(getComputedStyle(header).backgroundColor)
  const markStyle = getComputedStyle(mark)
  const plateBox = boxOf([header], rect, scale)
  return {
    title: { box: { x: box.x, y: top, w: box.w, h: motto.y - top }, color: hex(markStyle.color), lineHeight: px(markStyle.lineHeight) },
    images,
    ...(operator && operatorBox ? { operator: scaledDown(operator, operatorBox) } : {}),
    ...(plate && plateBox ? { plate: { box: plateBox, color: plate } } : {}),
  }
}

/**
 * Where the parts of a slide and its bloc marque sit, scaled from the window to
 * the slide. A slide out of the layout has no boxes.
 */
function slideBoxes(section: HTMLElement, width: number | undefined): PptxSlideStyle | undefined {
  const rect = section.getBoundingClientRect()
  if (!rect.width || !width)
    return undefined
  const scale = width / rect.width
  const pane = section.querySelector('.slide-content-pane')
  const heading = titleOf(section)
  const article = pane?.querySelector('article')
  const body = article
    ? [...article.children]
    : [...(pane?.children ?? [])].filter(child => !child.matches('header, hgroup, h1, h2, h3') && !child.querySelector('h1, h2, h3'))
  const media = boxOf([...section.querySelectorAll(':scope > .slide-media-pane')], rect, scale)
  const subtitle = pane?.querySelector('.slide-subtitle p')
  const subtitleBox = subtitle && boxOf([subtitle], rect, scale)
  const subtitleStyle = subtitle && getComputedStyle(subtitle)
  const pinned = section.querySelector(':scope > .slide-quicklink-wrapper')
  const pinnedStyle = pinned && getComputedStyle(pinned)
  const pinnedBox = pinned && boxOf([pinned], rect, scale)
  const pinnedPlate = pinnedStyle && hex(pinnedStyle.backgroundColor)
  const colorOf = (element: Element | null | undefined) => element ? hex(getComputedStyle(element).color) : undefined
  return {
    pretitle: boxOf([...(pane?.querySelectorAll('.slide-pretitle') ?? [])], rect, scale),
    title: heading && boxOf([heading], rect, scale),
    subtitle: subtitleBox && subtitleStyle ? { box: subtitleBox, color: hex(subtitleStyle.color), italic: subtitleStyle.fontStyle === 'italic' } : undefined,
    body: boxOf(body, rect, scale),
    quicklink: {
      text: colorOf(pinned?.querySelector('.slide-quicklink-prefix')),
      link: colorOf(pinned?.querySelector('.slide-quicklink')),
      halo: pinnedStyle ? pinnedStyle.textShadow !== 'none' : undefined,
      ...(pinnedBox && pinnedPlate ? { plate: { box: pinnedBox, color: pinnedPlate } } : {}),
    },
    brand: slideBrand(section, rect, scale),
    media: media && onSlide(media, width, rect.height * scale),
  }
}

/**
 * The text sizes of each slide and the color of its links. A paragraph laid in
 * the body gives those of the text, alone (`lead`) and inside another element
 * (`body`): the theme may size them apart, and shrinks both beside a large media.
 * A slide without a body takes the paragraph beside its title, for its links alone.
 */
function slideTexts(sections: readonly HTMLElement[]): Pick<PptxSlideStyle, 'link' | 'sizes'>[] {
  // Every slide takes its paragraphs before the first read: the browser computes the styles once.
  const holders = sections.map((section) => {
    const pane = section.querySelector(':scope > .slide-content-pane')
    const article = pane?.querySelector(':scope > article')
    return { article, holder: hiddenIn(article ?? pane ?? section, '<p>p<a href="#">a</a></p><div><p>p</p></div>') }
  })
  try {
    return sections.map((section, index) => {
      const size = (element: Element | null | undefined) => element ? px(getComputedStyle(element).fontSize) : undefined
      const pane = section.querySelector(':scope > .slide-content-pane')
      const { article, holder } = holders[index]!
      return {
        link: hex(getComputedStyle(holder.querySelector('a')!).color),
        sizes: {
          title: size(titleOf(section)),
          pretitle: size(pane?.querySelector('.slide-pretitle p')),
          subtitle: size(pane?.querySelector('.slide-subtitle p')),
          lead: size(article && holder.querySelector(':scope > p')),
          body: size(article && holder.querySelector(':scope > div > p')),
          code: size(pane?.querySelector('pre')),
          quicklink: size(section.querySelector(':scope > .slide-quicklink-wrapper .slide-quicklink')),
          brand: size(section.querySelector(':scope > .slide-brand .slide-brand__mark')),
        },
      }
    })
  }
  finally {
    holders.forEach(({ holder }) => holder.remove())
  }
}

/**
 * The result of `measure` with every slide laid out: Reveal hides each slide
 * and each vertical stack away from the slide shown.
 */
function withSlidesShown<T>(root: HTMLElement, measure: () => T): T {
  const hidden = [...root.querySelectorAll<HTMLElement>('.slides section')].filter(section => getComputedStyle(section).display === 'none')
  const inline = hidden.map(section => section.style.display)
  hidden.forEach(section => section.style.display = 'block')
  try {
    return measure()
  }
  finally {
    hidden.forEach((section, at) => section.style.display = inline[at]!)
  }
}

/** The look of the deck rendered in `root`, the `.reveal` element; none before its slides are laid out. */
export function measurePptxStyle(root: HTMLElement): PptxStyle | undefined {
  const slides = root.querySelector<HTMLElement>('.slides')
  // A large media shrinks the text beside it: a slide without one gives the look of the deck.
  const content = root.querySelector<HTMLElement>('.slides section.slide-h3:not(.layout-media)') ?? firstSlide(root, '.slides section.slide-h3') ?? firstSlide(root, '.slides section:not(.stack)')
  if (!slides || !content)
    return undefined
  const host = content.querySelector('article') ?? content
  // The components style their own markup with scoped rules a probe does not
  // match: a quote or a code block reads the element of the deck, or the tokens.
  const tokens = ['--accent', '--accent-bg', '--border', '--surface', '--text-title', '--text-mention']
  const [paragraph, link, pre, head, cell, pretitle, ...colors] = probe(host, [
    '<p>p</p><a href="#">a</a>',
    '<pre><code>c</code></pre><table><thead><tr><th>t</th></tr></thead><tbody><tr><td>t</td></tr></tbody></table>',
    '<hgroup><div class="slide-pretitle"><div><p>p</p></div></div></hgroup>',
    // A token the theme leaves unset reads as transparent, which `hex` leaves out.
    ...tokens.map(token => `<i data-token="${token}" style="color:var(${token}, transparent)"></i>`),
  ].join(''), ['p', 'a', 'pre', 'th', 'td', '.slide-pretitle p', ...tokens.map(token => `[data-token="${token}"]`)]) as CSSStyleDeclaration[]
  const [accent, accentBg, border, surface, titleToken, mentionToken] = colors.map(style => hex(style.color))
  const deckCode = root.querySelector('.slides pre')
  const codeStyle = deckCode ? getComputedStyle(deckCode) : pre!
  const deckQuote = root.querySelector('.slides blockquote p') ?? root.querySelector('.slides blockquote')
  const quoteStyle = deckQuote ? getComputedStyle(deckQuote) : undefined

  const contentStyle = getComputedStyle(content)
  const viewport = root.closest('.reveal-viewport') ?? root
  const page = hex(getComputedStyle(viewport).backgroundColor) ?? surface
  const width = px(getComputedStyle(slides).width)
  const roles: NonNullable<PptxStyle['roles']> = {}
  for (const role of Object.keys(ROLE_LEVELS) as SlideRole[]) {
    const measured = roleStyle(root, role, page)
    if (measured)
      roles[role] = measured
  }
  const sections = [...root.querySelectorAll<HTMLElement>('.slides section:not(.stack)')]
  const texts = slideTexts(sections)
  const headSurface = hex(head!.backgroundColor)
  return {
    width,
    height: px(getComputedStyle(slides).height),
    padding: { x: px(contentStyle.paddingLeft), y: px(contentStyle.paddingTop) },
    font: fontName(getComputedStyle(root).fontFamily),
    mono: officeMono(codeStyle.fontFamily),
    bodySize: px(paragraph!.fontSize) ?? px(contentStyle.fontSize),
    text: hex(paragraph!.color) ?? hex(contentStyle.color),
    title: titleToken,
    mention: mentionToken,
    accent: hex(link!.color) ?? accent,
    pretitle: { color: hex(pretitle!.color), size: px(pretitle!.fontSize) },
    quote: { color: hex(quoteStyle?.color), italic: quoteStyle && quoteStyle.fontStyle === 'italic', bold: quoteStyle && Number(quoteStyle.fontWeight) >= 600 },
    code: { surface: hex(codeStyle.backgroundColor), text: hex(codeStyle.color), size: px(codeStyle.fontSize) },
    table: { headSurface, headText: headSurface && hex(head!.color), line: hex(cell!.borderBottomColor) ?? border },
    frame: { surface: accentBg, line: border, text: mentionToken },
    roles,
    slides: withSlidesShown(root, () => sections.map((section, index) => ({ ...slideBoxes(section, width), ...texts[index] }))),
  }
}
