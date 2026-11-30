import { describe, expect, it } from 'vitest'
import { loadedFiles } from '../../scripts/measure-visit.ts'

describe('loadedFiles', () => {
  it('lists the scripts, the stylesheets, the preloads, the prefetches and the import map of a page, as absolute URLs', () => {
    const html = [
      '<link rel="stylesheet" href="https://static.example.org/_nuxt/entry.css" crossorigin>',
      '<link rel="modulepreload" as="script" crossorigin href="https://static.example.org/_nuxt/a.js">',
      '<link rel="icon" href="/favicon.svg">',
      '<script type="module" src="https://static.example.org/_nuxt/a.js" crossorigin></script>',
      '<script src="/reveal/reveal.js?v=1&amp;x=2"></script>',
      '<script>inline()</script>',
      '<a href="/elsewhere">link</a>',
      '<link rel="prefetch" href="/_nuxt/later.js">',
      '<script nonce="n" type="importmap">{"imports":{"#entry":"/_nuxt/b.js"}}</script>',
    ].join('')
    expect(loadedFiles(html, 'https://studio.example.org/login')).toEqual([
      'https://static.example.org/_nuxt/entry.css',
      'https://static.example.org/_nuxt/a.js',
      'https://studio.example.org/reveal/reveal.js?v=1&x=2',
      'https://studio.example.org/_nuxt/later.js',
      'https://studio.example.org/_nuxt/b.js',
    ])
  })
})
