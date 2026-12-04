import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'

const SCRIPT = resolve('scripts/freeze-deck.js')

/** The story ids `scripts/freeze-deck.js` finds in a deck, against an index that lists them all. */
function referenced(deck: string): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'vignettes-freeze-'))
  try {
    const entries = Object.fromEntries(['a--b', 'c--d', 'e--f'].map(id => [id, { id, type: 'story', importPath: `./${id}.stories.ts` }]))
    writeFileSync(join(folder, 'index.json'), JSON.stringify({ v: 5, entries }))
    writeFileSync(join(folder, 'deck.md'), deck)
    execFileSync(process.execPath, [SCRIPT, join(folder, 'deck.md'), folder, '--json', join(folder, 'report.json')], { stdio: 'ignore' })
    return JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8')).resolved.map((entry: { id: string }) => entry.id)
  }
  finally {
    rmSync(folder, { recursive: true })
  }
}

describe('the stories of a deck to freeze (scripts/freeze-deck.js)', () => {
  it('finds the same stories in either form of :layout, and in the components that embed one', () => {
    const body = (layout: (id: string) => string) => `---\ntitle: A\nstorybook: https://sb.example\n---\n\n## Un\n\n${layout('a--b')}\n\n## Deux\n\n${layout('c--d')}\n\n## Trois\n\n::StoryFrame{story="e--f"}\n::\n`
    const earlier = referenced(body(id => `:layout{story="${id}"}`))
    expect(earlier).toEqual(['a--b', 'c--d', 'e--f'])
    expect(referenced(body(id => `:layout{src="story:${id}"}`))).toEqual(earlier)
  })
})
