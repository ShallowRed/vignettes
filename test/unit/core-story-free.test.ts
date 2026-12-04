import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const CORE = join(root, 'packages/core/src')
const STORY_RE = /\bstor(?:y|ies|ybook)\b/i

// The files of the core that read the story or Storybook themselves.
const NAMING_THE_STORY = [
  'deck/components.ts',
  'deck/images.ts',
  'deck/layout.ts',
  'deck/model.ts',
  'deck/resolve.ts',
  'deck/schema.ts',
  'deck/urls.ts',
  'render/deck-messages.ts',
  'render/embed-storybook.ts',
  'render/frame-focus.ts',
  'render/index.ts',
  'render/reveal.ts',
  'render/storybook.ts',
  'render/transforms.ts',
]

describe('the core without the story (packages/core/src)', () => {
  it('names the story or Storybook in the listed files only', () => {
    const files = readdirSync(CORE, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'))
    const naming = files.filter(file => STORY_RE.test(readFileSync(join(CORE, file), 'utf8')))
    expect(naming.filter(file => !NAMING_THE_STORY.includes(file))).toEqual([])
  })
})
