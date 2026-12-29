import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chartSpecSchema } from '@vignettes/charts/runtime/spec.ts'
import { LEGACY_FORMS } from '@vignettes/core/deck'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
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

  it('gives the values that the schema of a chart accepts', () => {
    const accepted = new Set<string>()
    JSON.stringify(z.toJSONSchema(chartSpecSchema, { io: 'input' }), (key, value) => {
      if (key === 'enum')
        accepted.add(value.join(' '))
      return key === 'propertyNames' ? undefined : value
    })
    const readme = readFileSync(join(ROOT, 'packages/charts/README.md'), 'utf8')
    const section = readme.split('## Accepted values')[1]!.split('\n## ')[0]!
    const documented = [...section.matchAll(/^- [^:]+: (.+)$/gm)]
      .map(([, values]) => [...values!.matchAll(/`([^`]+)`/g)].map(([, value]) => value).filter(value => value !== 'null').join(' '))
    expect(documented.sort()).toEqual([...accepted].sort())
  })
})
