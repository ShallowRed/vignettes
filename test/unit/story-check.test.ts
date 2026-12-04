import type { AddressRead } from '@vignettes/core/deck'
import { deckCheckProblems, deckCheckRequests, registerDeckExtension, resetDeckExtensions } from '@vignettes/core/deck'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

beforeAll(() => registerDeckExtension(STORYBOOK_EXTENSION))
afterAll(() => resetDeckExtensions())

const INDEX = 'https://sb.example/index.json'
const ENTRIES = {
  'button--primary': { id: 'button--primary', type: 'story' },
  'button--docs': { id: 'button--docs', type: 'docs' },
}

function deck(storybook: string | undefined, ...ids: string[]): string {
  const header = storybook === undefined ? '---\ntitle: A\n---\n' : `---\ntitle: A\nstorybook: ${storybook}\n---\n`
  return `${header}${ids.map(id => `\n## ${id}\n\n:layout{src="story:${id}"}\n`).join('')}`
}

/** The addresses the check asks for, and the codes and the messages of its problems with these reads. */
function checked(raw: string, reads: Record<string, AddressRead> = {}) {
  const requests = deckCheckRequests(raw)
  const problems = deckCheckProblems(requests, new Map(Object.entries(reads)))
  return { addresses: requests.flatMap(request => request.addresses), problems: problems.map(problem => problem.check === 'extension' ? [problem.code, problem.severity, problem.line, problem.message.en] : []) }
}

const read = (body: unknown): AddressRead => ({ state: 'read', body })

describe('the check of the stories (packages/storybook/src/story-check.ts)', () => {
  it('asks for the index of the Storybook of the deck, once, at the folder of its address', () => {
    expect(checked(deck('https://sb.example/main/?path=/story/a--b', 'button--primary', 'button--primary')).addresses).toEqual(['https://sb.example/main/index.json'])
    expect(checked(deck('http://localhost:6006', 'button--primary')).addresses).toEqual(['http://localhost:6006/index.json'])
    expect(deckCheckRequests('---\ntitle: A\nstorybook: https://sb.example\n---\n\n## Un\n')).toEqual([])
  })

  it('finds nothing for a story of the index', () => {
    expect(checked(deck('https://sb.example', 'button--primary'), { [INDEX]: read({ v: 5, entries: ENTRIES }) }).problems).toEqual([])
  })

  it.each([
    ['absent from the index', 'button--missing'],
    ['a documentation page', 'button--docs'],
    ['named __proto__', '__proto__'],
    ['named constructor', 'constructor'],
  ])('finds a story %s, placed on its id', (_, id) => {
    const raw = deck('https://sb.example', id)
    const [problem] = deckCheckProblems(deckCheckRequests(raw), new Map([[INDEX, read({ v: 5, entries: ENTRIES })]]))
    expect(problem).toMatchObject({ check: 'extension', code: 'story-unknown', severity: 'warning', line: 8 })
    expect(raw.split('\n')[7]!.slice(problem!.column, problem!.column + problem!.length)).toBe(id)
  })

  it('finds a deck that cites a story without a storybook key, once', () => {
    expect(checked(deck(undefined, 'a--b', 'c--d')).problems).toEqual([['story-storybook-missing', 'warning', 7, expect.stringContaining('storybook key')]])
  })

  it.each([
    ['a relative base', '/storybook', {}, 'full https: address'],
    ['an http: base of another host', 'http://sb.example', {}, 'over http:'],
    ['a network failure', 'https://sb.example', { [INDEX]: { state: 'failed', reason: 'network' } }, 'network'],
    ['an error status or a redirection', 'https://sb.example', { [INDEX]: { state: 'failed', reason: 'status' } }, 'redirection'],
    ['an answer that is not JSON', 'https://sb.example', { [INDEX]: { state: 'failed', reason: 'not-json' } }, 'not JSON'],
    ['an answer over the limit', 'https://sb.example', { [INDEX]: { state: 'failed', reason: 'too-large' } }, '5 MB'],
    ['an address the command line refused', 'https://sb.example', { [INDEX]: { state: 'failed', reason: 'refused' } }, 'does not read'],
    ['an index without entries', 'https://sb.example', { [INDEX]: read({ v: 5 }) }, 'entries'],
  ] as [string, string, Record<string, AddressRead>, string][])('leaves the stories unchecked for %s, with the reason', (_, base, reads, reason) => {
    const { addresses, problems } = checked(deck(base, 'button--primary', 'button--missing'), reads)
    expect(addresses).toEqual(base.startsWith('https:') ? [INDEX] : [])
    expect(problems).toEqual([['story-unchecked', 'info', 8, expect.stringContaining(reason)]])
  })
})
