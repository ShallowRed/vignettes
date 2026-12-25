import type { Slide } from '@vignettes/core/deck'
import type { PptxFont, PptxImage, PptxStyle } from '@vignettes/pptx'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { componentKey, deckComponentNamed, NOTES_COMPONENT, parserIdFor, registerDeckComponents, registerDeckExtension, resetDeckExtensions, splitFrontmatter } from '@vignettes/core/deck'
import { NATIVE_COMPONENTS, writePptx } from '@vignettes/pptx'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import JSZip from 'jszip'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PARSERS } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'

const ROOT = join(import.meta.dirname, '../..')
const EXPORT_DECK = 'test/unit/fixtures/export-powerpoint.md'
const DECKS = [...readdirSync(join(ROOT, 'examples')).filter(name => name.endsWith('.md')).map(name => `examples/${name}`), EXPORT_DECK]

// A one pixel PNG, given for every image except the addresses the loader refuses.
const PIXEL_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const PIXEL: PptxImage = { data: `data:image/png;base64,${PIXEL_BASE64}`, width: 4, height: 3 }
const REFUSED = 'python.org'

beforeAll(() => {
  registerDeckComponents(SCHEMA_COMPONENTS)
  registerDeckExtension(STORYBOOK_EXTENSION)
})

// The writer reaches no resource: any request fails the test.
beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('the writer fetched a resource')
  })
  vi.stubGlobal('XMLHttpRequest', class {
    constructor() {
      throw new Error('the writer opened a request')
    }
  })
})
afterEach(() => vi.unstubAllGlobals())
afterAll(() => resetDeckExtensions())

interface Written {
  meta: Record<string, unknown>
  slides: Slide[]
  zip: JSZip
  loaded: string[]
}

async function parse(raw: string): Promise<{ meta: Record<string, unknown>, slides: Slide[] }> {
  const meta = splitFrontmatter(raw).data as Record<string, unknown>
  const slides = await PARSERS[parserIdFor(meta)].parse(raw, meta)
  return { meta, slides }
}

async function write(raw: string, style?: PptxStyle, font?: PptxFont): Promise<Written> {
  const { meta, slides } = await parse(raw)
  const loaded: string[] = []
  const bytes = await writePptx({ slides, meta }, {
    style,
    font,
    resolveUrl: url => new URL(url, 'https://studio.example/slides/deck').href,
    loadImage: async (url) => {
      loaded.push(url)
      return url.includes(REFUSED) ? undefined : PIXEL
    },
  })
  return { meta, slides, zip: await JSZip.loadAsync(bytes), loaded }
}

// The look of a DSFR deck as the host measures it on its rendered slides.
const STYLE: PptxStyle = {
  width: 1200,
  height: 800,
  padding: { x: 64, y: 28 },
  font: 'Marianne',
  mono: 'Consolas',
  bodySize: 24,
  text: '3A3A3A',
  title: '161616',
  mention: '666666',
  accent: '000091',
  pretitle: { color: '666666', size: 21.6 },
  quote: { color: '161616', italic: false, bold: true },
  code: { surface: '1B1B35', text: 'E1E4E8', size: 15 },
  table: { headSurface: '000091', headText: 'FFFFFF', line: 'DDDDDD' },
  frame: { surface: 'F5F5FE', line: 'DDDDDD', text: '666666' },
  roles: {
    title: { background: 'F5F5FE', title: '000091', titleSize: 64, titleBold: true, text: '3A3A3A' },
    section: { background: '000091', title: 'FFFFFF', titleSize: 64, titleBold: true, text: 'E3E3FD' },
    content: { background: 'FFFFFF', title: '161616', titleSize: 40, titleBold: true, text: '3A3A3A' },
  },
}

/** The vertical offset, in slide pixels of a 1200 pixel wide deck, of the shape of a slide that holds `text`. */
function offsetOf(xml: string, text: string): number | undefined {
  const shape = xml.split('<p:sp>').find(part => part.includes(`<a:t>${text}`))
  const y = shape?.match(/<a:off x="\d+" y="(\d+)"/)?.[1]
  return y === undefined ? undefined : Number(y) / 914400 / (13.333 / 1200)
}

/** The horizontal offset, in slide pixels of a 1200 pixel wide deck, of the shape of a part that holds `text`. */
function offsetXOf(xml: string, text: string): number {
  return Number(xml.split('<p:sp>').find(part => part.includes(text))?.match(/<a:off x="(\d+)"/)?.[1]) / 914400 / (13.333 / 1200)
}

/** The width, in slide pixels of a 1200 pixel wide deck, of the box whose text starts with `text`. */
function boxWidthOf(xml: string, text: string): number {
  return Math.round(Number(xml.split('<p:sp>').find(part => part.includes(`<a:t>${text}`))?.match(/<a:ext cx="(\d+)"/)?.[1]) / 914400 / (13.333 / 1200))
}

/** The size of the text that starts with `text`, in slide pixels of a 1200 pixel wide deck. */
function sizeOf(xml: string, text: string): number {
  return Number(xml.split('<a:r>').find(run => run.includes(`<a:t>${text}`))?.match(/ sz="(\d+)"/)?.[1]) / 100 / 72 / (13.333 / 1200)
}

/** The left, the top, the width and the height of the first image, in slide pixels of a 1200 pixel wide deck; empty without an image. */
function photoOf(xml: string): number[] {
  const numbers = xml.match(/<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/)?.slice(1) ?? []
  return numbers.map(value => Math.round(Number(value) / 914400 / (13.333 / 1200)))
}

const shown = (slides: readonly Slide[]) => slides.flatMap(slide => slide.verticalSlides?.length ? slide.verticalSlides : [slide])

function slidePaths(zip: JSZip, folder: 'slides' | 'notesSlides', prefix: string): string[] {
  return Object.keys(zip.files)
    .filter(path => new RegExp(`^ppt/${folder}/${prefix}\\d+\\.xml$`).test(path))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]))
}

const unescape = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&')

/** The text of an XML part: the runs of a paragraph joined as they are, a line break as a space, the paragraphs apart. */
function xmlText(xml: string): string {
  return xml.split('</a:p>').map(paragraph => [...paragraph.matchAll(/<a:t>([^<]*)<\/a:t>|<a:br\/>/g)]
    .map(match => match[1] === undefined ? ' ' : unescape(match[1]))
    .join('')).join(' ')
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').replace(/[’‘]/g, '\'').replace(/[«»]/g, '"').trim()

interface Node { type: string, tag?: string, value?: string, props?: Record<string, unknown>, children?: Node[] }

function isFrame(node: Node) {
  const component = node.type === 'element' && node.tag ? deckComponentNamed(node.tag) : undefined
  return Boolean(component && !NATIVE_COMPONENTS.map(componentKey).includes(componentKey(component.name)))
}

/** The texts of a body, read from the tree here: none from the notes, the frames or the bindings. */
function bodyTexts(node: Node | undefined, texts: string[] = []): string[] {
  if (!node)
    return texts
  if (node.type === 'text' && node.value?.trim())
    texts.push(node.value)
  if (node.type === 'element' && (node.tag === 'binding' || isFrame(node) || componentKey(node.tag ?? '') === componentKey(NOTES_COMPONENT)))
    return texts
  node.children?.forEach(child => bodyTexts(child, texts))
  return texts
}

describe('writePptx', () => {
  it.each(DECKS)('writes a slide per slide shown, with every text of its body (%s)', async (path) => {
    const { slides, zip } = await write(readFileSync(join(ROOT, path), 'utf8'))
    const paths = slidePaths(zip, 'slides', 'slide')
    const shownSlides = shown(slides)
    expect(paths).toHaveLength(shownSlides.length)
    for (const [index, slide] of shownSlides.entries()) {
      const text = normalize(xmlText(await zip.file(paths[index]!)!.async('string')))
      for (const expected of bodyTexts(slide.body as Node))
        expect(text, `slide ${index + 1} of ${path}`).toContain(normalize(expected))
    }
  })

  it('puts in the file the bytes the host gives for each image', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const media = Object.keys(zip.files).filter(path => path.startsWith('ppt/media/') && !zip.files[path]!.dir)
    expect(media.length).toBeGreaterThan(0)
    for (const path of media)
      expect(await zip.file(path)!.async('base64'), path).toBe(PIXEL_BASE64)
  })

  it('loads an image from the address the host gives it, and keeps the address of a link', async () => {
    const { meta, slides } = await parse('# Deck\n\n![Capture](/media/a.png)\n\n[La capture](/media/a.png)\n')
    const loaded: string[] = []
    const zip = await JSZip.loadAsync(await writePptx({ slides, meta }, {
      resolveUrl: url => new URL(url, 'https://studio.example').href,
      resolveImageUrl: () => 'blob:https://studio.example/1',
      loadImage: async (url) => {
        loaded.push(url)
        return PIXEL
      },
    }))
    expect(loaded).toEqual(['blob:https://studio.example/1'])
    const links = await Promise.all(zip.file(/slides\/_rels\/.*\.rels$/).map(file => file.async('string')))
    expect(links.join('')).toContain('https://studio.example/media/a.png')
  })

  it('writes one set of properties per paragraph, before its runs, and the notes masters before the slides', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const parts = Object.keys(zip.files).filter(path => /^ppt\/(?:slides|slideLayouts|slideMasters|notesSlides)\/[^/]+\.xml$/.test(path))
    for (const path of parts) {
      for (const [, inner] of (await zip.file(path)!.async('string')).matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)) {
        const properties = [...inner!.matchAll(/<a:pPr\b/g)]
        expect(properties.length, path).toBeLessThanOrEqual(1)
        if (properties.length)
          expect(inner!.slice(0, properties[0]!.index).trim(), path).toBe('')
      }
    }
    const presentation = await zip.file('ppt/presentation.xml')!.async('string')
    expect(presentation.indexOf('<p:notesMasterIdLst>')).toBeLessThan(presentation.indexOf('<p:sldIdLst>'))
  })

  it('keeps the paragraphs of a loose list item apart, in the item', async () => {
    const { zip } = await write('---\ntitle: Liste\n---\n\n### Une liste lâche\n\n- premier paragraphe\n\n  second paragraphe\n\n- un autre point\n')
    const xml = await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string')
    const item = [...xml.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)].map(match => match[0]).find(paragraph => paragraph.includes('premier paragraphe'))!
    expect(item).toMatch(/<a:buChar[\s\S]*premier paragraphe[\s\S]*<a:br\/>[\s\S]*second paragraphe/)
  })

  it('writes a Columns block that holds one Column as two columns side by side, as the page shows it', async () => {
    const { zip } = await write('---\ntitle: Colonnes\n---\n\n### Une colonne\n\n:::Columns\nUn paragraphe avant.\n\n::Column\nLa seule colonne.\n::\n:::\n')
    const xml = await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string')
    const shapeOf = (text: string) => xml.split('<p:sp>').find(shape => shape.includes(`<a:t>${text}</a:t>`))
    const offset = (shape: string | undefined) => shape?.match(/<a:off x="(\d+)" y="(\d+)"/)?.slice(1).map(Number)
    const [beforeX, beforeY] = offset(shapeOf('Un paragraphe avant.')) ?? []
    const [columnX, columnY] = offset(shapeOf('La seule colonne.')) ?? []
    expect(beforeX).toBeDefined()
    expect(columnX).toBeGreaterThan(beforeX!)
    expect(columnY).toBe(beforeY)
  })

  it('writes a title in the title placeholder, and none for a hidden heading', async () => {
    const { slides, zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const paths = slidePaths(zip, 'slides', 'slide')
    const first = await zip.file(paths[0]!)!.async('string')
    expect(first).toMatch(/<p:ph[^>]*type="title"[^>]*\/>[\s\S]*?<a:t>Export PowerPoint<\/a:t>/)
    const hidden = shown(slides).findIndex(slide => slide.layout?.heading === 'hidden')
    expect(xmlText(await zip.file(paths[hidden]!)!.async('string'))).not.toContain('Titre masqué')
  })

  it('writes the notes in the speaker notes, and on no slide', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const slides = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))
    const notes = await Promise.all(slidePaths(zip, 'notesSlides', 'notesSlide').map(path => zip.file(path)!.async('string')))
    expect(notes.map(xmlText).join(' ')).toContain('Ce que l\'orateur dit sur les paragraphes.')
    expect(notes.map(xmlText).join(' ')).toContain('- Une note en liste.')
    expect(slides.map(xmlText).join(' ')).not.toContain('Ce que l\'orateur dit')
  })

  it('writes a frame with its label and link for a component, a story and a refused image', async () => {
    const { zip, loaded } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const all = (await Promise.all(Object.keys(zip.files).filter(path => /^ppt\/slides\/(?:_rels\/)?slide\d+\.xml(?:\.rels)?$/.test(path)).map(path => zip.file(path)!.async('string')))).join('\n')
    expect(xmlText(all)).toContain('Schéma de cartes')
    expect(all).toContain('https://storybook.example.org/iframe.html?id=compositions-job-board--in-progress')
    expect(xmlText(all)).toContain('Écran Storybook')
    expect(xmlText(all)).toContain('Le logo d\'un site qui refuse la lecture par un autre site')
    expect(all).toContain('https://www.python.org/static/img/python-logo.png')
    expect(loaded).toContain('https://studio.example/images/placeholder.svg')
  })

  it('writes the value of a binding to any key of the frontmatter', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const texts = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))
    expect(normalize(texts.map(xmlText).join(' '))).toContain('préparé pour Direction de l\'essai')
  })

  it('writes the default value of a binding that reads past the deck\'s data, as the renderer does', async () => {
    const { zip } = await write('---\ntitle: Liaisons\ntags: étiquette\n---\n\n### Liaisons\n\nValeur : {{ tags || \"aucune\" }}.\n')
    const text = xmlText(await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string'))
    expect(text).not.toContain('étiquette')
  })

  it('takes the font of the theme, and white text over a veil, drawn when its image is absent', async () => {
    const { slides, zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    expect(await zip.file('ppt/theme/theme1.xml')!.async('string')).toContain('<a:latin typeface="Marianne"')
    const paths = slidePaths(zip, 'slides', 'slide')
    const absent = shown(slides).findIndex(slide => slide.layout?.media?.src?.includes(REFUSED))
    const xml = await zip.file(paths[absent]!)!.async('string')
    expect(xml).toMatch(/<a:srgbClr val="000000"><a:alpha val="60000"\/>/)
    expect(xml).toContain('val="FFFFFF"')
    expect(xmlText(xml)).not.toContain('python')
  })

  it('opens a section at each section slide, after one that gathers the slides before it', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'))
    const presentation = await zip.file('ppt/presentation.xml')!.async('string')
    const sections = [...presentation.matchAll(/<p14:section name="([^"]*)"/g)].map(match => unescape(match[1]!))
    expect(sections).toEqual(['Recette · Export PowerPoint', 'Le texte', 'Les images', 'Les cadres'])
  })

  it('removes the characters XML refuses', async () => {
    const { zip } = await write('---\ntitle: Contrôle\n---\n\n### Un titre\u0007\n\nUn texte\u0001 avec\u000B des caractères de contrôle.\n')
    const xml = await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string')
    expect([...xml].filter(character => ['\u0001', '\u0007', '\u000B'].includes(character))).toEqual([])
    expect(xmlText(xml)).toContain('Un texte avec des caractères de contrôle.')
  })

  it('takes the look the host measured: the surface and the title of each role, the head of a table, the accent of a link', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'), STYLE)
    const layouts = await Promise.all(Object.keys(zip.files).filter(path => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(path)).map(path => zip.file(path)!.async('string')))
    const section = layouts.find(xml => xml.includes('name="Section"'))!
    expect(section).toMatch(/<p:bg>[\s\S]*?<a:srgbClr val="000091"/)
    expect(section).toMatch(/type="title"[\s\S]*?<a:srgbClr val="FFFFFF"/)
    const slides = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))
    const table = slides.find(xml => xml.includes('<a:tbl>'))!
    expect(table).toMatch(/<a:tcPr[^>]*>[\s\S]*?<a:solidFill><a:srgbClr val="000091"/)
    const link = slides.find(xml => xml.includes('<a:t>un lien</a:t>'))!
    expect(link).toMatch(/<a:rPr[^>]*>(?:(?!<\/a:rPr>)[\s\S])*?<a:srgbClr val="000091"\/>(?:(?!<\/a:rPr>)[\s\S])*?<a:hlinkClick[\s\S]*?<a:t>un lien<\/a:t>/)
  })

  it('writes the links of a slide in the color the host measured on it, or in that of the text on a surface with its own', async () => {
    const raw = '---\ntitle: Liens\n---\n\n## Une section\n\nVoir [un lien](https://example.test).\n\n---\n\n### Un voile\n\n:layout{media="behind" src="/images/photo.png" veil="60%"}\n\nVoir [un lien](https://example.test).\n\n---\n\n### Un contenu\n\nVoir [un lien](https://example.test).\n'
    const colors = async (style: PptxStyle) => {
      const { zip } = await write(raw, style)
      const slides = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))
      return slides.map(xml => xml.split('<a:r>').find(run => run.includes('<a:t>un lien'))!.match(/<a:srgbClr val="(\w+)"/)![1])
    }
    expect(await colors({ ...STYLE, slides: [{ link: 'FFFFFF' }, { link: 'EEEEEE' }, {}] })).toEqual(['FFFFFF', 'EEEEEE', '000091'])
    expect(await colors(STYLE)).toEqual(['E3E3FD', 'FFFFFF', '000091'])
  })

  it('writes the slide number in white under a veil, and on a plate over another image', async () => {
    const layout = (attributes: string) => `:layout{src="/images/photo.png" ${attributes}}`
    const annotations = ['', layout('media="behind" veil="60%"'), layout('media="behind"'), ':slide-background{image="/images/photo.png"}', layout('media="right" fit="cover"'), layout('media="bottom" fit="cover"'), layout('media="left" fit="cover"'), layout('media="right" fit="contain"')]
    const raw = (slideNumber: boolean) => `---\ntitle: Numéros\nreveal:\n  slideNumber: ${slideNumber}\n---\n\n${annotations.map(annotation => `### Un titre\n\n${annotation}\n\nUne phrase.\n`).join('\n---\n\n')}`
    const { zip } = await write(raw(true), STYLE)
    const numbers = await Promise.all(slidePaths(zip, 'slides', 'slide').map(async (path) => {
      const shapes = (await zip.file(path)!.async('string')).split('<p:sp>')
      const number = shapes.findIndex(shape => shape.includes('type="sldNum"'))
      const offset = (shape: string) => shape.match(/<a:off [^>]*>/)![0]
      const color = (shape: string) => shape.match(/<a:srgbClr val="(\w+)"/)![1]
      const plate = offset(shapes[number]!) === offset(shapes[number - 1]!) ? color(shapes[number - 1]!) : undefined
      return [color(shapes[number]!), plate, ...shapes[number]!.match(/<a:bodyPr lIns="(\d+)"[^>]* anchor="(\w+)"/)!.slice(1)]
    }))
    const [plain, veiled, onPlate] = [[STYLE.text, undefined, '91440', 't'], ['FFFFFF', undefined, '91440', 't'], [STYLE.text, 'FFFFFF', '0', 'ctr']]
    expect(numbers).toEqual([plain, veiled, onPlate, onPlate, onPlate, onPlate, plain, plain])

    const without = await write(raw(false), STYLE)
    for (const path of slidePaths(without.zip, 'slides', 'slide'))
      expect(await without.zip.file(path)!.async('string')).not.toContain('type="sldNum"')
  })

  it('takes from the fixed master the values the host could not read', async () => {
    const { zip } = await write(readFileSync(join(ROOT, EXPORT_DECK), 'utf8'), { roles: { section: { background: '000091' } } })
    const presentation = await zip.file('ppt/presentation.xml')!.async('string')
    expect(presentation).toMatch(/<p:sldSz cx="12191695" cy="88897\d\d"/)
    const slides = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))
    expect(slides.find(xml => xml.includes('<a:tbl>'))).toContain('<a:srgbClr val="D0D0D0"/>')
    const layouts = await Promise.all(Object.keys(zip.files).filter(path => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(path)).map(path => zip.file(path)!.async('string')))
    expect(layouts.find(xml => xml.includes('name="Section"'))).toMatch(/<p:bg>[\s\S]*?<a:srgbClr val="000091"/)
    expect(layouts.find(xml => xml.includes('name="Contenu"'))).toMatch(/<p:bg>[\s\S]*?<a:srgbClr val="FFFFFF"/)
  })

  it('writes a body where the host measured it, and in the box of its layout when the measured slides do not match the deck', async () => {
    const raw = '---\ntitle: Mesures\n---\n\n### Un titre\n\nUn paragraphe centré sous le titre.\n'
    const boxes = { title: { x: 64, y: 112, w: 1072, h: 44 }, body: { x: 64, y: 300, w: 1072, h: 40 } }
    const measured = await write(raw, { ...STYLE, slides: [boxes] })
    const xml = await measured.zip.file(slidePaths(measured.zip, 'slides', 'slide')[0]!)!.async('string')
    expect(offsetOf(xml, 'Un paragraphe')).toBeCloseTo(300, 0)
    const unmatched = await write(raw, { ...STYLE, slides: [boxes, boxes] })
    const placeholder = await unmatched.zip.file(slidePaths(unmatched.zip, 'slides', 'slide')[0]!)!.async('string')
    expect(placeholder).toMatch(/<p:ph[^>]*type="body"/)
  })

  it('keeps the photo of a title slide where the host measured it, beside its title', async () => {
    const raw = '---\ntitle: Photo\n---\n\n# Un titre\n\n:layout{media="left" src="/images/photo.png"}\n\nUne phrase.\n'
    const box = async (style: PptxStyle) => {
      const { zip } = await write(raw, style)
      const xml = await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string')
      return { zip, photo: photoOf(xml) }
    }
    const estimated = await box(STYLE)
    expect(estimated.photo).toEqual([0, 0, 600, 800])
    const layouts = await Promise.all(estimated.zip.file(/^ppt\/slideLayouts\/slideLayout\d+\.xml$/).map(file => file.async('string')))
    // The title stands in the column of the text, right of the photo.
    expect(offsetXOf(layouts.find(xml => xml.includes('média à gauche'))!, 'type="title"')).toBeCloseTo(664, 0)
    const measured = await box({ ...STYLE, slides: [{ media: { x: 0, y: 40, w: 480, h: 720 } }] })
    expect(measured.photo).toEqual([0, 40, 480, 720])
  })

  it('writes the subtitle of a slide where the host measured it, and its pinned link, in their sizes and their colors', async () => {
    const raw = '---\ntitle: Textes\n---\n\n### Un titre\n\n:subtitle{text="Un sous-titre"}\n:quicklink{text="Pressé ? Le bilan" href="https://example.test/bilan"}\n\nUn paragraphe.\n'
    const measured = {
      title: { x: 64, y: 28, w: 1072, h: 44 },
      subtitle: { box: { x: 64, y: 80, w: 1072, h: 24 }, color: '666666', italic: true },
      body: { x: 64, y: 300, w: 1072, h: 40 },
      quicklink: { text: '3A3A3A', link: '000091', halo: true },
      sizes: { body: 24, subtitle: 18, quicklink: 20 },
    }
    const { zip } = await write(raw, { ...STYLE, slides: [measured] })
    const xml = await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string')
    const runOf = (text: string) => xml.split('<a:r>').find(run => run.includes(`<a:t>${text}`))
    expect(['Un sous-titre', 'Un paragraphe'].map(text => Math.round(offsetOf(xml, text)!))).toEqual([80, 300])
    expect(['Un sous-titre', 'Un paragraphe', 'Pressé ?', 'Le bilan\u00A0→'].map(text => Math.round(sizeOf(xml, text)))).toEqual([18, 24, 20, 20])
    expect(runOf('Un sous-titre')).toMatch(/ i="1"[\s\S]*val="666666"/)
    expect(runOf('Pressé ?')).toContain('val="3A3A3A"')
    expect(runOf('Pressé ?')).not.toContain('hlinkClick')
    expect(runOf('Pressé ?')).toContain('<a:glow')
    // The title, at the bottom of its box, ends above the subtitle.
    const [, y, height] = xml.match(/type="title"[\s\S]*?<a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"/)!.map(Number)
    expect((y! + height!) / 914400 / (13.333 / 1200)).toBeCloseTo(72, 0)
    expect(runOf('Le bilan\u00A0→')).toMatch(/val="000091"[\s\S]*hlinkClick/)
    // The link stands in the column of the text, its last line on that of the slide number.
    const link = xml.split('<p:sp>').find(shape => shape.includes('<a:t>Pressé ?'))!
    expect(link).toContain('anchor="b"')
    const [x, top] = link.match(/<a:off x="(\d+)" y="(\d+)"/)!.slice(1).map(value => Math.round(Number(value) / 914400 / (13.333 / 1200)))
    expect([x, top]).toEqual([64, 744])
    // Without a measure, the subtitle opens the body.
    const estimated = await write(raw, STYLE)
    const body = await estimated.zip.file(slidePaths(estimated.zip, 'slides', 'slide')[0]!)!.async('string')
    expect(body).toMatch(/type="body"[\s\S]*Un sous-titre[\s\S]*Un paragraphe/)
  })

  it('gives the pretitle and the subtitle of a title slide the width of the title column, wider than their measured text', async () => {
    const raw = '---\ntitle: Couverture\n---\n\n# Un titre\n\n:pretitle{text="Un surtitre"}\n:subtitle{text="Un sous-titre"}\n'
    const measured = { title: { x: 64, y: 300, w: 500, h: 80 }, pretitle: { x: 64, y: 260, w: 120, h: 24 }, subtitle: { box: { x: 64, y: 400, w: 500, h: 30 } } }
    const { zip } = await write(raw, { ...STYLE, slides: [measured] })
    const xml = await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string')
    const widths = ['Un surtitre', 'Un titre', 'Un sous-titre'].map(text => boxWidthOf(xml, text))
    expect(widths).toEqual([1072, 1072, 1072])
  })

  it('writes an image of the body under a title that the bloc marque pushes down', async () => {
    const raw = '---\ntitle: Image\n---\n\n### Un titre\n\n![Une image](/images/photo.png)\n'
    const { zip } = await write(raw, { ...STYLE, slides: [{ title: { x: 64, y: 180, w: 1072, h: 60 } }] })
    const [, y] = photoOf(await zip.file(slidePaths(zip, 'slides', 'slide')[0]!)!.async('string'))
    expect(y).toBeGreaterThanOrEqual(240)
    // A title that ends under the box of the body, above a media at the bottom, leaves the image a height.
    const crowded = await write(raw.replace('![', ':layout{media="bottom" size="3/4" src="/images/bas.png"}\n\n!['), { ...STYLE, slides: [{ title: { x: 64, y: 160, w: 1072, h: 160 } }] })
    const xml = await crowded.zip.file(slidePaths(crowded.zip, 'slides', 'slide')[0]!)!.async('string')
    const images = xml.split('<p:pic>').slice(1).map(image => photoOf(`<p:pic>${image}`))
    expect(images).toHaveLength(2)
    expect(images.find(([,, width]) => width! < 1200)).toEqual([expect.any(Number), 320, expect.any(Number), 80])
  })

  it('writes the bloc marque where the page shows it: its images, its title in capitals, the logo of the operator and its plate', async () => {
    // A deck may write its language in a form that names no locale.
    const raw = '---\ntitle: Marque\nlang: fr_FR\nbrand:\n  ministry: [Ministère, de l\'Intérieur]\n  operator: /images/operateur.png\n  operatorAlt: Agence\n---\n\n# Un titre\n\n---\n\n### Un contenu\n\nUn paragraphe.\n'
    const emblem = 'data:image/svg+xml,marianne'
    const brand = {
      title: { box: { x: 64, y: 50, w: 160, h: 36 }, color: '161616', lineHeight: 18 },
      images: [{ src: emblem, alt: 'Marianne', box: { x: 64, y: 28, w: 44, h: 33 } }],
      operator: { x: 260, y: 28, w: 80, h: 60 },
      plate: { box: { x: 48, y: 16, w: 310, h: 90 }, color: 'FFFFFF' },
    }
    const { zip, loaded } = await write(raw, { ...STYLE, slides: [{ brand, sizes: { brand: 17 } }, {}] })
    const [cover, content] = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string'))) as [string, string]
    expect(loaded).toEqual(expect.arrayContaining([emblem, 'https://studio.example/images/operateur.png']))
    expect(xmlText(cover)).toMatch(/MINISTÈRE\s+DE L'INTÉRIEUR/)
    expect(sizeOf(cover, 'MINISTÈRE')).toBeCloseTo(17, 0)
    expect(offsetOf(cover, 'MINISTÈRE')).toBeCloseTo(50, 0)
    const images = cover.split('<p:pic>').slice(1).map(image => photoOf(`<p:pic>${image}`))
    expect(images).toEqual([[64, 28, 44, 33], [260, 28, 80, 60]])
    expect(cover).toContain('<a:lnSpc><a:spcPts val="1440"/>')
    expect(boxWidthOf(cover, 'MINISTÈRE')).toBe(168)
    // The plate, written before the images, lies under them.
    const plate = cover.slice(0, cover.indexOf('<p:pic>')).split('<p:sp>').find(shape => shape.includes('val="FFFFFF"'))!
    expect(plate.match(/<a:off x="(\d+)" y="(\d+)"/)!.slice(1).map(value => Math.round(Number(value) / 914400 / (13.333 / 1200)))).toEqual([48, 16])
    expect([...cover.matchAll(/descr="([^"]*)"/g)].map(match => match[1])).toEqual(['Marianne', 'Agence'])
    expect(xmlText(content)).not.toContain('MINISTÈRE')
  })

  it('writes the paragraphs of a title slide in the size the host measured, and its list in the size of the body, right under them', async () => {
    const raw = '---\ntitle: Couverture\n---\n\n# Un titre\n\nUne phrase.\n\n- un point\n\n---\n\n### Un contenu\n\nUn paragraphe.\n'
    const { zip } = await write(raw, { ...STYLE, slides: [{ sizes: { body: 24, lead: 36 } }, { sizes: { body: 24, lead: 36 } }] })
    const xml = (await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))).join('')
    expect(sizeOf(xml, 'Une phrase.')).toBeCloseTo(36, 0)
    expect(sizeOf(xml, 'un point')).toBeCloseTo(24, 0)
    expect(sizeOf(xml, 'Un paragraphe.')).toBeCloseTo(24, 0)
    expect(xml.split('<a:p>').find(paragraph => paragraph.includes('<a:t>un point'))).not.toContain('<a:spcBef>')
  })

  it.each([['title', '#'], ['content', '##']])('gives each %s slide of one layout its own places and text sizes', async (_, mark) => {
    const slide = (name: string) => `${mark} Titre ${name}\n\n:pretitle{text="Avant ${name}"}\n:subtitle{text="Sous ${name}"}\n:layout{media="top" src="/images/photo.png"}\n\nTexte ${name}.\n\n~~~\ncode ${name}\n~~~\n`
    const look = (mediaHeight: number, title: number, body: number) => ({
      title: { x: 64, y: mediaHeight + 20, w: 1072, h: 60 },
      body: { x: 64, y: mediaHeight + 100, w: 1072, h: 40 },
      media: { x: 0, y: 0, w: 1200, h: mediaHeight },
      sizes: { title, body, lead: body, pretitle: body - 2, subtitle: body - 4, code: body - 6 },
    })
    const { zip } = await write(`---\ntitle: Places\n---\n\n${slide('un')}\n---\n\n${slide('deux')}`, { ...STYLE, slides: [look(600, 64, 24), look(400, 40, 16)] })
    const slides = await Promise.all(slidePaths(zip, 'slides', 'slide').map(path => zip.file(path)!.async('string')))
    const read = (xml: string, name: string) => {
      const [y, height] = xml.match(/type="title"[\s\S]*?<a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"/)!.slice(1).map(value => Number(value) / 914400 / (13.333 / 1200))
      return [photoOf(xml)[3], y! + height!, offsetOf(xml, `Sous ${name}`)!, ...['Titre', 'Texte', 'Avant', 'Sous', 'code'].map(text => sizeOf(xml, `${text} ${name}`))].map(value => Math.round(value!))
    }
    expect(read(slides[0]!, 'un')).toEqual([600, 680, 700, 64, 24, 22, 20, 18])
    expect(read(slides[1]!, 'deux')).toEqual([400, 480, 500, 40, 16, 14, 12, 10])
    // The layout of the file takes the size of the title of the first slide.
    const layout = (await Promise.all(zip.file(/^ppt\/slideLayouts\/slideLayout\d+\.xml$/).map(file => file.async('string')))).find(xml => xml.includes('média en haut'))!
    expect(Number(layout.match(/type="title"[\s\S]*? sz="(\d+)"/)?.[1]) / 100 / 72 / (13.333 / 1200)).toBeCloseTo(64, 0)
  })

  it('embeds the font the host gives under its family, and leaves out a format it does not read', async () => {
    const raw = '---\ntitle: Police\n---\n\n### Un titre\n\nUn paragraphe.\n'
    const woff = readFileSync(join(ROOT, 'node_modules/@gouvfr/dsfr/dist/fonts/Marianne-Regular.woff'))
    const { zip } = await write(raw, STYLE, { family: 'Une police', data: new Uint8Array(woff).buffer })
    expect(await zip.file('ppt/theme/theme1.xml')!.async('string')).toContain('<a:latin typeface="Une police"')
    const presentation = await zip.file('ppt/presentation.xml')!.async('string')
    const id = /<p:embeddedFontLst><p:embeddedFont><p:font typeface="Une police"\/><p:regular r:id="(rId\d+)"\/>/.exec(presentation)?.[1]
    const target = new RegExp(`Id="${id}" Target="(fonts/[^"]+\\.fntdata)"`).exec(await zip.file('ppt/_rels/presentation.xml.rels')!.async('string'))?.[1]
    expect(zip.file(`ppt/${target}`)).toBeTruthy()
    expect(await zip.file('[Content_Types].xml')!.async('string')).toContain('Extension="fntdata"')

    const woff2 = readFileSync(join(ROOT, 'node_modules/@gouvfr/dsfr/dist/fonts/Marianne-Regular.woff2'))
    const unread = await write(raw, STYLE, { family: 'Une police', data: new Uint8Array(woff2).buffer })
    expect(await unread.zip.file('ppt/presentation.xml')!.async('string')).not.toContain('embeddedFont')
    expect(await unread.zip.file('ppt/theme/theme1.xml')!.async('string')).toContain('<a:latin typeface="Marianne"')
  })

  it('reads a frontmatter it cannot trust', async () => {
    const { zip } = await write('---\ntitle: 3\nreveal:\n  width: "1200"\n---\n\n### Un titre\n')
    const presentation = await zip.file('ppt/presentation.xml')!.async('string')
    // 960 × 700, Reveal's own size, on a slide 13.333 inches wide.
    expect(presentation).toMatch(/<p:sldSz cx="12191695" cy="88897\d\d"/)
  })
})
