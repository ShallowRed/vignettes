import type { Slide } from '@vignettes/core/deck'
import { CHARTS_EXTENSION } from '@vignettes/charts/extension'
import { BUILT_IN_COMPONENTS, componentKey, deckComponents, inLanguage, readLayout, registerDeckComponents, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { NATIVE_COMPONENTS, writePptx } from '@vignettes/pptx'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import { demoScheme } from './helpers/demo-check.ts'

afterEach(() => resetDeckExtensions())

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&apos;').replace(/"/g, '&quot;')

describe('the components the PowerPoint writer writes natively', () => {
  it('names built-in components of the deck contract', () => {
    const builtIn = BUILT_IN_COMPONENTS.map(component => component.name)
    expect(NATIVE_COMPONENTS.filter(name => !builtIn.includes(name))).toEqual([])
  })

  it('writes any other registered component as a frame with its label', async () => {
    registerDeckComponents(SCHEMA_COMPONENTS)
    registerDeckExtension(STORYBOOK_EXTENSION)
    registerDeckExtension(CHARTS_EXTENSION)
    const native = new Set(NATIVE_COMPONENTS.map(componentKey))
    const framed = deckComponents().filter(component => !component.parent && !native.has(componentKey(component.name)))
    expect(framed.length).toBeGreaterThan(0)
    for (const component of framed) {
      const body = { type: 'root', children: [{ type: 'element', tag: component.name, props: {}, children: [{ type: 'text', value: 'Contenu du composant' }] }] }
      const bytes = await writePptx({ meta: { lang: 'fr' }, slides: [{ headingLevel: 'h3', body }] }, { resolveUrl: url => url, loadImage: async () => undefined })
      const zip = await JSZip.loadAsync(bytes)
      const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
      expect(xml, component.name).toContain(`<a:t>${escapeXml(inLanguage(component.label, 'fr') || component.name)}</a:t>`)
      expect(xml, component.name).not.toContain('Contenu du composant')
    }
  })

  it('labels the frame of a component with its text alternative', async () => {
    registerDeckExtension(CHARTS_EXTENSION)
    const body = { type: 'root', children: [{ type: 'element', tag: 'Chart', props: { alt: 'Poids des scripts par approche' }, children: [] }] }
    const bytes = await writePptx({ meta: { lang: 'fr' }, slides: [{ headingLevel: 'h3', body }] }, { resolveUrl: url => url, loadImage: async () => undefined })
    const xml = await (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml')!.async('string')
    expect(xml).toContain('<a:t>Poids des scripts par approche</a:t>')
  })
})

describe('the frames of the media references', () => {
  /** The text and the links of each slide the writer writes for `slides`. */
  async function written(slides: Slide[], meta: Record<string, unknown>) {
    const bytes = await writePptx({ meta: { lang: 'fr', ...meta }, slides }, { resolveUrl: url => url, loadImage: async () => undefined })
    const zip = await JSZip.loadAsync(bytes)
    return Promise.all(slides.map(async (_, index) => [
      await zip.file(`ppt/slides/slide${index + 1}.xml`)!.async('string'),
      await zip.file(`ppt/slides/_rels/slide${index + 1}.xml.rels`)!.async('string'),
    ].join('\n')))
  }
  const body = (...children: unknown[]) => ({ type: 'root', children })

  it('writes a story of :layout, in either form, and of a StoryFrame as a frame of StoryFrame with the link of the story', async () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    const slides: Slide[] = [
      { headingLevel: 'h3', body: body(), layout: readLayout({ src: 'story:a--b' }).layout },
      { headingLevel: 'h3', body: body(), layout: readLayout({ story: 'a--b' }).layout },
      { headingLevel: 'h3', body: body({ type: 'element', tag: 'StoryFrame', props: { story: 'c--d' }, children: [] }) },
    ]
    const [reference, earlier, frame] = await written(slides, { storybook: 'https://sb.example' })
    for (const xml of [reference!, earlier!]) {
      expect(xml).toContain('<a:t>Écran Storybook</a:t>')
      expect(xml).toContain('https://sb.example/iframe.html?id=a--b&amp;viewMode=story')
    }
    expect(frame).toContain('https://sb.example/iframe.html?id=c--d&amp;viewMode=story')
  })

  it('draws the image of a StoryFrame with its caption, and writes no link to an image', async () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    const frame = (props: Record<string, unknown>) => ({ type: 'element', tag: 'StoryFrame', props, children: [] })
    const loaded: string[] = []
    const bytes = await writePptx({ meta: { lang: 'fr', storybook: 'https://sb.example' }, slides: [
      { headingLevel: 'h3', body: body(frame({ src: '/media/a.png', label: 'La plage' })) },
      { headingLevel: 'h3', body: body(frame({ src: '/media/b', type: 'image' })) },
      { headingLevel: 'h3', body: body({ type: 'element', tag: 'Screens', props: {}, children: [frame({ src: '/media/c.png' }), frame({ story: 'c--d' })] }) },
    ] }, {
      resolveUrl: url => new URL(url, 'https://slides.example').href,
      resolveImageUrl: src => `blob:${src}`,
      loadImage: async (url) => {
        loaded.push(url)
        return { data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', width: 1, height: 1 }
      },
    })
    expect(loaded).toEqual(['blob:/media/a.png', 'blob:/media/b'])
    const zip = await JSZip.loadAsync(bytes)
    const all = (await Promise.all(Object.keys(zip.files).filter(path => path.startsWith('ppt/slides/')).map(path => zip.file(path)?.async('string')))).join('\n')
    expect(all).toContain('La plage')
    expect(all).not.toContain('slides.example')
    expect(all).toContain('https://sb.example')
  })

  it('writes no link to an address a scheme resolves that the page refuses', async () => {
    for (const address of ['javascript:alert(1)', 'http://example.com']) {
      registerDeckExtension({ name: 'demo', mediaSchemes: [demoScheme(() => address)] })
      const [xml] = await written([{ headingLevel: 'h3', body: body(), layout: readLayout({ src: 'demo:x' }).layout }], {})
      expect(xml).not.toContain(address)
    }
  })
})
