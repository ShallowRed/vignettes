import { describe, expect, it } from 'vitest'
import { leafSectionIndices, readFramesFromSection, sectionElementAt } from '../../layers/studio/src/utils/reveal-comment-dom'

interface FakeEl {
  tagName: string
  classes: string[]
  attrs: Record<string, string>
  dataset: Record<string, string>
  children: FakeEl[]
  parentElement: FakeEl | null
  getAttribute: (name: string) => string | null
  querySelector: (selector: string) => FakeEl | null
  querySelectorAll: (selector: string) => FakeEl[]
}

function el(
  tag: string,
  opts: { classes?: string[], attrs?: Record<string, string>, dataset?: Record<string, string>, children?: FakeEl[] } = {},
): FakeEl {
  const node: FakeEl = {
    tagName: tag.toUpperCase(),
    classes: opts.classes ?? [],
    attrs: opts.attrs ?? {},
    dataset: opts.dataset ?? {},
    children: [],
    parentElement: null,
    getAttribute(name) {
      return name in this.attrs ? this.attrs[name]! : null
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null
    },
    querySelectorAll(selector) {
      const results: FakeEl[] = []
      const visit = (current: FakeEl) => {
        for (const child of current.children) {
          if (matches(child, selector))
            results.push(child)
          visit(child)
        }
      }
      visit(this)
      return results
    },
  }
  for (const child of opts.children ?? []) {
    child.parentElement = node
    node.children.push(child)
  }
  return node
}

function matches(node: FakeEl, selector: string): boolean {
  if (selector === '.slides')
    return node.classes.includes('slides')
  if (selector === '.scroll-page')
    return node.classes.includes('scroll-page')
  if (selector === '.story-frame__media[data-story-frame-kind][data-story-frame-src]') {
    return node.classes.includes('story-frame__media')
      && Boolean(node.dataset.storyFrameKind)
      && Boolean(node.dataset.storyFrameSrc)
  }
  const scrollExact = selector.match(/^\.scroll-page section\[data-index-h="(\d+)"\]\[data-index-v="(\d+)"\]$/)
  if (scrollExact) {
    return node.tagName === 'SECTION'
      && node.attrs['data-index-h'] === scrollExact[1]
      && node.attrs['data-index-v'] === scrollExact[2]
  }
  const scrollHorizontal = selector.match(/^\.scroll-page section\[data-index-h="(\d+)"\]:not\(\[data-index-v\]\)$/)
  if (scrollHorizontal) {
    return node.tagName === 'SECTION'
      && node.attrs['data-index-h'] === scrollHorizontal[1]
      && !('data-index-v' in node.attrs)
  }
  return false
}

function frame(kind: 'image' | 'iframe', src: string): FakeEl {
  return el('div', {
    classes: ['story-frame__media'],
    dataset: { storyFrameKind: kind, storyFrameSrc: src },
  })
}

describe('reveal-comment-dom', () => {
  it('resolves horizontal slides and vertical stacks in standard Reveal DOM', () => {
    const s0 = el('section')
    const s1v0 = el('section', { children: [frame('iframe', 'story:demo--a')] })
    const s1v1 = el('section', { children: [frame('image', '/images/capture.png')] })
    const stack1 = el('section', { children: [s1v0, s1v1] })
    const s2 = el('section', { children: [frame('image', '/images/end.png')] })
    const root = el('div', { classes: ['reveal'], children: [el('div', { classes: ['slides'], children: [s0, stack1, s2] })] })

    const rootEl = root as unknown as HTMLElement
    expect(sectionElementAt(rootEl, 0, 0)).toBe(s0)
    expect(sectionElementAt(rootEl, 1, 0)).toBe(s1v0)
    expect(sectionElementAt(rootEl, 1, 1)).toBe(s1v1)
    expect(sectionElementAt(rootEl, 2, 0)).toBe(s2)

    expect(leafSectionIndices(rootEl, s1v0 as unknown as HTMLElement)).toEqual({ h: 1, v: 0 })
    expect(leafSectionIndices(rootEl, s1v1 as unknown as HTMLElement)).toEqual({ h: 1, v: 1 })
    expect(leafSectionIndices(rootEl, s2 as unknown as HTMLElement)).toEqual({ h: 2, v: 0 })

    expect(readFramesFromSection(s1v0 as unknown as HTMLElement)).toEqual([{ index: 0, kind: 'iframe', src: 'story:demo--a' }])
    expect(readFramesFromSection(s1v1 as unknown as HTMLElement)).toEqual([{ index: 0, kind: 'image', src: '/images/capture.png' }])
  })

  it('resolves vertical stack slides and frames inside Reveal scrollView .scroll-page wrappers', () => {
    const page = (section: FakeEl) => el('div', {
      classes: ['scroll-page'],
      children: [el('div', { classes: ['scroll-page-content'], children: [section] })],
    })
    const s0 = el('section', { attrs: { 'data-index-h': '0', 'data-index-v': '0' } })
    const s1v0 = el('section', { attrs: { 'data-index-h': '1', 'data-index-v': '0' }, children: [frame('iframe', 'story:demo--a')] })
    const s1v1 = el('section', { attrs: { 'data-index-h': '1', 'data-index-v': '1' }, children: [frame('image', '/images/capture.png')] })
    const s2 = el('section', { attrs: { 'data-index-h': '2', 'data-index-v': '0' }, children: [frame('image', '/images/end.png')] })
    const root = el('div', {
      classes: ['reveal'],
      children: [el('div', { classes: ['slides'], children: [page(s0), page(s1v0), page(s1v1), page(s2)] })],
    })

    const rootEl = root as unknown as HTMLElement
    expect(sectionElementAt(rootEl, 1, 0)).toBe(s1v0)
    expect(sectionElementAt(rootEl, 1, 1)).toBe(s1v1)
    expect(sectionElementAt(rootEl, 2, 0)).toBe(s2)

    expect(leafSectionIndices(rootEl, s1v1 as unknown as HTMLElement)).toEqual({ h: 1, v: 1 })
    expect(leafSectionIndices(rootEl, s2 as unknown as HTMLElement)).toEqual({ h: 2, v: 0 })

    expect(readFramesFromSection(sectionElementAt(rootEl, 1, 1))).toEqual([{ index: 0, kind: 'image', src: '/images/capture.png' }])
    expect(readFramesFromSection(sectionElementAt(rootEl, 2, 0))).toEqual([{ index: 0, kind: 'image', src: '/images/end.png' }])
  })
})
