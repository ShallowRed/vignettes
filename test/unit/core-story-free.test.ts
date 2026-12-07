import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STORYBOOK_COMPONENTS } from '@vignettes/storybook/components'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const CORE = join(root, 'packages/core/src')
const STORY_RE = /storybook|\bstor(?:y|ies)\b/i
/** The components of `@vignettes/storybook`, as a deck writes them. */
const COMPONENT_RE = new RegExp(`::(?:${STORYBOOK_COMPONENTS.map(component => component.name).join('|')})\\b`)

/**
 * The files of the core that still name the story or Storybook, by the lines
 * they may name it on; every line of a file without a pattern: the reading of
 * the earlier `:layout{story=…}`, until its last day of reading.
 */
const NAMING_THE_STORY: Readonly<Record<string, RegExp | undefined>> = {
  'deck/layout.ts': /LEGACY_REFERENCE_ATTRIBUTES/,
  'deck/legacy-forms.ts': undefined,
}

describe('the core without the story (packages/core/src)', () => {
  it('names the story, Storybook or its components on the listed lines only', () => {
    const files = readdirSync(CORE, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'))
    const naming = files.flatMap(file => readFileSync(join(CORE, file), 'utf8').split('\n').map((line, index) => ({ file, line: index + 1, text: line })).filter(({ text }) => STORY_RE.test(text) || COMPONENT_RE.test(text)))
    const outside = naming.filter(({ file, text }) => !Object.hasOwn(NAMING_THE_STORY, file) || !(NAMING_THE_STORY[file]?.test(text) ?? true))
    expect(outside.map(({ file, line }) => `${file}:${line}`)).toEqual([])
  })
})
