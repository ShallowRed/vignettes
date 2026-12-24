import type { Box } from './layout.ts'
import JSZip from 'jszip'

// The XML pptxgenjs writes, made to follow the PresentationML schema, which
// PowerPoint checks as it opens a file: Keynote and LibreOffice accept both. The
// title of each slide takes its own box here, which pptxgenjs has no option for.

const PARAGRAPH_RE = /<a:p>([\s\S]*?)<\/a:p>/g
const PARAGRAPH_PROPERTIES_RE = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/g
const PARTS_RE = /^ppt\/(?:slides|slideLayouts|slideMasters|notesSlides|notesMasters)\/[^/]+\.xml$/

/**
 * A paragraph keeps the properties written before its first run: pptxgenjs
 * writes properties before each run of a paragraph, and the schema takes one
 * set, first.
 */
function oneParagraphProperties(xml: string): string {
  return xml.replace(PARAGRAPH_RE, (_, inner: string) => {
    let first = true
    const kept = inner.replace(PARAGRAPH_PROPERTIES_RE, (properties: string, offset: number) => {
      const leading = first && !inner.slice(0, offset).trim()
      first = false
      return leading ? properties : ''
    })
    return `<a:p>${kept}</a:p>`
  })
}

/** The list of notes masters comes before the list of slides, as the schema orders them. */
function notesMastersFirst(xml: string): string {
  const notes = /<p:notesMasterIdLst>[\s\S]*?<\/p:notesMasterIdLst>/.exec(xml)?.[0]
  const slides = xml.indexOf('<p:sldIdLst>')
  if (!notes || slides === -1 || xml.indexOf(notes) < slides)
    return xml
  const without = xml.replace(notes, '')
  const at = without.indexOf('<p:sldIdLst>')
  return `${without.slice(0, at)}${notes}${without.slice(at)}`
}

const EMU_PER_INCH = 914400
const TITLE_BOX_RE = /(<p:ph\b[^>]*\stype="title"[^>]*>\s*<\/p:nvPr>\s*<\/p:nvSpPr>\s*<p:spPr>\s*<a:xfrm>\s*)<a:off\b[^>]*\/>\s*<a:ext\b[^>]*\/>/

/** The title in this box, in inches: pptxgenjs gives every title the box of its layout. */
function titleIn(xml: string, box: Box): string {
  const [x, y, w, h] = [box.x, box.y, box.w, box.h].map(length => Math.round(length * EMU_PER_INCH))
  return xml.replace(TITLE_BOX_RE, (_, head: string) => `${head}<a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/>`)
}

/** The file pptxgenjs wrote, made to follow the schema, with the title of each slide in its own box, in inches. */
export async function conformPptx(bytes: ArrayBuffer, titles: readonly Box[]): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(bytes)
  for (const path of Object.keys(zip.files).filter(path => PARTS_RE.test(path))) {
    const xml = await zip.file(path)!.async('string')
    const conform = oneParagraphProperties(xml)
    if (conform !== xml)
      zip.file(path, conform)
  }
  for (const [index, box] of titles.entries()) {
    const path = `ppt/slides/slide${index + 1}.xml`
    zip.file(path, titleIn(await zip.file(path)!.async('string'), box))
  }
  const presentation = await zip.file('ppt/presentation.xml')?.async('string')
  if (presentation)
    zip.file('ppt/presentation.xml', notesMastersFirst(presentation))
  return await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
}
