import { describe, expect, it } from 'vitest'
import { withStaticBase } from '../../layers/studio/server/utils/frozen-page'
import { isLoadedBundleFile } from '../../layers/studio/shared/storage/static-s3'

const base = 'https://instance-static.s3.fr-par.scw.cloud/frozen/s1/'

// The forms a frozen deck page uses, as the bundle of a published deck held them
// on 2026-12-01: its stylesheets, reveal, its theme, the fonts of an inline style,
// a Storybook frame, the link to that story, and the assets of the deck.
const page = [
  '<link rel="stylesheet" href="../../_nuxt/entry.Dx1.css" crossorigin>',
  '<link rel="stylesheet" href="../../themes/dsfr/theme.css">',
  '<link rel="stylesheet" href="../../reveal/reveal.css">',
  '<link rel="icon" href="../../favicon.svg">',
  '<script src="../../reveal/reveal.js"></script>',
  '<style>@font-face{src:url(/frozen/talk/_fonts/a.woff2) format("woff2")}h1{background:url(&quot;/frozen/talk/themes/dsfr/bg.svg&quot;)}i{background:url(\'../../images/a.png\')}</style>',
  '<section data-background-image="../../backgrounds/b.svg">',
  '<img src="../../images/a.png" srcset="../../images/a.png 1x, ../../images/a@2x.png 2x" alt="">',
  '<iframe data-src="/frozen/talk/_storybook/iframe.html?id=a--b&amp;viewMode=story"></iframe>',
  '<a href="/frozen/talk/_storybook/iframe.html?id=a--b&amp;viewMode=story" data-preview-link>Open</a>',
  '<a href="../../images/a.png">image</a>',
  '<video poster="../../images/p.png"></video>',
  '<script src="../../scaled-frame.js"></script>',
  '<link rel="alternate" href="../../source/talk.md">',
  '</section>',
].join('\n')

describe('withStaticBase', () => {
  const rewritten = withStaticBase(page, 'talk', 'slides/talk--standalone/index.html', base)

  it('sends each loaded file of the bundle to the static bucket', () => {
    for (const value of [
      `href="${base}_nuxt/entry.Dx1.css"`,
      `href="${base}themes/dsfr/theme.css"`,
      `href="${base}reveal/reveal.css"`,
      `src="${base}reveal/reveal.js"`,
      `url(${base}_fonts/a.woff2)`,
      `url(&quot;${base}themes/dsfr/bg.svg&quot;)`,
      `url('${base}images/a.png')`,
      `data-background-image="${base}backgrounds/b.svg"`,
      `src="${base}images/a.png" srcset="${base}images/a.png 1x, ${base}images/a@2x.png 2x"`,
      `data-src="${base}_storybook/iframe.html?id=a--b&amp;viewMode=story"`,
      `poster="${base}images/p.png"`,
    ])
      expect(rewritten).toContain(value)
  })

  it('leaves every link <a> and the files outside the inclusion list to the container', () => {
    expect(rewritten).toContain('<a href="/frozen/talk/_storybook/iframe.html?id=a--b&amp;viewMode=story" data-preview-link>')
    expect(rewritten).toContain('<a href="../../images/a.png">')
    expect(rewritten).toContain('href="../../favicon.svg"')
    expect(rewritten).toContain('src="../../scaled-frame.js"')
    expect(rewritten).toContain('href="../../source/talk.md"')
  })

  it('names the static bucket for loaded files only, and leaves no loaded file to the container outside a link <a>', () => {
    for (const [, value] of rewritten.matchAll(/https:\/\/instance-static\.s3\.fr-par\.scw\.cloud\/frozen\/s1\/([^"'\s)&?]+)/g))
      expect(isLoadedBundleFile(value!), value).toBe(true)
    const withoutLinks = rewritten.replace(/<a\b[^>]*>/g, '')
    for (const [, value] of withoutLinks.matchAll(/(?:\.\.\/\.\.\/|\/frozen\/talk\/)([^"'\s)&?]+)/g))
      expect(isLoadedBundleFile(value!), value).toBe(false)
  })

  it('resolves a relative value against the page, and leaves a file out of the bundle to the container', () => {
    expect(withStaticBase('<script src="../../reveal/reveal.js"></script><img src=\'./images/a.png\' data-srcset="./images/a.png 1x">', 'talk', 'index.html', base))
      .toBe(`<script src="../../reveal/reveal.js"></script><img src='${base}images/a.png' data-srcset="${base}images/a.png 1x">`)
  })

  it('keeps a data candidate of a srcset whole', () => {
    expect(withStaticBase('<img srcset="data:image/png;base64,AAAA 1x, ../../images/a@2x.png 2x">', 'talk', 'slides/talk--standalone/index.html', base))
      .toBe(`<img srcset="data:image/png;base64,AAAA 1x, ${base}images/a@2x.png 2x">`)
  })

  it('leaves the page of another bundle unchanged', () => {
    expect(withStaticBase('<script src="/frozen/other/reveal/reveal.js"></script>', 'talk', 'slides/talk--standalone/index.html', base)).toBe('<script src="/frozen/other/reveal/reveal.js"></script>')
  })
})
