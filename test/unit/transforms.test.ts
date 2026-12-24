import { inferMediaType, readLayout, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import {
  behindMedia,
  resolveSlideBackground,
  resolveSlideMedia,
} from '@vignettes/core/render'
import { setThemeRegistry } from '@vignettes/core/theme'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildStoryUrl } from '../../packages/storybook/src/story-url.ts'

// A tenant theme with backgrounds, registered the way the server does at runtime.
beforeAll(() => setThemeRegistry({
  tokens: {
    brand: {
      name: 'brand',
      backgrounds: { h1: '/themes/brand/assets/slide-contrast.png', h2: '/themes/brand/assets/slide-contrast.png', h3: '/themes/brand/assets/slide-subtle.png' },
    },
  },
}))
beforeAll(() => registerDeckExtension(STORYBOOK_EXTENSION))
afterAll(() => {
  setThemeRegistry(null)
  resetDeckExtensions()
})

const media = (attributes: Record<string, unknown>) => readLayout(attributes).layout.media

describe('resolveSlideMedia (extracted from SlideContent.mediaParts)', () => {
  it('returns null without a media or behind the text', () => {
    expect(resolveSlideMedia(undefined)).toBeNull()
    expect(resolveSlideMedia(media({ alt: 'x' }))).toBeNull()
    expect(resolveSlideMedia(media({ media: 'behind', src: '/images/x.png' }))).toBeNull()
  })

  it('resolves a story id to a scaled, interactive iframe', () => {
    const frame = resolveSlideMedia(media({ src: 'story:comp--page' }), { storybook: 'https://sb.example' })!
    expect(frame.type).toBe('iframe')
    expect(frame.src).toBe('https://sb.example/iframe.html?id=comp--page&viewMode=story')
    expect(frame.scaled).toBe(true)
    expect(frame.interactive).toBe(true) // no lightbox → interactive in place
    expect(frame.viewport).toBe(1440)
  })

  it('resolves a story reference to the address of its story, and to no pane without the storybook key or the extension', () => {
    expect(resolveSlideMedia(media({ src: 'story:a--b' }), { storybook: 'https://sb.example/main/' })?.src).toBe(buildStoryUrl('https://sb.example/main/', 'a--b'))
    expect(resolveSlideMedia(media({ src: 'story:a--b' }), {})).toBeNull()
    expect(resolveSlideMedia(media({ src: 'story:a--b' }), { storybook: 'http://sb.example' })).toBeNull()
    const written = media({ src: 'story:a--b' })
    resetDeckExtensions()
    expect(resolveSlideMedia(written, { storybook: 'https://sb.example' })).toBeNull()
    registerDeckExtension(STORYBOOK_EXTENSION)
  })

  it('names the component that shows the media in the text of a slide', () => {
    const component = (src: string) => resolveSlideMedia(media({ src }), { storybook: 'https://sb.example' })?.component
    expect(component('story:a--b')).toBe('StoryFrame')
    expect(component('https://example.com')).toBe('Iframe')
    expect(component('/images/x.png')).toBe('Image')
  })

  it('honors the viewport and disables scaling on fit=contain', () => {
    const frame = resolveSlideMedia(media({ src: 'story:c--p', viewport: '1600', fit: 'contain' }), { storybook: 'https://sb' })!
    expect(frame.fit).toBe('contain')
    expect(frame.scaled).toBe(false)
    expect(frame.viewport).toBe(1600)
  })

  it('falls back to an explicit image src/type', () => {
    const image = resolveSlideMedia(media({ src: '/images/x.png', type: 'image' }))!
    expect(image.type).toBe('image')
    expect(image.scaled).toBe(false)
  })

  it('exposes lightbox preview link/image', () => {
    const frame = resolveSlideMedia(media({ src: 'story:c--p', lightbox: true }), { storybook: 'https://sb' })!
    expect(frame.hasLightbox).toBe(true)
    expect(frame.interactive).toBe(false)
    expect(frame.previewLink).toBe(frame.src)
    const img = resolveSlideMedia(media({ src: '/images/y.png', type: 'image', lightbox: 'true' }))!
    expect(img.previewImage).toBe('/images/y.png')
  })

  it('shows a page as a frame and an image file as an image when no type is given', () => {
    expect(resolveSlideMedia(media({ src: '/slides/demo' }))!.type).toBe('iframe')
    expect(resolveSlideMedia(media({ src: '/images/x.svg?v=2' }))!.type).toBe('image')
    expect(inferMediaType('/images/x.png', 'iframe')).toBe('iframe')
  })
})

describe('resolveSlideBackground (precedence preserved)', () => {
  it('slide override wins over the theme', () => {
    expect(resolveSlideBackground({ backgroundImage: '/o.png', headingLevel: 'h1' }, 'brand')).toBe('/o.png')
  })

  it('a media behind the text wins over the slide override', () => {
    const layout = readLayout({ media: 'behind', src: '/images/behind.png', veil: '40%' }).layout
    expect(resolveSlideBackground({ backgroundImage: '/o.png', headingLevel: 'h3', layout }, 'brand')).toBe('/images/behind.png')
    expect(behindMedia({ layout })?.veil).toBe(0.4)
  })

  it('frontmatter custom backgrounds win over theme tokens', () => {
    const r = resolveSlideBackground({ headingLevel: 'h1' }, 'brand', { h1: '/custom.png' })
    expect(r).toBe('/custom.png')
  })

  it('falls back to theme tokens by heading level', () => {
    expect(resolveSlideBackground({ headingLevel: 'h1' }, 'brand')).toBe('/themes/brand/assets/slide-contrast.png')
  })

  it('gives the section background to a section and the content background to another ## slide', () => {
    expect(resolveSlideBackground({ headingLevel: 'h2', section: true }, 'brand')).toBe('/themes/brand/assets/slide-contrast.png')
    expect(resolveSlideBackground({ headingLevel: 'h2' }, 'brand')).toBe('/themes/brand/assets/slide-subtle.png')
  })

  it('returns undefined for a theme with no backgrounds', () => {
    expect(resolveSlideBackground({ headingLevel: 'h1' }, 'minimal')).toBeUndefined()
  })

  it('leaves out a background of the frontmatter that is not a string', () => {
    expect(resolveSlideBackground({ headingLevel: 'h1' }, 'brand', { h1: 3, default: '/custom.png' } as never)).toBe('/custom.png')
    expect(resolveSlideBackground({ headingLevel: 'h1' }, 'brand', { default: 3 } as never)).toBeUndefined()
  })
})
