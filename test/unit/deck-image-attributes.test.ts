import { readFileSync } from 'node:fs'
import { CHARTS_EXTENSION } from '@vignettes/charts/extension'
import { attributeKey, componentKey, DECK_ANNOTATIONS, deckComponentNamed, deckComponents, registerDeckComponents, resetDeckComponents, valueMentions } from '@vignettes/core/deck'
import { SCHEMA_COMPONENTS } from '@vignettes/schemas/components'
import { STORYBOOK_EXTENSION } from '@vignettes/storybook/extension'
import { afterAll, beforeAll, expect, it } from 'vitest'

// The deck on which the end-to-end tests read the address of each image.
const FIXTURE = readFileSync('test/e2e/fixtures/decks/images-du-bac-a-sable.md', 'utf8')

beforeAll(() => registerDeckComponents([...SCHEMA_COMPONENTS, ...STORYBOOK_EXTENSION.components!, ...CHARTS_EXTENSION.components!]))
afterAll(() => resetDeckComponents())

it('the fixture deck of the images writes each attribute of the registry that takes an image', () => {
  const declared = [
    ...DECK_ANNOTATIONS.map(({ tag, images }) => ({ name: tag, images })),
    ...deckComponents(),
  ].flatMap(({ name, images = [] }) => images.map(image => `${componentKey(name)}.${attributeKey(image)}`))
  const written = new Set(valueMentions(FIXTURE).map(({ tag, name }) =>
    `${componentKey(deckComponentNamed(tag)?.name ?? tag)}.${attributeKey(name)}`))
  expect(declared).not.toEqual([])
  expect(declared.filter(attribute => !written.has(attribute))).toEqual([])
})
