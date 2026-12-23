import { readdirSync, readFileSync } from 'node:fs'
import { resetDeckExtensions } from '@vignettes/core/deck'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerTo } from '../../layers/studio/server/reading/answer'
import { deckFormat } from '../../layers/studio/server/reading/deck-format'
import { measureSlides } from '../../layers/studio/server/reading/measure-slides'
import { registerFormat } from '../../layers/studio/server/reading/register-format'
import { READING_LIMITS } from '../../layers/studio/server/utils/reading-queue'
import { readPresentationText } from '../../packages/nuxt/src/runtime/utils/presentation-data.ts'

// A plugin runs as soon as it is imported: a module imports `defineNitroPlugin`, which Nitro auto-imports in the application.
vi.mock('#imports', () => ({ defineNitroPlugin: (plugin: () => void) => plugin() }))
vi.stubGlobal('defineNitroPlugin', (plugin: () => void) => plugin())

afterEach(() => resetDeckExtensions())

describe('the reading thread', () => {
  it('registers what the modules of the application register in the server', async () => {
    const core = deckFormat()
    registerFormat()
    const thread = deckFormat()
    resetDeckExtensions()
    expect(deckFormat()).toBe(core)

    const packages = new URL('../../packages/', import.meta.url)
    const plugins = new URL('../../layers/studio/server/plugins/', import.meta.url)
    const registers = readdirSync(packages).flatMap(name => readdirSync(new URL(`${name}/`, packages), { recursive: true, encoding: 'utf8' })
      .filter(file => /^src\/runtime\/server\/register\.ts$/.test(file))
      .map(file => new URL(`${name}/${file}`, packages).href))
    expect(registers.length).toBeGreaterThan(0)
    for (const name of readdirSync(plugins)) {
      const plugin = new URL(name, plugins)
      if (/registerDeck(?:Components|Extension)/.test(readFileSync(plugin, 'utf8')))
        registers.push(plugin.href)
    }
    for (const register of registers)
      await import(register)
    expect(thread).toBe(deckFormat())
  })
})

describe('the size of the slides', () => {
  const sizeOf = async (body: string) => measureSlides((await readPresentationText(`---\ntitle: T\n---\n\n${body}`)).slides)

  it('counts the elements and the texts of every slide, those of a stack included', async () => {
    expect(await sizeOf('# Un\n\nTexte\n')).toEqual({ nodes: 4, depth: 2 })
    expect(await sizeOf('# Un\n\nTexte\n\n## Deux\n\nTexte\n\n## Trois\n\nTexte\n')).toEqual({ nodes: 12, depth: 2 })
  })

  it('counts the cells of a CSV block', async () => {
    const csv = (rows: number) => `# Un\n\n\`\`\`csv\n${'1,2\n'.repeat(rows)}\`\`\`\n`
    expect((await sizeOf(csv(100))).nodes - (await sizeOf(csv(50))).nodes).toBeGreaterThanOrEqual(100)
  })

  it('measures the deepest element', async () => {
    expect((await sizeOf(`# Un\n\n${'> '.repeat(50)}a\n`)).depth).toBe(52)
  })
})

describe('the decks of the repository', () => {
  const folders = ['test/e2e/fixtures/decks', 'examples'].map(folder => `${folder}/`)
  const decks = folders.flatMap(folder => readdirSync(folder).filter(name => name.endsWith('.md') && name !== 'README.md').map(name => folder + name))

  it.each(decks)('%s is read under the limits', async (path) => {
    registerFormat()
    const limits = { nodes: READING_LIMITS.nodes, depth: READING_LIMITS.depth }
    const answer = await answerTo({ id: 1, kind: 'present', raw: readFileSync(path, 'utf8'), limits })
    if (path.endsWith('trop-lourd.md'))
      expect(answer).toMatchObject({ unreadable: 'depth', tooHeavy: true })
    else
      expect(answer).toHaveProperty('result')
  })
})
