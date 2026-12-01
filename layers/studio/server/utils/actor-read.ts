import { trace } from '@opentelemetry/api'

/**
 * Runs a read of the role of an account inside the span `actor.read`, which
 * the traces of the server carry to measure its cost (docs/decisions/0016).
 * Without a tracing SDK, the span records nothing.
 */
export async function measureActorRead<T>(read: () => Promise<T>): Promise<T> {
  return await trace.getTracer('vignettes').startActiveSpan('actor.read', async (span) => {
    try {
      return await read()
    }
    finally {
      span.end()
    }
  })
}
