import type { ComponentGroup, DeckExtension, MediaScheme } from '@vignettes/core/deck'
import {
  bodyMedia,
  bodyMediaLayout,
  checkDeck,
  checkDeckFiles,
  deckChecks,
  deckImageSources,
  deckMetaSchema,
  frontmatterEmbedKeys,
  headerKeys,
  inferMediaType,
  layoutForPlacement,
  mediaReferences,
  parseMediaReference,
  readAttribute,
  readDeckFile,
  readLayout,
  registerDeckExtension,
  resetDeckExtensions,
  unreadImagePaths,
} from '@vignettes/core/deck'
import { resolveSlideMedia } from '@vignettes/core/render'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { headingParser } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'
import { DEMO_TEXT, demoScheme } from './helpers/demo-check.ts'

const frameScheme = (resolve: MediaScheme['resolve'] = (id, meta) => `${String(meta.demo ?? 'https://demo.example')}/frame/${id}`) => demoScheme(resolve)

const DEMO_GROUP: ComponentGroup = { name: 'demo', label: DEMO_TEXT, icon: 'i-lucide-box', after: 'text', media: true }

const DEMO: DeckExtension = {
  name: 'demo',
  componentGroup: DEMO_GROUP,
  components: [{ name: 'DemoFrame', group: 'demo', layout: { attributes: { src: 'src', title: 'alt' }, references: { item: 'demo' } } }],
  mediaSchemes: [frameScheme()],
  headerKey: { schema: z.string().refine(value => value.startsWith('https://'), { message: 'Expected an https:// address' }), embed: true, description: DEMO_TEXT },
  checks: [{ scheme: 'demo', codes: { 'demo-unknown': 'warning' }, addresses: () => [], problems: () => [] }],
}

const media = (attributes: Record<string, unknown>) => readLayout(attributes).layout.media

afterEach(() => resetDeckExtensions())

describe('parseMediaReference', () => {
  it('reads a scheme and an id, registered once an extension declares the scheme', () => {
    expect(parseMediaReference('demo:a--b')).toEqual({ scheme: 'demo', id: 'a--b', registered: false })
    registerDeckExtension(DEMO)
    expect(parseMediaReference('demo:a--b')).toEqual({ scheme: 'demo', id: 'a--b', registered: true })
  })

  it('reads no reference in an empty id, an address scheme or a path', () => {
    registerDeckExtension(DEMO)
    for (const value of ['demo:', 'https://x', 'javascript:x', 'mailto:a@b.c', '//x', '/images/a.png', 'Demo:x', ' demo:x', undefined])
      expect(parseMediaReference(value), String(value)).toBeUndefined()
  })
})

describe('registerDeckExtension', () => {
  it('registers the components, the schemes, the key of the frontmatter and the checks, and replaces an extension registered again', () => {
    registerDeckExtension(DEMO)
    registerDeckExtension({ ...DEMO, checks: [] })
    expect(deckChecks()).toEqual([])
    expect(headerKeys().get('demo')?.embed).toBe(true)
    expect(bodyMedia('::DemoFrame{item="x"}\n::')).toMatchObject([{ component: 'DemoFrame', movable: true }])
  })

  it.each([
    ['a scheme name outside the form', { name: 'bad', mediaSchemes: [{ ...frameScheme(), name: 'Demo' }] }, /media scheme name/],
    ['a scheme name of an address scheme', { name: 'bad', mediaSchemes: [{ ...frameScheme(), name: 'https' }] }, /media scheme name/],
    ['a scheme another extension declares', { name: 'other', mediaSchemes: [frameScheme()] }, /declared twice/],
    ['a key of the core', { name: 'theme', headerKey: DEMO.headerKey }, /key of the core/],
    ['a code of the core', { name: 'other', mediaSchemes: [{ ...frameScheme(), name: 'other' }], checks: [{ ...DEMO.checks![0]!, scheme: 'other', codes: { 'layout-unused': 'info' } }] }, /problem code/],
    ['a code of another extension', { name: 'other', mediaSchemes: [{ ...frameScheme(), name: 'other' }], checks: [{ ...DEMO.checks![0]!, scheme: 'other' }] }, /problem code/],
    ['a component group of the core', { name: 'other', componentGroup: { name: 'media', label: DEMO_TEXT, icon: 'i-lucide-box', after: 'text' } }, /component group/],
    ['a component group of another extension', { name: 'other', componentGroup: DEMO_GROUP }, /component group/],
    ['a block check with a code of another extension', { name: 'other', components: [{ name: 'Other', group: 'media' }], blockChecks: [{ component: 'Other', codes: { 'demo-unknown': 'error' }, problems: () => [] }] }, /problem code/],
    ['a block check of a component it does not declare', { name: 'other', blockChecks: [{ component: 'DemoFrame', codes: {}, problems: () => [] }] }, /does not declare/],
    ['a check of a scheme it does not declare', { name: 'other', checks: [{ ...DEMO.checks![0]!, scheme: 'demo', codes: {} }] }, /does not declare/],
  ] as [string, DeckExtension, RegExp][])('refuses %s', (_, extension, message) => {
    registerDeckExtension(DEMO)
    expect(() => registerDeckExtension(extension)).toThrow(message)
  })
})

describe('a media reference in the src of :layout', () => {
  const deck = (layout: string) => `---\ntitle: A\n---\n\n## Un\n\n${layout}\n\nTexte\n`

  it('passes the check with its extension, and is a warning without it', () => {
    registerDeckExtension(DEMO)
    expect(checkDeck(deck(':layout{src="demo:x"}'))).toEqual([])
    resetDeckExtensions()
    expect(checkDeck(deck(':layout{src="demo:x"}'))).toEqual([{ check: 'layout', severity: 'warning', kind: 'unknown-scheme', attribute: 'src', line: 7, column: 8, length: 12 }])
  })

  it('reads an address of another scheme as a reference of an unknown scheme, without a pane', () => {
    registerDeckExtension(DEMO)
    expect(checkDeck(deck(':layout{src="ftp://x"}')).map(problem => [problem.check, problem.severity])).toEqual([['layout', 'warning']])
    expect(media({ src: 'ftp://x' })).toBeUndefined()
    expect(resolveSlideMedia(readLayout({ src: 'ftp://x' }).layout.media)).toBeNull()
    expect(readAttribute('layout', 'src', 'javascript:x')).toEqual({ refused: 'url' })
    expect(readAttribute('img', 'src', 'demo:x')).toEqual({ refused: 'url' })
  })

  it('takes no media behind the text, and leaves it there', () => {
    registerDeckExtension(DEMO)
    expect(readLayout({ media: 'behind', src: 'demo:x' }).issues).toEqual([{ kind: 'behind-needs-image', attribute: 'src' }])
    expect(layoutForPlacement({ src: 'demo:x', alt: 'A' }, 'behind')).toEqual({ media: 'behind', alt: 'A' })
  })

  it('resolves to the frame of its scheme, with the frontmatter of the deck', () => {
    registerDeckExtension(DEMO)
    expect(inferMediaType('demo:x.png', 'image')).toBe('iframe')
    expect(resolveSlideMedia(media({ src: 'demo:x' }), { demo: 'https://own.example' })).toMatchObject({ src: 'https://own.example/frame/x', type: 'iframe' })
    expect(resolveSlideMedia(media({ src: 'demo:x' }), {})).toMatchObject({ src: 'https://demo.example/frame/x', type: 'iframe' })
  })

  it('gives a frame for an address that ends as an image, with or without type="image"', () => {
    registerDeckExtension({ ...DEMO, mediaSchemes: [frameScheme(id => `https://demo.example/${id}.png`)] })
    for (const attributes of [{ src: 'demo:x' }, { src: 'demo:x', type: 'image' }]) {
      expect(resolveSlideMedia(media(attributes))).toMatchObject({ src: 'https://demo.example/x.png', type: 'iframe' })
    }
  })

  it.each(['javascript:alert(1)', 'http://example.com', '//example.com'])('keeps out of the pane the address %s that a scheme resolves', (address) => {
    registerDeckExtension({ ...DEMO, mediaSchemes: [frameScheme(() => address)] })
    expect(resolveSlideMedia(media({ src: 'demo:x' }))).toBeNull()
  })

  it('reaches the renderer as the text MDC reads, without an element of its own', async () => {
    registerDeckExtension(DEMO)
    const [slide] = await headingParser.parse('## Un\n\n:layout{src="demo:x"}\n\nTexte')
    expect(slide!.layout?.media).toMatchObject({ placement: 'right', src: 'demo:x' })
    expect(JSON.stringify(slide!.body)).not.toContain('demo:x')
    expect(resolveSlideMedia(slide!.layout?.media)?.src).toBe('https://demo.example/frame/x')
  })
})

describe('the media references of a deck', () => {
  it('are never images', () => {
    registerDeckExtension(DEMO)
    const raw = '---\ntitle: A\n---\n\n## Un\n\n:layout{src="demo:shot.png"}\n\n## Deux\n\n::DemoFrame{src="shot.png" item="x"}\n::\n'
    expect(deckImageSources(raw)).toEqual([])
    // The src of a component that draws a frame is a page, which the command line leaves as written.
    expect(unreadImagePaths(raw).map(path => [path.value, path.line])).toEqual([['shot.png', 11]])
    expect(checkDeckFiles(raw, new Map()).map(problem => [problem.check, problem.line])).toEqual([['image-unread', 11]])
  })

  it('are placed on their id, in :layout and in the attributes a component names', () => {
    registerDeckExtension(DEMO)
    const raw = '## Un\n\n:layout{src="demo:a--b"}\n\n::DemoFrame{title="T" item=c}\n::\n\n:layout{src="/a.png"}'
    expect(mediaReferences(raw)).toEqual([
      { scheme: 'demo', id: 'a--b', line: 3, column: 18, length: 4 },
      { scheme: 'demo', id: 'c', line: 5, column: 27, length: 1 },
    ])
  })

  it('go to the src of :layout from the attribute a component names', () => {
    registerDeckExtension(DEMO)
    expect(bodyMediaLayout({ component: 'DemoFrame', attributes: { item: 'x', title: 'T' } })).toEqual({ alt: 'T', src: 'demo:x' })
  })
})

describe('the key of the frontmatter of an extension', () => {
  it('is read with the keys of the core, and refused on its line', () => {
    registerDeckExtension(DEMO)
    expect(deckMetaSchema().safeParse({ demo: 'https://x' }).success).toBe(true)
    expect(readDeckFile('---\ntitle: A\ndemo: ftp://x\n---\n')).toMatchObject({ valid: false, issues: [{ key: 'demo', reason: 'value' }] })
    expect(checkDeck('---\ntitle: A\ndemo: ftp://x\n---\n')).toMatchObject([{ check: 'frontmatter', key: 'demo', line: 3 }])
    expect(frontmatterEmbedKeys()).toContain('demo')
    resetDeckExtensions()
    expect(readDeckFile('---\ntitle: A\ndemo: ftp://x\n---\n').valid).toBe(true)
  })
})

describe('the extension of @vignettes/storybook', () => {
  it('resolves a story with the storybook key of the deck, and gives no pane without it', () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    expect(resolveSlideMedia(media({ src: 'story:a--b' }), { storybook: 'https://sb.example' })?.src).toBe('https://sb.example/iframe.html?id=a--b&viewMode=story')
    expect(resolveSlideMedia(media({ src: 'story:a--b' }), {})).toBeNull()
  })

  it('refuses a storybook key outside the addresses of a deck on its line, and takes a valid one', () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    expect(checkDeck('---\ntitle: A\nstorybook: "javascript:alert(1)"\n---\n')).toMatchObject([{ check: 'frontmatter', key: 'storybook', reason: 'address', line: 3 }])
    expect(checkDeck('---\ntitle: A\nstorybook: https://sb.example\n---\n')).toEqual([])
    expect(frontmatterEmbedKeys()).toContain('storybook')
  })
})
