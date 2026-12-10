import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { describe, expect, it } from 'vitest'
import headingId from '../../site/heading-id.ts'

const parse = (source: string) => parseMarkdown(source, { remark: { plugins: { 'heading-id': { instance: headingId } } } })

describe('the heading id plugin of the documentation site', () => {
  it('gives a heading the id written after it, and leaves it out of the text of the heading and of the table of contents', async () => {
    const { body, toc } = await parse('## Les annotations {#annotations}\n\nTexte.\n\n### Une annotation\n')
    expect(body.children[0]).toMatchObject({ tag: 'h2', props: { id: 'annotations' }, children: [{ type: 'text', value: 'Les annotations' }] })
    expect(toc?.links).toEqual([{ id: 'annotations', depth: 2, text: 'Les annotations', children: [{ id: 'une-annotation', depth: 3, text: 'Une annotation' }] }])
  })

  it('leaves the id that MDC makes from the text of a heading without one', async () => {
    const { body } = await parse('## L\'en-tête\n')
    expect(body.children[0]).toMatchObject({ tag: 'h2', props: { id: 'len-tête' }, children: [{ type: 'text', value: 'L\'en-tête' }] })
  })
})
