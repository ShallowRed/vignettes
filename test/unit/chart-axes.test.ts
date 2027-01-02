import type { DrawnAxes, PanelFrame, ScaleName } from '../../packages/charts/src/runtime/figure/axes.ts'
import { describe, expect, it } from 'vitest'
import { chartNumbers, panelAxes } from '../../packages/charts/src/runtime/figure/axes.ts'
import { columnNames, nameLines, numbersScale, rowNames } from '../../packages/charts/src/runtime/figure/names.ts'

// Each character is 10 pixels wide, and a line of text 20 pixels high.
const TEXT = { size: 20, widthOf: (text: string) => text.length * 10 }

describe('nameLines', () => {
  it.each([
    ['a name that fits', 'Accueil', 100, ['Accueil']],
    ['a name cut at its spaces, on even lines', 'Affaires juridiques et commande publique', 300, ['Affaires juridiques', 'et commande publique']],
    ['a name cut after its hyphens', 'Rosny-sous-Bois', 100, ['Rosny-', 'sous-Bois']],
    ['a word longer than a line', 'Interministérialité', 100, ['Interministérialité']],
    ['an empty name', '', 100, ['']],
  ])('writes %s', (_, name, width, lines) => {
    expect(nameLines(name, width, TEXT.widthOf)).toEqual(lines)
  })
})

describe('columnNames', () => {
  const names = ['Ressources humaines', 'Accueil']

  it('writes the names in their columns, on several lines', () => {
    expect(columnNames(names, 120, 250, TEXT)).toEqual({ lines: [['Ressources', 'humaines'], ['Accueil']] })
  })

  it('leans the names wider than their columns', () => {
    expect(columnNames(names, 60, 250, TEXT)).toEqual({ lines: [['Ressources humaines'], ['Accueil']], angle: -45 })
  })

  it('writes upright the names too long to lean, on the lines their columns hold', () => {
    expect(columnNames(names, 60, 100, TEXT)).toEqual({ lines: [['Ressources', 'humaines'], ['Accueil']], angle: -90 })
  })

  it('writes one name in several on columns narrower than a line', () => {
    const { lines, angle } = columnNames(Array.from({ length: 100 }, (_, index) => `${index + 100}`), 10, 250, TEXT)
    expect(angle).toBeUndefined()
    expect(lines.flat()).toEqual(['100', '104', '108', '112', '116', '120', '124', '128', '132', '136', '140', '144', '148', '152', '156', '160', '164', '168', '172', '176', '180', '184', '188', '192', '196'])
  })
})

describe('rowNames', () => {
  it('gives the distance between two rows whose names do not touch', () => {
    expect(rowNames(['Ressources humaines', 'Accueil'], 120, TEXT)).toEqual({ lines: [['Ressources', 'humaines'], ['Accueil']], step: 30 })
    expect(rowNames(['Accueil'], 120, TEXT)).toEqual({ lines: [['Accueil']], step: 20 })
  })
})

describe('numbersScale', () => {
  it('makes the numbers wider than their columns smaller, down to half their size', () => {
    expect(numbersScale(70, 85, 20)).toBe(1)
    expect(numbersScale(100, 85, 20)).toBe(0.8)
    expect(numbersScale(400, 85, 20)).toBe(0.5)
  })
})

describe('panelAxes', () => {
  // A scale as a drawing of Plot gives it: `step` belongs to the scales of categories.
  const numbers = (...domain: number[]) => ({ type: 'linear', domain, range: [0, 800] })
  const names = (domain: unknown[], step: number) => ({ type: 'band', domain, range: [0, 800], step })
  const axes = (scales: Partial<Record<ScaleName, object>>, frame: Partial<PanelFrame> = {}, drawn: Partial<DrawnAxes> = {}) => panelAxes(
    { scale: name => scales[name] as never, shown: () => true, ...drawn },
    { stretch: { across: 1, down: 1 }, width: 800, panels: 1, margin: 0, fixedHeight: false, text: TEXT, numbers: chartNumbers('fr'), ...frame },
  )
  const written = (axis: { tickFormat: (value: never) => string } | undefined, value: unknown) => axis!.tickFormat(value as never)

  it('groups the digits of a value, and keeps those of a year together', () => {
    const { options } = axes({ x: names([2023, 2024], 200), y: numbers(0, 2480) })
    expect(written(options.x, 2024)).toBe('2024')
    expect(written(options.y, 2480)).toBe('2\u202F480')
    expect(written(axes({ x: numbers(2018, 2024) }).options.x, 2024)).toBe('2024')
    expect(written(axes({ y: numbers(1500, 2480) }).options.y, 2480)).toBe('2\u202F480')
  })

  it('leaves the numbers of an axis their room, and writes no part of a year', () => {
    // 800 pixels for a million, in numbers of 9 characters: one every 200 000.
    expect(axes({ x: numbers(0, 1_000_000) }).options.x!.tickSpacing).toBe(160)
    expect(axes({ x: numbers(2020, 2023) }).options.x!.tickSpacing).toBeCloseTo(800 / 3)
    // Twelve months on 800 pixels leave each half its room, which has no name.
    expect(axes({ x: numbers(1, 12) }).options.x!.tickSpacing).toBeCloseTo(800 / 11)
  })

  it('spaces the numbers of an axis for the size at which its marks are drawn', () => {
    // 800 pixels for 9 000: one number every 500. At an eighth of this size, one every 5 000.
    const spacing = (key: 'x' | 'y', stretch: PanelFrame['stretch']) => axes({ [key]: numbers(0, 9000) }, { stretch }).options[key]!.tickSpacing
    expect(spacing('y', { across: 0.125, down: 1 })).toBeCloseTo(800 / 18)
    expect(spacing('y', { across: 1, down: 0.125 })).toBeCloseTo(100 * 5 / 9)
    expect(spacing('x', { across: 0.125, down: 1 })).toBeCloseTo(100 * 10 / 9)
  })

  it('writes the names of the rows on one line while the marks keep their room, or in the margin the description gives them', () => {
    const y = names(['Ressources humaines', 'Accueil'], 36)
    const lines = (frame: Partial<PanelFrame>) => written(axes({ y }, frame).options.y, 'Ressources humaines')
    expect(lines({ width: 400 })).toBe('Ressources humaines')
    expect(lines({ width: 300 })).toBe('Ressources\nhumaines')
    expect(lines({ width: 400, panels: 2 })).toBe('Ressources\nhumaines')
    expect(lines({ width: 300, margin: 200 })).toBe('Ressources humaines')
  })

  it('keeps the rows at their height until the names of two of them take several lines', () => {
    const height = (...rows: string[]) => axes({ y: names(rows, 20) }, { width: 300 }).rowsHeight
    expect(height('Accueil', 'Finances', 'Logistique')).toBe(3 * 40)
    expect(height('Accueil', 'Ressources humaines', 'Finances')).toBe(3 * 40)
    expect(height('Accueil', 'Ressources humaines', 'Systèmes d’information')).toBe(3 * 45)
  })

  it('counts no blank after the last row', () => {
    expect(axes({ y: { ...names(['Oui', 'Non'], 20), paddingInner: 1 / 3 } }).rowsHeight).toBeCloseTo(2 * 40 - 40 / 3)
  })

  it('leaves the rows the height the description gives them', () => {
    expect(axes({ y: names(['Ressources humaines', 'Systèmes d’information'], 45) }, { width: 300, fixedHeight: true }).rowsHeight).toBe(0)
  })

  it('writes the title of the rows above them, and leaves that of the columns to Plot', () => {
    expect(axes({ y: names(['Oui', 'Non'], 36) }).options.y!.labelAnchor).toBe('top')
    expect(axes({ x: names(['Oui', 'Non'], 200) }).options.x!.labelAnchor).toBeUndefined()
  })

  it('leaves no room for the names of a hidden axis', () => {
    const long = ['Ressources humaines', 'Systèmes d’information']
    expect(axes({ y: names(long, 20) }, { width: 300 }, { shown: () => false }).rowsHeight).toBe(2 * 40)
  })

  it('writes no name for an empty cell', () => {
    expect(written(axes({ x: names(['Oui', null], 200) }).options.x, null)).toBe('')
  })
})
