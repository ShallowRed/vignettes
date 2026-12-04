import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const CORE = join(root, 'packages/core/src')
const STORY_RE = /\bstor(?:y|ies|ybook)\b/i

/**
 * The files of the core that still name the story or Storybook, by the lines
 * they may name it on; every line of a file without a pattern.
 * - The helpers of the freeze, which issue 40 rewrites.
 * - The palette group of the components of `@vignettes/storybook`.
 * - The reading of the earlier `:layout{story=…}`, until its last day of reading.
 */
const NAMING_THE_STORY: Readonly<Record<string, RegExp | undefined>> = {
  'render/embed-storybook.ts': undefined,
  'render/index.ts': /embed-storybook/,
  'deck/resolve.ts': undefined,
  'deck/components.ts': /DECK_COMPONENT_GROUPS/,
  'deck/layout.ts': /MEDIA_GROUPS|LEGACY_REFERENCE_ATTRIBUTES/,
  'deck/legacy-forms.ts': undefined,
}

describe('the core without the story (packages/core/src)', () => {
  it('names the story or Storybook on the listed lines only', () => {
    const files = readdirSync(CORE, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'))
    const naming = files.flatMap(file => readFileSync(join(CORE, file), 'utf8').split('\n').map((line, index) => ({ file, line: index + 1, text: line })).filter(({ text }) => STORY_RE.test(text)))
    const outside = naming.filter(({ file, text }) => !Object.hasOwn(NAMING_THE_STORY, file) || !(NAMING_THE_STORY[file]?.test(text) ?? true))
    expect(outside.map(({ file, line }) => `${file}:${line}`)).toEqual([])
  })
})
