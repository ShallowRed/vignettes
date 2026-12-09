import {
  serializeFrontmatter,
  splitFrontmatter,
  stringifyDocument,
  stripFrontmatter,
} from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'

describe('splitFrontmatter', () => {
  it('parses nested keys the legacy flat parser dropped (margins bug)', () => {
    const md = '---\ntheme: brand\nreveal:\n  margin: 0.2\n  width: 1200\n---\n\n# Slide'
    const { data, body, hasFrontmatter } = splitFrontmatter(md)
    expect(hasFrontmatter).toBe(true)
    expect(data).toEqual({ theme: 'brand', reveal: { margin: 0.2, width: 1200 } })
    expect(body).toBe('\n# Slide')
  })

  it('handles documents without frontmatter', () => {
    const { data, body, hasFrontmatter } = splitFrontmatter('# Just a title')
    expect(hasFrontmatter).toBe(false)
    expect(data).toEqual({})
    expect(body).toBe('# Just a title')
  })

  it.each([
    ['---\ntitle: T\nlist: [a, b\nlang: fr\n---\nbody', 4],
    ['---\nlogo: &l a.png\nicon: *l\n---\nbody', 3],
    ['---\ntitle: T\n  bad: indent\n---\nbody', 3],
    ['---\ntitle: "T\n---\nbody', 2],
    ['---\r\ntitle: T\r\nlist: [a\r\n---\r\nbody', 3],
  ])('gives the error and its line in the block for %j, with empty data', (md, line) => {
    const { data, yamlError, yamlErrorLine } = splitFrontmatter(md)
    expect([data, typeof yamlError, yamlErrorLine]).toEqual([{}, 'string', line])
  })

  it('parses arrays', () => {
    const md = '---\naliases:\n  - /old\n  - /older\n---\nbody'
    expect(splitFrontmatter(md).data).toEqual({ aliases: ['/old', '/older'] })
  })
})

describe('stripFrontmatter', () => {
  it('keeps the blank line after the fence, like the legacy helper', () => {
    expect(stripFrontmatter('---\ntheme: brand\n---\n\n# x')).toBe('\n# x')
  })
})

describe('serializeFrontmatter / stringifyDocument round-trips', () => {
  it('round-trips through YAML preserving nested structure', () => {
    const data = { theme: 'brand', reveal: { margin: 0.2, width: 1200 }, backgrounds: { h1: '/a.png' } }
    const yaml = serializeFrontmatter(data)
    expect(splitFrontmatter(`---\n${yaml}---\n\nbody`).data).toEqual(data)
  })

  it('emits the existing on-the-wire shape', () => {
    const out = stringifyDocument({ theme: 'brand' }, '# Slide')
    expect(out.startsWith('---\n')).toBe(true)
    expect(out).toContain('\n---\n\n# Slide')
  })

  it('returns body only when there is no frontmatter', () => {
    expect(stringifyDocument({}, '# Slide')).toBe('# Slide')
  })
})
