import type { LifecycleRefusal } from '@vignettes/core/lifecycle-refusals'
import { LIFECYCLE_REFUSALS } from '@vignettes/core/lifecycle-refusals'

interface RequestError {
  statusMessage?: string
  data?: { statusMessage?: string, message?: string, data?: { reason?: unknown } }
}

function isLifecycleRefusal(reason: unknown): reason is LifecycleRefusal {
  return (LIFECYCLE_REFUSALS as readonly unknown[]).includes(reason)
}

/**
 * The message the server gave a failed request. Over HTTP/2 a response carries
 * no status text, so the error's own `statusMessage` is empty: the JSON body
 * the server sends with every error is read first. With `reasonText`, a refusal
 * whose `data.reason` is a code of `LIFECYCLE_REFUSALS` reads as the sentence
 * it returns, in the language of the studio.
 */
export function requestErrorMessage(error: unknown, fallback: string, reasonText?: (reason: LifecycleRefusal) => string): string {
  const e = error as RequestError | null | undefined
  const reason = e?.data?.data?.reason
  if (reasonText && isLifecycleRefusal(reason))
    return reasonText(reason)
  return e?.data?.statusMessage || e?.data?.message || e?.statusMessage || fallback
}
