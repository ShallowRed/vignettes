import type { PreviewFindings } from '../../packages/editor/src/utils/editor-issues'
import { EditorState } from '@codemirror/state'
import { blockingProblems, checkDeck, PARAGRAPH_BRACKET_LIMIT, TABLE_CELL_LIMIT } from '@vignettes/core/deck'
import { knownThemes } from '@vignettes/core/theme'
import { describe, expect, it } from 'vitest'
import { listedFrontmatterProblems } from '../../packages/editor/src/utils/editor-frontmatter'
import { editorIssues } from '../../packages/editor/src/utils/editor-issues'

const t = ((key: string, params?: Record<string, unknown>) => params?.keys || params?.date ? `${key} ${JSON.stringify({ keys: params.keys, description: params.description, date: params.date })}` : key) as Parameters<typeof editorIssues>[2]
const none: PreviewFindings = { overflow: null, brokenImages: [], frontmatter: [], unknown: [], deck: [], rendering: [] }

describe('editorIssues', () => {
  it('lists the errors first, then by line', () => {
    const issues = editorIssues('a\nb\nc', {
      ...none,
      overflow: { line: 1, slide: 1 },
      deck: [
        { check: 'legacy', severity: 'info', form: 'center', line: 1, column: 0, length: 1, changes: [] },
        { check: 'unclosed', severity: 'error', name: 'Columns', colons: ':::', line: 2, column: 0, length: 10 },
        { check: 'layout', severity: 'error', kind: 'missing-source', attribute: 'src', line: 3, column: 0, length: 3 },
      ],
    }, t, 'fr', () => undefined)
    expect(issues.map(issue => [issue.severity, issue.line])).toEqual([['error', 2], ['error', 3], ['warning', 1], ['info', 1]])
  })

  it('reports a directive whose attributes cannot be read once, as malformed', () => {
    const issues = editorIssues('::Quote{author="X}', {
      ...none,
      deck: [{ check: 'malformed', severity: 'error', name: 'Quote', reason: 'quote', line: 1, column: 0, length: 18 }],
      unknown: [{ name: 'Quote', line: 1, column: 0, length: 7 }],
    }, t, 'fr', () => undefined)
    expect(issues.map(issue => issue.message)).toEqual(['editor.diagnostics.malformedAttributes.quote'])
  })

  it('reports a component the preview could not render as an error, with the reference of the component', () => {
    const [issue] = editorIssues(':i{}', {
      ...none,
      rendering: [{ name: 'i', line: 1, column: 0, length: 2 }],
    }, t, 'fr', docs => docs)
    expect(issue).toMatchObject({ line: 1, severity: 'error', short: 'editor.diagnostics.renderFailedShort', message: 'editor.diagnostics.renderFailed', docs: '/reference/components#iconinline' })
  })

  it('states a legacy form in the interface language and offers its conversion for the text as it stands', () => {
    const raw = '---\ntitle: A\ncenter: true\n---\n'
    const [issue] = editorIssues(raw, { ...none, deck: checkDeck(raw) }, t, 'en', () => undefined)
    expect(issue).toMatchObject({ line: 3, severity: 'info', short: 'editor.diagnostics.legacyShort', fix: { label: 'editor.convert' } })
    expect(issue!.message).toContain('`align` attribute of `:layout`')
    expect(issue!.message).toContain('"date":"March 3, 2027"')
    const state = EditorState.create({ doc: raw })
    expect(state.update(issue!.fix!.change(state, state.doc.line(3).from)!).state.doc.toString()).toBe('---\ntitle: A\n---\n')
  })

  it('leaves to its own checks the frontmatter, the theme and the unknown components that checkDeck finds', () => {
    const raw = '---\ntitle: T\ntheme: maison\nreveal:\n  width: large\n---\n\n## Un\n\n::Callout\nTexte\n::\n\n::Quote{author="X}\n::\n'
    const deck = checkDeck(raw)
    expect(deck.map(problem => problem.check)).toEqual(expect.arrayContaining(['frontmatter', 'unknown-theme', 'unknown-component', 'malformed']))
    const findings = {
      ...none,
      frontmatter: listedFrontmatterProblems(raw, t),
      unknown: [{ name: 'Callout', line: 10, column: 0, length: 9 }],
    }
    const ownChecks = new Set(['frontmatter', 'unknown-theme', 'unknown-component'])
    expect(editorIssues(raw, { ...findings, deck }, t, 'fr', () => undefined))
      .toEqual(editorIssues(raw, { ...findings, deck: deck.filter(problem => !ownChecks.has(problem.check)) }, t, 'fr', () => undefined))
  })

  it('lists each error that blocks a publication, those the guide of the frontmatter leaves out included', () => {
    for (const raw of ['# No frontmatter\n', '---\nlang: fr\n---\n', '---\ntitle:\n---\n', '---\ntitle: A\nlang:\n---\n', '---\ntitle: A\nreveal: { width: large }\n---\n']) {
      const deck = checkDeck(raw)
      const listed = editorIssues(raw, { ...none, frontmatter: listedFrontmatterProblems(raw, t), deck }, t, 'fr', () => undefined)
      for (const blocking of blockingProblems(deck))
        expect(listed).toContainEqual(expect.objectContaining({ line: blocking.line, severity: 'error' }))
    }
  })

  it('names an empty value empty, and another refused value refused', () => {
    const shorts = (raw: string) => editorIssues(raw, { ...none, frontmatter: listedFrontmatterProblems(raw, t), deck: checkDeck(raw) }, t, 'fr', () => undefined).map(issue => issue.short)
    expect(shorts('---\ntitle: A\nlang:\n---\n')).toEqual([expect.stringContaining('editor.frontmatter.emptyValueShort')])
    expect(shorts('---\ntitle: A\nreveal: { width: large }\n---\n')).toEqual([expect.stringContaining('editor.frontmatter.invalidValueShort')])
    const messages = (raw: string) => editorIssues(raw, { ...none, frontmatter: listedFrontmatterProblems(raw, t), deck: checkDeck(raw) }, t, 'fr', () => undefined).map(issue => issue.message)
    expect(messages('---\ntitle: A\nreveal: { width: large }\n---\n')).toEqual(['editor.frontmatter.expected.number'])
    expect(messages('---\ntitle: A\nsyntax: { split: foo }\n---\n')).toEqual([expect.stringMatching(/^editor\.frontmatter\.invalidValue \{"keys":".+"\}$/)])
  })

  it('lists lines over the limit of closing brackets as an error on the line they start on, with the limit in the interface language', () => {
    const raw = `---\ntitle: A\n---\n\n## Un\n\nTexte\n${']'.repeat(PARAGRAPH_BRACKET_LIMIT + 1)}\n`
    const withParams = ((key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key) as Parameters<typeof editorIssues>[2]
    expect(editorIssues(raw, { ...none, deck: checkDeck(raw) }, withParams, 'fr', () => undefined)).toEqual([expect.objectContaining({
      line: 7,
      severity: 'error',
      short: 'editor.diagnostics.tooManyBracketsShort {"line":7}',
      message: `editor.diagnostics.tooManyBrackets {"limit":"2\u202F000"}`,
    })])
  })

  it('lists tables over the limit of cells as an error on the header of the table, with the limit in the interface language', () => {
    const raw = `---\ntitle: A\n---\n\n## Un\n\n| n |\n|---|\n${'| 1 |\n'.repeat(TABLE_CELL_LIMIT + 1)}`
    const withParams = ((key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key) as Parameters<typeof editorIssues>[2]
    expect(editorIssues(raw, { ...none, deck: checkDeck(raw) }, withParams, 'fr', () => undefined)).toEqual([expect.objectContaining({
      line: 7,
      severity: 'error',
      short: 'editor.diagnostics.tooManyTableCellsShort {"line":7}',
      message: `editor.diagnostics.tooManyTableCells {"limit":"${TABLE_CELL_LIMIT.toLocaleString('fr')}"}`,
    })])
  })

  it('lists a media reference of a scheme no extension declares as a warning on its src', () => {
    const raw = '---\ntitle: A\n---\n\n## Un\n\n:layout{src="demo:x"}\n'
    const [issue] = editorIssues(raw, { ...none, deck: checkDeck(raw) }, t, 'fr', () => undefined)
    expect(issue).toMatchObject({ line: 7, column: 8, severity: 'warning', short: 'editor.diagnostics.layoutUnknownSchemeShort', message: 'editor.diagnostics.layoutUnknownScheme' })
  })

  it('lists the values that a refused value of :layout may take, or gives an example', () => {
    const withParams = ((key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key) as Parameters<typeof editorIssues>[2]
    const raw = '---\ntitle: A\n---\n\n## Un\n\n:layout{src="/a.png" media="droite" veil="fort"}\n'
    const issues = editorIssues(raw, { ...none, deck: checkDeck(raw) }, withParams, 'fr', () => undefined)
    expect(issues.map(({ short, message }) => [short, message])).toEqual(expect.arrayContaining([
      [
        'editor.diagnostics.layoutInvalidValueShort {"line":7,"name":"media","values":"right, left, top, bottom, behind"}',
        'editor.diagnostics.layoutInvalidValue {"name":"media","values":"right, left, top, bottom, behind"}',
      ],
      [
        'editor.diagnostics.layoutInvalidTextShort {"line":7,"name":"veil"}',
        'editor.diagnostics.layoutInvalidText {"name":"veil","example":"40%"}',
      ],
    ]))
  })

  it('lists the themes and the values of a key of the front matter in the short messages', () => {
    const withParams = ((key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key) as Parameters<typeof listedFrontmatterProblems>[1]
    const themes = knownThemes().join(', ')
    expect(listedFrontmatterProblems('---\ntitle: A\ntheme: dsf\n---\n', withParams).map(problem => problem.short))
      .toEqual([`editor.frontmatter.unknownThemeShort ${JSON.stringify({ line: 3, theme: 'dsf', themes })}`])
    expect(listedFrontmatterProblems('---\ntitle: A\nreveal:\n  transition: slid\n---\n', withParams).map(problem => problem.short))
      .toEqual(['editor.frontmatter.expectedValueShort {"line":4,"key":"reveal.transition","values":"slide, fade, none, convex, concave, zoom"}'])
  })

  it('states a problem of a check of an extension in the interface language', () => {
    const [issue] = editorIssues('a', {
      ...none,
      deck: [{ check: 'extension', severity: 'warning', code: 'demo-unknown', message: { fr: 'x inconnu', en: 'x unknown' }, line: 1, column: 0, length: 1 }],
    }, t, 'en', () => undefined)
    expect(issue).toMatchObject({ line: 1, severity: 'warning', short: 'x unknown', message: 'x unknown' })
  })

  it('lists an unknown component as a warning', () => {
    const raw = '---\ntitle: T\n---\n\n::Callout\nTexte\n::\n'
    const listed = editorIssues(raw, { ...none, unknown: [{ name: 'Callout', line: 5, column: 0, length: 9 }], deck: checkDeck(raw) }, t, 'fr', () => undefined)
    expect(listed).toEqual([expect.objectContaining({ line: 5, severity: 'warning' })])
  })

  it('names a refused nested key by its path, and places an unreadable block on the line checkDeck gives', () => {
    const withParams = ((key: string, params?: Record<string, unknown>) => params ? `${key} ${JSON.stringify(params)}` : key) as Parameters<typeof listedFrontmatterProblems>[1]
    expect(listedFrontmatterProblems('---\ntitle: A\nreveal:\n  width: large\n---\n', withParams).map(problem => problem.short))
      .toEqual(['editor.frontmatter.invalidValueShort {"line":4,"key":"reveal.width"}'])
    const raw = '---\ntitle: A\nlang: fr\n  theme: dsfr\n---\n'
    expect(listedFrontmatterProblems(raw, t).map(problem => problem.line)).toEqual(checkDeck(raw).map(problem => problem.line))
  })

  it('reads a frontmatter value that holds a line separator U+2028', () => {
    expect(listedFrontmatterProblems('---\ntitle: a\u2028b\n---\n', key => key)).toEqual([])
  })
})
