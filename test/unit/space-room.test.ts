import { expect, it } from 'vitest'
import { isAlmostFull } from '../../layers/studio/src/utils/space-room'

it('tells that a space is almost full from 90 % of a limit', () => {
  expect([89, 90, 120].map(used => isAlmostFull({ used, limit: 100 }))).toEqual([false, true, true])
})
