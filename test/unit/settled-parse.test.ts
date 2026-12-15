import { rehypeHighlight } from '@nuxtjs/mdc/runtime'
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
