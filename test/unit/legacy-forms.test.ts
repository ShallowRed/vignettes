import type { TextChange } from '@vignettes/core/deck'
import { checkDeck, deckMetaSchema, LEGACY_FORMS, LEGACY_FRONTMATTER_KEYS, legacyMentions, parserIdFor, registerDeckExtension, resetDeckExtensions, RevealConfigSchema, splitFrontmatter, SyntaxConfigSchema } from '@vignettes/core/deck'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterEach, describe, expect, it } from 'vitest'
import { headingParser } from '../../packages/nuxt/src/runtime/utils/slide-ast.ts'

function converted(raw: string): string {
  const changes: TextChange[] = legacyMentions(raw).flatMap(mention => mention.changes).sort((a, b) => b.from - a.from)
  return changes.reduce((text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to), raw)
}

afterEach(() => resetDeckExtensions())

describe('legacyMentions', () => {
  it('finds nothing in a deck written in the current format', () => {
    expect(legacyMentions('---\ntitle: A\nsyntax:\n  split: heading\nreveal:\n  transition: fade\n---\n\n# A\n\n:layout{media="right" src="/a.png"}\n')).toEqual([])
  })

  it('marks each earlier key on its name, in the order of the text', () => {
    const raw = '---\nparser: heading\naccess: public\ntransition: fade\ncenter: true\n---\n'
    expect(legacyMentions(raw).map(({ form, line, column, length }) => [form, line, column, length]))
      .toEqual([['parser', 2, 0, 6], ['access', 3, 0, 6], ['transition', 4, 0, 10], ['center', 5, 0, 6]])
  })

  it('writes parser as split under a new syntax key, with the same split', () => {
    const raw = '---\ntitle: A\nparser: heading\ntheme: dsfr\n---\n\n# A\n'
    const result = converted(raw)
    expect(result).toBe('---\ntitle: A\nsyntax:\n  split: heading\ntheme: dsfr\n---\n\n# A\n')
    expect(parserIdFor(splitFrontmatter(result).data)).toBe(parserIdFor(splitFrontmatter(raw).data))
  })

  it('adds the key under the block the deck writes, with its indent', () => {
    expect(converted('---\nreveal:\n    width: 1280\n\ntransition: fade\n---\n'))
      .toBe('---\nreveal:\n    width: 1280\n    transition: fade\n\n---\n')
  })

  it('removes the earlier key when the current one is written, which the reader prefers', () => {
    expect(converted('---\nparser: separator\nsyntax:\n  split: heading\nstatus: private\naccess: public\n---\n'))
      .toBe('---\nsyntax:\n  split: heading\nstatus: private\n---\n')
  })

  it('renames access to status, and removes center', () => {
    expect(converted('---\naccess: public # shared\ncenter: false\n---\n')).toBe('---\nstatus: public # shared\n---\n')
  })

  it('marks unlisted, which has no effect, without an error, and removes it', () => {
    const raw = '---\ntitle: A\nstatus: public\nunlisted: true\n---\n\n# A\n'
    expect(checkDeck(raw).map(({ check, severity, line }) => [check, severity, line])).toEqual([['legacy', 'info', 4]])
    expect(converted(raw)).toBe('---\ntitle: A\nstatus: public\n---\n\n# A\n')
  })

  it('leaves a value written on the next lines, or under a flow mapping, for the author to convert', () => {
    const raw = '---\nsyntax: { split: heading }\nparser: heading\ntransition:\n  fade\n---\n'
    expect(legacyMentions(raw).map(mention => mention.changes)).toEqual([[], []])
  })

  it('writes the earlier attributes of :layout in their current form', () => {
    const raw = '## A\n\n:layout{name="media-right-wide" src="/a.png" previewWidth="1600"}\n\nTexte\n'
    expect(legacyMentions(raw)).toMatchObject([{ form: 'layout', line: 3, column: 0, length: 65 }])
    expect(converted(raw)).toBe('## A\n\n:layout{media="right" size="2/3" src="/a.png" viewport="1600"}\n\nTexte\n')
  })

  it('marks the earlier story attribute of :layout on itself, and converts it into a reference', () => {
    registerDeckExtension(STORYBOOK_EXTENSION)
    const raw = '---\ntitle: A\n---\n\n## A\n\n:layout{story="a--b" lightbox}\n\nTexte\n'
    expect(legacyMentions(raw)).toMatchObject([{ form: 'layout-story', line: 7, column: 8, length: 12 }])
    expect(checkDeck(raw)).toMatchObject([{ check: 'legacy', form: 'layout-story', severity: 'info' }])
    expect(converted(raw)).toBe('---\ntitle: A\n---\n\n## A\n\n:layout{src="story:a--b" lightbox}\n\nTexte\n')
  })

  it('marks an annotation that holds the story attribute and another earlier attribute twice, each mention converting the annotation', () => {
    const raw = '## A\n\n:layout{name="media-right-wide" story="a--b"}\n'
    const mentions = legacyMentions(raw)
    expect(mentions.map(({ form, column }) => [form, column])).toEqual([['layout', 0], ['layout-story', 32]])
    for (const mention of mentions) {
      const [change] = mention.changes
      expect(raw.slice(0, change!.from) + change!.insert + raw.slice(change!.to)).toBe('## A\n\n:layout{media="right" size="2/3" src="story:a--b"}\n')
    }
  })

  it('removes a :layout that converts into no attribute, with its line and the blank line after it', () => {
    expect(converted('## A\n\n:layout{name="full"}\n\nTexte\n')).toBe('## A\n\nTexte\n')
  })
})

describe('the conversion of the components of the earlier format', () => {
  // The slides as the reader lays them out, without the key of their text.
  async function rendered(raw: string) {
    return (await headingParser.parse(raw, {})).map(({ layout, header, body }) => ({ layout, header, body }))
  }

  it('moves the content of a FullScreenImage into its slide and its image into :layout, which the reader lays out alike', async () => {
    const raw = '::FullScreenImage{src="/bg.png" alt="Fond" overlay="0.4" heading="hidden"}\n# Title\n\nThe text.\n::\n\n## Next\n'
    expect(legacyMentions(raw)).toMatchObject([{ form: 'FullScreenImage', line: 1, column: 0, length: 17 }])
    const result = converted(raw)
    expect(result).toBe('# Title\n\nThe text.\n\n:layout{media="behind" src="/bg.png" type="image" alt="Fond" veil="40%" heading="hidden"}\n\n## Next\n')
    expect(await rendered(result)).toEqual(await rendered(raw))
  })

  it('moves the media of a SplitSlide into :layout with its place and its share, which the reader lays out alike', async () => {
    const raw = '### Title\n\n::SplitSlide{src="/a.png" type="image" ratio="1:1" reverse}\nThe text.\n::\n'
    const result = converted(raw)
    expect(result).toBe('### Title\n\nThe text.\n\n:layout{media="left" size="1/2" src="/a.png" type="image"}\n')
    expect(await rendered(result)).toEqual(await rendered(raw))
  })

  it('keeps a paragraph written right above the block apart from its content', async () => {
    const raw = '## T\n\nIntro text\n::SplitSlide{src="/a.png" type="image"}\nThe text.\n::\n'
    const result = converted(raw)
    expect(result).toBe('## T\n\nIntro text\n\nThe text.\n\n:layout{media="right" size="2/3" src="/a.png" type="image"}\n')
    expect(await rendered(result)).toEqual(await rendered(raw))
  })

  it('writes the line endings of a deck in CRLF', async () => {
    const raw = '### Title\r\n\r\n::SplitSlide{src="/a.png" type="image"}\r\nThe text.\r\n::\r\n'
    const result = converted(raw)
    expect(result).toBe('### Title\r\n\r\nThe text.\r\n\r\n:layout{media="right" size="2/3" src="/a.png" type="image"}\r\n')
    expect(await rendered(result)).toEqual(await rendered(raw))
  })

  it('leaves for the author a block on a slide that writes :layout, or whose content would cut other slides', () => {
    const raw = '## A\n\n:layout{heading="compact"}\n\n::SplitSlide{src="/page"}\n::\n\n## B\n\nText\n\n::FullScreenImage{src="/a.png"}\n## C\n::\n'
    expect(legacyMentions(raw).map(({ form, changes }) => [form, changes])).toEqual([['SplitSlide', []], ['FullScreenImage', []]])
    const heading = '---\nparser: heading\n---\n\n### A\n\n::SplitSlide{src="/a.png" type="image"}\n## B\n::\n'
    expect(legacyMentions(heading).filter(({ form }) => form === 'SplitSlide').map(({ changes }) => changes)).toEqual([[]])
  })
})

describe('the registry of legacy forms', () => {
  it('reads a form of wide reach for 12 months and a form of narrow reach for 3 months after its announcement', () => {
    expect(LEGACY_FORMS.parser).toMatchObject({ reach: 'wide', announced: '2026-12-03', readUntil: '2027-12-03' })
    expect(LEGACY_FORMS['layout-story']).toMatchObject({ reach: 'wide', announced: '2026-12-04', readUntil: '2027-12-04' })
    expect(LEGACY_FORMS.center).toMatchObject({ reach: 'narrow', announced: '2026-12-03', readUntil: '2027-03-03' })
    expect(LEGACY_FORMS.unlisted).toMatchObject({ reach: 'narrow', announced: '2026-12-11', readUntil: '2027-03-11' })
  })

  it('converts each frontmatter key into a key the reader reads', () => {
    const nested: Record<string, object> = { syntax: SyntaxConfigSchema.shape, reveal: RevealConfigSchema.shape }
    for (const form of Object.values(LEGACY_FORMS).filter(form => LEGACY_FRONTMATTER_KEYS.includes(form.written) && form.current)) {
      const [root, child] = form.current!.split('.')
      expect(Object.hasOwn(deckMetaSchema().shape, root!), form.current).toBe(true)
      if (child)
        expect(Object.hasOwn(nested[root!]!, child), form.current).toBe(true)
    }
  })
})
