import { describe, expect, it } from 'vitest'
import { readRoutes } from './helpers/route-refusals'

const THROWS = /@throws \{(\d{3})\} `([\w.-]+)`: \S/g

describe('the comment of each route', () => {
  it.each(readRoutes().map(route => [route.file, route] as const))('lists the refusals of %s that carry a code', (_, { header, refusals }) => {
    const written = [...header.matchAll(THROWS)].map(([, status, code]) => `${status} ${code}`)
    expect(written.sort()).toEqual(refusals.map(({ status, code }) => `${status} ${code}`).sort())
  })
})
