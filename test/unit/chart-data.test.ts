import { describe, expect, it } from 'vitest'
import { readChartData } from '../../packages/charts/src/runtime/data.ts'

describe('readChartData', () => {
  it('reads each case of RFC 4180: quotes, a doubled quote, a comma and a line break between quotes, CRLF', () => {
    const csv = 'name,note,value\r\n"Dupont, Ada","Elle dit ""oui""",1\r\n"Deux\nlignes",,2\r\n'
    const read = readChartData(csv)
    expect(read).toMatchObject({ data: {
      fields: ['name', 'note', 'value'],
      rows: [{ name: 'Dupont, Ada', note: 'Elle dit "oui"', value: 1 }, { name: 'Deux\nlignes', note: null, value: 2 }],
    } })
  })

  it('reads a number with a decimal comma or point, grouped by spaces, and keeps a text column as texts', () => {
    const read = readChartData('a,b,c,d\n"4,1",1.5,1 179,2026-12-03\n10,-2,"12 345,6",2026-12-04')
    expect(read).toMatchObject({ data: { rows: [{ a: 4.1, b: 1.5, c: 1179, d: '2026-12-03' }, { a: 10, b: -2, c: 12345.6, d: '2026-12-04' }] } })
    expect('data' in read && [...read.data.numeric]).toEqual(['a', 'b', 'c'])
  })

  it('keeps the cells as written for the data table, and reads their values without the spaces around them', () => {
    expect(readChartData('a,b\n"4,1", x')).toMatchObject({ data: { written: [['4,1', ' x']], rows: [{ a: 4.1, b: 'x' }] } })
  })

  it('reads an empty last cell', () => {
    expect(readChartData('a,b\nx,1\ny,')).toMatchObject({ data: { rows: [{ a: 'x', b: 1 }, { a: 'y', b: null }] } })
  })

  it('gives the line of the block where a short row starts, after a cell written over two lines', () => {
    expect(readChartData('a,b\n"x\ny",1\n3')).toEqual({ error: { code: 'row-length', line: 4, expected: 2, found: 1 } })
  })

  it.each([
    ['no row under the header', 'a,b', { code: 'no-data' }],
    ['an empty name', 'a,,c\n1,2,3', { code: 'empty-field', line: 1 }],
    ['a name twice', 'a,b,a\n1,2,3', { code: 'duplicate-field', line: 1, field: 'a' }],
    ['a row of another length', 'a,b\n1,2\n3', { code: 'row-length', line: 3, expected: 2, found: 1 }],
    ['a column whose numbers mix a decimal comma and a decimal point', 'a\n"1,5"\n2.5', { code: 'mixed-decimals', field: 'a' }],
  ])('refuses %s', (_, csv, error) => {
    expect(readChartData(csv)).toEqual({ error })
  })
})
