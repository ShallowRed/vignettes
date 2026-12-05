import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LEGACY_FORMS } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import core from '../../packages/core/package.json' with { type: 'json' }
import { documentationFiles } from './helpers/documentation.ts'

const ROOT = join(import.meta.dirname, '../..')
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

describe('the values the documentation copies from the code', () => {
  it('gives as the last day of reading of an earlier form a readUntil of LEGACY_FORMS', () => {
    const readUntil = new Set(Object.values(LEGACY_FORMS).map(form => form.readUntil))
    const french = new RegExp(`jusqu'au (\\d{1,2}) (${MONTHS.join('|')}) (\\d{4})`, 'g')
    const skills = ['vignettes-decks/skills/writing-decks', 'vignettes-themes/skills/writing-themes'].map(skill => join(ROOT, 'plugins', skill, 'SKILL.md'))
    const dates = [...documentationFiles(), ...skills].flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return [
        ...[...source.matchAll(french)].map(([, day, month, year]) => ({ file, date: `${year}-${String(MONTHS.indexOf(month!) + 1).padStart(2, '0')}-${day!.padStart(2, '0')}` })),
        ...[...source.matchAll(/\buntil (\d{4}-\d{2}-\d{2})\b/g)].map(([, date]) => ({ file, date: date! })),
      ]
    })
    expect(dates.length).toBeGreaterThan(0)
    expect(dates.filter(({ date }) => !readUntil.has(date))).toEqual([])
  })

  it('lists in the README of the core each entry point of its package.json', () => {
    const section = readFileSync(join(ROOT, 'packages/core/README.md'), 'utf8').split('## Entry points')[1]!.split('\n## ')[0]!
    const listed = [...section.matchAll(/`(\.\/[^`]+)`/g)].map(([, entry]) => entry)
    expect(listed.sort()).toEqual(Object.keys(core.exports).sort())
  })
})
