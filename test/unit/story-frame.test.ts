import type { AddressRead } from '@vignettes/core/deck'
import { bodyMedia, bodyMediaLayout, checkDeck, deckCheckProblems, deckCheckRequests, deckImageSources, mediaReferences, readAttribute, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolveFrameHref, storyFrameAnchorAttributes } from '../../packages/storybook/src/story-url.ts'

beforeAll(() => registerDeckExtension(STORYBOOK_EXTENSION))
afterAll(() => resetDeckExtensions())

const INDEX = 'https://sb.example/index.json'
const ENTRIES = {
  'button--primary': { id: 'button--primary', type: 'story' },
}
const read = (body: unknown): AddressRead => ({ state: 'read', body })

describe('mediaLinks in @vignettes/core (attributes.ts, layout.ts, images.ts)', () => {
  it('accepts media references on declared mediaLinks attributes and still refuses unsafe schemes', () => {
    expect(readAttribute('StoryFrame', 'href', 'story:button--primary')).toEqual({
      name: 'href',
      value: 'story:button--primary',
    })
    expect(readAttribute('StoryFrame', 'href', 'https://sb.example/story')).toEqual({
      name: 'href',
      value: 'https://sb.example/story',
    })
    expect(readAttribute('StoryFrame', 'href', 'javascript:alert(1)')).toEqual({ refused: 'url' })
    expect(readAttribute('StoryFrame', 'href', 'data:text/html,<script>alert(1)</script>')).toEqual({ refused: 'url' })

    // Elements without mediaLinks continue refusing media references in href.
    expect(readAttribute('a', 'href', 'story:button--primary')).toEqual({ refused: 'url' })
    expect(readAttribute('quicklink', 'href', 'story:button--primary')).toEqual({ refused: 'url' })
  })

  it('extracts mediaLinks references in mediaReferences without affecting deckImages or bodyMediaLayout', () => {
    const raw = [
      '---',
      'title: Review',
      'storybook: https://sb.example',
      '---',
      '',
      '## Capture',
      '',
      '::StoryFrame{src="/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png" type="image" href="story:button--primary"}',
      '::',
      '',
      '## External',
      '',
      '::StoryFrame{src="/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png" type="image" href="https://sb.example/docs"}',
      '::',
    ].join('\n')

    const refs = mediaReferences(raw)
    expect(refs).toHaveLength(1)
    expect(refs[0]).toMatchObject({ scheme: 'story', id: 'button--primary', line: 8 })
    expect(raw.split('\n')[7]!.slice(refs[0]!.column, refs[0]!.column + refs[0]!.length)).toBe('button--primary')

    // deckImageSources reads only the image src, never href.
    expect(deckImageSources(raw).map(image => image.value)).toEqual([
      '/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
      '/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png',
    ])

    // bodyMedia marks a StoryFrame carrying href as non-movable and bodyMediaLayout omits href.
    const slide = '::StoryFrame{src="/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png" type="image" href="story:button--primary"}\n::'
    const [media] = bodyMedia(slide)
    expect(media).toBeDefined()
    expect(media?.movable).toBe(false)
    expect(bodyMediaLayout(media!)).not.toHaveProperty('href')
  })
})

describe('story check on StoryFrame href="story:..."', () => {
  it.each(['stroy:button--primary', 'localhost:6006/?path=/story/a--b', 'tel:123'])('warns of a href whose scheme no extension declares: %s', (href) => {
    const raw = `---\ntitle: A\n---\n\n## One\n\n::StoryFrame{src="/media/a.png" type="image" href="${href}"}\n::\n`
    const [problem, ...others] = checkDeck(raw)
    expect(others).toEqual([])
    expect(problem).toMatchObject({ check: 'component-attribute', kind: 'unknown-scheme', severity: 'warning', component: 'StoryFrame', name: 'href', line: 7 })
    expect(raw.split('\n')[6]!.slice(problem!.column, problem!.column + problem!.length)).toBe(`href="${href}"`)
  })

  it.each(['story:button--primary', 'https://sb.example/docs', '/slides/other'])('finds nothing in the href %s', (href) => {
    expect(checkDeck(`---\ntitle: A\n---\n\n## One\n\n::StoryFrame{src="/media/a.png" type="image" href="${href}"}\n::\n`)).toEqual([])
  })

  it('checks story references carried by href for unknown stories and missing storybook key', () => {
    const okDeck = '---\ntitle: A\nstorybook: https://sb.example\n---\n\n## One\n\n::StoryFrame{src="/media/a.png" type="image" href="story:button--primary"}\n::\n'
    expect(deckCheckProblems(deckCheckRequests(okDeck), new Map([[INDEX, read({ v: 5, entries: ENTRIES })]]))).toEqual([])

    const unknownDeck = '---\ntitle: A\nstorybook: https://sb.example\n---\n\n## One\n\n::StoryFrame{src="/media/a.png" type="image" href="story:button--missing"}\n::\n'
    const [unknownProblem] = deckCheckProblems(deckCheckRequests(unknownDeck), new Map([[INDEX, read({ v: 5, entries: ENTRIES })]]))
    expect(unknownProblem).toMatchObject({ check: 'extension', code: 'story-unknown', severity: 'warning', line: 8 })
    expect(unknownDeck.split('\n')[7]!.slice(unknownProblem!.column, unknownProblem!.column + unknownProblem!.length)).toBe('button--missing')

    const missingKeyDeck = '---\ntitle: A\n---\n\n## One\n\n::StoryFrame{src="/media/a.png" type="image" href="story:button--primary"}\n::\n'
    const [missingKeyProblem] = deckCheckProblems(deckCheckRequests(missingKeyDeck), new Map())
    expect(missingKeyProblem).toMatchObject({ check: 'extension', code: 'story-storybook-missing', severity: 'warning', line: 7 })
  })
})

describe('storyFrame href resolution and anchor data', () => {
  it('resolves valid URLs and story:<id> references and refuses unsafe or unresolved hrefs', () => {
    const meta = { storybook: 'https://sb.example/main' }

    expect(resolveFrameHref('story:button--primary', meta)).toEqual({
      url: 'https://sb.example/main/index.html?path=/story/button--primary',
      isStory: true,
    })
    expect(resolveFrameHref('story:button--primary', {})).toBeUndefined()
    expect(resolveFrameHref('https://sb.example/docs', meta)).toEqual({
      url: 'https://sb.example/docs',
      isStory: false,
    })
    expect(resolveFrameHref('/slides/other', meta)).toEqual({
      url: '/slides/other',
      isStory: false,
    })

    for (const unsafe of ['', '   ', 'javascript:alert(1)', 'data:text/html,x', 'vbscript:msgbox(1)', 'unknown:foo'])
      expect(resolveFrameHref(unsafe, meta), unsafe).toBeUndefined()
  })

  it('emits data-story-frame-* attributes when present and omits them when missing', () => {
    expect(storyFrameAnchorAttributes({
      missing: true,
      isIframe: true,
      story: 'button--primary',
      storyResolved: false,
      fit: 'cover',
    })).toEqual({})

    expect(storyFrameAnchorAttributes({
      missing: false,
      isIframe: true,
      story: 'button--primary',
      storyResolved: true,
      fit: 'cover',
      label: 'Primary button',
    })).toEqual({
      'data-story-frame-kind': 'iframe',
      'data-story-frame-src': 'story:button--primary',
      'data-story-frame-fit': 'cover',
      'data-story-frame-label': 'Primary button',
    })

    expect(storyFrameAnchorAttributes({
      missing: false,
      isIframe: false,
      src: '/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
      storyResolved: false,
      fit: 'contain',
      title: 'Desktop capture',
    })).toEqual({
      'data-story-frame-kind': 'image',
      'data-story-frame-src': '/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png',
      'data-story-frame-fit': 'contain',
      'data-story-frame-label': 'Desktop capture',
    })

    // When a story fails to resolve and falls back to src, the canonical source is src.
    expect(storyFrameAnchorAttributes({
      missing: false,
      isIframe: false,
      story: 'button--primary',
      storyResolved: false,
      src: '/media/fallback.png',
      fit: 'cover',
    })).toEqual({
      'data-story-frame-kind': 'image',
      'data-story-frame-src': '/media/fallback.png',
      'data-story-frame-fit': 'cover',
      'data-story-frame-label': undefined,
    })
  })
})
