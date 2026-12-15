import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkDeck, DECK_COMPONENT_GROUPS, deckComponentNamed, resetDeckExtensions, writtenComponentNames } from '@vignettes/core/deck'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { registerKnownComponents } from '../../packages/cli/src/components.ts'

const SANDBOX = join(import.meta.dirname, '../../site/app/sandbox')

describe.each(['exemple.fr.md', 'example.en.md'])('the example deck %s of the sandbox', (file) => {
  const raw = readFileSync(join(SANDBOX, file), 'utf8')

  beforeAll(registerKnownComponents)
  afterAll(resetDeckExtensions)

  it('has no problem', () => {
    expect(checkDeck(raw)).toEqual([])
  })

  it('shows a component of each family of the core', () => {
    const families = new Set(writtenComponentNames(raw).map(name => deckComponentNamed(name)?.group))
    expect([...families]).toEqual(expect.arrayContaining([...DECK_COMPONENT_GROUPS]))
  })
})
