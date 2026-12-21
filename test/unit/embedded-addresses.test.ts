import { buildComponentMap } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { resolvedMermaid } from '../../packages/nuxt/src/runtime/utils/embedded-addresses.ts'
import { keepKnownComponents, knownComponentNames } from '../../packages/nuxt/src/runtime/utils/slide-rendering.ts'

const resolve = (src: string) => src.startsWith('https:') || src.startsWith('#') ? undefined : `blob:x/${src}`
/** The attributes of an element as a slide draws it, below an `svg` for an element of SVG. */
function drawn(tag: string, props: Record<string, unknown>, svg = false) {
  const element = { type: 'element' as const, tag, props, children: [] }
  const { children: [root] } = keepKnownComponents({ type: 'root', children: [svg ? { type: 'element', tag: 'svg', props: {}, children: [element] } : element] }, knownComponentNames(), { resolve }) as any
  return (svg ? root.children[0] : root).props
}

describe('the addresses that a slide loads', () => {
  it.each([
    ['video', { src: 'a.mp4', poster: 'b.png' }, { src: 'blob:x/a.mp4', poster: 'blob:x/b.png' }],
    ['audio', { 'data-src': 'a.mp3' }, { 'data-src': 'blob:x/a.mp3' }],
    ['source', { srcset: 'a.png 1x, https://b.test/b.png 2x,c.png' }, { srcset: 'blob:x/a.png 1x, https://b.test/b.png 2x,blob:x/c.png' }],
    ['input', { type: 'image', src: 'a.png' }, { type: 'image', src: 'blob:x/a.png' }],
    ['section', { 'data-background': '/a.png' }, { 'data-background': 'blob:x//a.png' }],
    ['section', { 'data-background': '#123456' }, { 'data-background': '#123456' }],
    ['table', { background: 'a.png' }, { background: 'blob:x/a.png' }],
    ['span', { style: 'color:red;background:url( \'a b.png\' ),url(https://b.test/b.png)' }, { style: 'color:red;background:url(blob:x/a%20b.png),url(https://b.test/b.png)' }],
    ['span', { style: 'background:image-set("a.png" type("image/png"), url(b.png) 2x)' }, { style: 'background:image-set(url(blob:x/a.png) type("image/png"), url(blob:x/b.png) 2x)' }],
    ['span', { style: 'font-family:"Courier New";background:image-set("a.png" 1x)' }, { style: 'font-family:"Courier New";background:image-set(url(blob:x/a.png) 1x)' }],
    ['span', { style: 'background:\\75rl(a.png)' }, { style: 'background:url(blob:x/a.png)' }],
    ['span', { style: 'background:url(\'/l\\\'a.png\')' }, { style: 'background:url(blob:x//l%27a.png)' }],
    ['span', { style: 'background:url(/mon%20plan.svg)' }, { style: 'background:url(blob:x//mon%20plan.svg)' }],
    ['source', { srcset: '/mon%20plan.png 2x' }, { srcset: 'blob:x//mon%20plan.png 2x' }],
    ['span', { style: 'background:url(a.png' }, { style: 'background:url(blob:x/a.png)' }],
    ['span', { ':style': '{"backgroundImage":"url(a.png)","opacity":1}' }, { style: { backgroundImage: 'url(blob:x/a.png)', opacity: 1 } }],
    ['source', { ':srcset': '["a.png 1x"]' }, { srcset: ['blob:x/a.png 1x'] }],
    ['table', { ':background': '["a.png"]' }, { background: ['blob:x/a.png'] }],
  ])('%s %j', (tag, written, expected) => {
    expect(drawn(tag, written)).toEqual(expected)
  })

  it('include those of an SVG, and leave its own parts', () => {
    expect(drawn('image', { href: 'a.png' }, true)).toEqual({ href: 'blob:x/a.png' })
    expect(drawn('use', { 'xlink:href': 'a.svg#b' }, true)).toEqual({ 'xlink:href': 'blob:x/a.svg#b' })
    expect(drawn('use', { href: '#b' }, true)).toEqual({ href: '#b' })
    expect(drawn('rect', { fill: 'url(#b)', mask: 'url(a.svg#b)' }, true)).toEqual({ fill: 'url(#b)', mask: 'url(blob:x/a.svg#b)' })
    expect(drawn('animate', { fill: 'freeze' }, true)).toEqual({ fill: 'freeze' })
  })

  it('leave a link, a frame, and the images that a component or the prose resolves', () => {
    expect(Object.keys(buildComponentMap())).toContain('Image')
    for (const [tag, props] of [['a', { href: 'a.png' }], ['iframe', { src: 'a' }], ['img', { src: 'a.png' }], ['Image', { src: 'a.png' }], ['p', { 'data-preview-link': 'a' }]] as const)
      expect(drawn(tag, props), tag).toEqual(props)
    expect(drawn('Image', { src: 'a.png', style: 'background:url(b.png)' })).toEqual({ src: 'a.png', style: 'background:url(blob:x/b.png)' })
  })

  it('include those of a Mermaid diagram, and leave its links and its labels', () => {
    const code = (image: string, label: string, css: string) => `%%{init: {"themeCSS": "rect { fill: ${css} }"}}%%\nflowchart LR\n  A@{ img: ${image}, label: "Plan", w: 60 }\n  A --> B["<img src='${label}' />"]\n  click B "page.html"\n  C["Voir img et a.png"]\n`
    expect(resolvedMermaid(code('"a b.png"', 'b.png', 'url(c.png)'), resolve)).toBe(code('"blob:x/a%20b.png"', 'blob:x/b.png', 'url(blob:x/c.png)'))
    expect(resolvedMermaid(code('"/a%20b.png"', 'b.png', 'red'), resolve)).toBe(code('"blob:x//a%20b.png"', 'blob:x/b.png', 'red'))
    expect(resolvedMermaid(code('"https://b.test/a.png"', 'https://b.test/b.png', 'red'), resolve)).toBe(code('"https://b.test/a.png"', 'https://b.test/b.png', 'red'))
    expect(resolvedMermaid('%%{init: {"themeCSS": "@import \\"a.css\\";"}}%%', resolve)).toBe('%%{init: {"themeCSS": "@import \\"blob:x/a.css\\";"}}%%')
    expect(resolvedMermaid('A@{ img: a.png }', resolve)).toBe('A@{ img: "blob:x/a.png" }')
  })
})
