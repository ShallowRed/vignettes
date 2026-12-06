import type { BlockCheck, CheckedBlock, CheckFinding, DeckProblemSeverity } from '@vignettes/core/deck'
import type { ChartError } from './runtime/messages.ts'
import { readChartData } from './runtime/data.ts'
import { chartErrorMessage } from './runtime/messages.ts'
import { chartPlan, readChartSpec } from './runtime/spec.ts'

const CODES = { 'chart-description': 'error', 'chart-data': 'error' } as const satisfies Record<string, DeckProblemSeverity>

/**
 * The panels times the marks and rows that each one reads, past which the
 * check leaves the plan to the slide: a publication runs the check on the
 * server, which is one process.
 */
const MAX_PLAN_SIZE = 10_000

type Place = Pick<CheckFinding, 'line' | 'column' | 'length'>

/**
 * What keeps the chart of a block from being drawn, in the order its slide
 * reports it. A missing `alt` or `marks` is left to the warning every required
 * attribute gives.
 */
function chartProblems(block: CheckedBlock): CheckFinding[] {
  const finding = (code: keyof typeof CODES, error: ChartError, { line, column, length }: Place): CheckFinding[] =>
    [{ code, message: { fr: chartErrorMessage(error, 'fr'), en: chartErrorMessage(error, 'en') }, line, column, length }]
  const attributePlace = (name: string) => block.attributes.get(name) ?? block

  if (!block.attributes.has('marks'))
    return []
  const description = readChartSpec({ alt: 'alt', ...Object.fromEntries([...block.attributes].map(([name, { value }]) => [name, value])) })
  if ('error' in description) {
    const { error } = description
    return finding('chart-description', error, attributePlace('path' in error ? error.path.split('.')[0]! : 'marks'))
  }
  if (!block.code)
    return []
  const csv = block.code.find(code => code.language === 'csv' && code.text)
  const data = readChartData(csv?.text ?? '')
  if ('error' in data) {
    if (!csv || data.error.code === 'no-data')
      return finding('chart-data', data.error, block)
    const row = 'line' in data.error ? data.error.line : 1
    return finding('chart-data', data.error, { line: csv.line + row - 1, column: 0, length: csv.text.split('\n')[row - 1]!.length })
  }
  const { spec } = description
  if ((spec.panels?.length ?? 1) * (spec.marks.length + data.data.rows.length) > MAX_PLAN_SIZE)
    return []
  const plan = chartPlan(spec, data.data)
  return 'error' in plan ? finding('chart-description', plan.error, attributePlace('marks')) : []
}

/** The check of the charts of a deck: a chart that its slide would replace by an error message. */
export const CHART_CHECK: BlockCheck = {
  component: 'Chart',
  codes: CODES,
  problems: chartProblems,
}
