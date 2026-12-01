import type { Span, Tracer, TracerProvider } from '@opentelemetry/api'
import { trace } from '@opentelemetry/api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { measureActorRead } from '../../layers/studio/server/utils/actor-read'

// A tracer that records the name of each span it opens and whether it ended.
function recordingProvider(spans: { name: string, ended: boolean }[]): TracerProvider {
  const tracer = {
    startActiveSpan(name: string, run: (span: Span) => unknown) {
      const record = { name, ended: false }
      spans.push(record)
      const span = {
        end: () => {
          record.ended = true
        },
      }
      return run(span as unknown as Span)
    },
  } as unknown as Tracer
  return { getTracer: () => tracer }
}

describe('measureActorRead', () => {
  let spans: { name: string, ended: boolean }[]

  beforeEach(() => {
    spans = []
    trace.setGlobalTracerProvider(recordingProvider(spans))
  })

  afterEach(() => {
    trace.disable()
  })

  it('returns the result of the read inside one ended span actor.read', async () => {
    await expect(measureActorRead(async () => ({ role: 'editor' }))).resolves.toEqual({ role: 'editor' })
    expect(spans).toEqual([{ name: 'actor.read', ended: true }])
  })

  it('passes on the error of the read and ends its span', async () => {
    await expect(measureActorRead(async () => {
      throw new Error('database down')
    })).rejects.toThrow('database down')
    expect(spans).toEqual([{ name: 'actor.read', ended: true }])
  })

  it('reads without a tracing SDK', async () => {
    trace.disable()
    await expect(measureActorRead(async () => 1)).resolves.toBe(1)
    expect(spans).toEqual([])
  })
})
