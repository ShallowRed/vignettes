import { parseMarkdown, rehypeHighlight } from '@nuxtjs/mdc/runtime'
import { DECK_CODE_THEME } from '@vignettes/core/render'
import { describe, expect, it, vi } from 'vitest'
import { parseSettled } from '../../packages/nuxt/src/runtime/utils/settled-parse.ts'

const highlight = vi.hoisted(() => vi.fn(async () => {
  throw new Error('no highlighter')
}))
vi.mock('#mdc-highlighter', () => ({ default: highlight }))

describe('a code block that the highlighter cannot color', () => {
  it('keeps its text, and the deck is read', async () => {
    const { body } = await parseSettled('# Titre\n\n```json\n{ "a": 1 }\n```\n', {
      rehype: { plugins: { highlight: { instance: rehypeHighlight } } },
    })
    expect(highlight).toHaveBeenCalledOnce()
    expect(JSON.stringify(body)).toContain(JSON.stringify('{ "a": 1 }\n').slice(1, -1))
  })
})

describe('the parse of a deck', () => {
  it('gives the highlighter the themes of a deck code block', async () => {
    // A plugin under the name of the highlighter of MDC, which receives its options.
    let theme: unknown
    const highlight = { instance: (options: { theme: unknown }) => {
      theme = options.theme
      return () => {}
    } }
    await parseSettled('```ts\nconst a = 1\n```', { rehype: { plugins: { highlight } } })
    expect(theme).toEqual(DECK_CODE_THEME)
  })

  it('keeps the paragraph of a component whatever the host sets for its own pages', async () => {
    // `::Image`, under the tag the parser of a deck gives it.
    const text = '::deck-image\nA caption\n::'
    const host = { remark: { plugins: { 'remark-mdc': { options: { autoUnwrap: true } } } } }
    const caption = { type: 'text', value: 'A caption' }
    expect((await parseMarkdown(text, host)).body.children).toMatchObject([{ tag: 'deck-image', children: [caption] }])
    expect((await parseSettled(text, host)).body.children).toMatchObject([{ tag: 'deck-image', children: [{ tag: 'p', children: [caption] }] }])
  })
})
