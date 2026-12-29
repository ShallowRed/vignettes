import { describe, expect, it } from 'vitest'
import { readRoutes } from './helpers/route-refusals'

// The comment above the handler of a route is its reference: docs/access.md
// sends the reader there. Its first line names the route, and each `@throws`
// gives a refusal, with its `data.reason` or the field of its `data`.
const THROWS = /@throws \{(\d{3})\} (?:`([\w.-]+)`: )?\S/g

/** The address a file answers, as its header writes it: `GET /api/presentations/:slug`. */
function address(file: string): string {
  const [, path, method] = file.match(/^(.+?)(?:\.(get|post|put|patch|delete))?\.ts$/)!
  const route = path!.replace(/^routes/, '').replace(/^api/, '/api').replace(/\/index$/, '').replace(/\/\[\.{3}\w+\]$/, '/').replace(/\[(\w+)\]/g, ':$1')
  return method ? `${method.toUpperCase()} ${route}` : route
}

const written = (header: string) => [...header.matchAll(THROWS)].map(([, status, code]) => [status, code].filter(Boolean).join(' ')).sort()

describe.each(readRoutes())('the header of $file', ({ file, header, refusals }) => {
  it('names the route', () => {
    expect(header).toContain(address(file))
  })

  it('lists the refusals of the code, and no other', () => {
    expect(written(header)).toEqual(refusals.map(({ status, code }) => [status, code].filter(Boolean).join(' ')).sort())
  })
})
