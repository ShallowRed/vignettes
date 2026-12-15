import { setDefaultTheme, setThemeRegistry } from '@vignettes/core/theme'
import { afterEach, describe, expect, it } from 'vitest'
import { presentationOf, readPresentationText } from '../../packages/nuxt/src/runtime/utils/presentation-data.ts'

afterEach(() => {
  setThemeRegistry(null)
  setDefaultTheme(null)
})

describe('the data of a presentation', () => {
  it('takes the Reveal options of a theme registered after the text was read', async () => {
    const reading = await readPresentationText('---\ntitle: T\ntheme: brand\nreveal:\n  slideNumber: true\n---\n\n# Titre\n')
    setThemeRegistry({ tokens: { brand: { name: 'brand', reveal: { width: 1600, slideNumber: false } } } })
    expect(presentationOf(reading).metadata).toMatchObject({ title: 'T', theme: 'brand', reveal: { width: 1600, slideNumber: true } })
  })

  it('takes the fallback theme of the process that draws, which the reading leaves out', async () => {
    const reading = await readPresentationText('# Titre\n')
    setDefaultTheme('minimal')
    expect(reading.frontmatter).not.toHaveProperty('theme')
    expect(presentationOf(reading).metadata).toMatchObject({ title: 'Titre', theme: 'minimal' })
  })

  it('reads a separator deck by the key of its frontmatter', async () => {
    const { slides } = await readPresentationText('---\nsyntax:\n  split: separator\n---\n\n# Un\n\n## Même diapositive\n\n---\n\n# Deux\n')
    expect(slides).toHaveLength(2)
  })
})
